import { and, asc, eq, isNull, max } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { aisles, ingredientAisleMemory, pantryItems, receiptScans, shoppingItems, stores } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import { normalizeItemName } from '@shared/groceries/normalize'
import type {
  AisleDto,
  GroceriesStateDto,
  PantryItemDto,
  PantrySource,
  ReceiptScanDto,
  ShoppingItemDto,
  StoreCreateInput,
  StoreDto,
  StoreUpdateInput
} from '@shared/types'
import { invalid, notFound } from './errors'

function pantryDto(row: typeof pantryItems.$inferSelect): PantryItemDto {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    unit: row.unit,
    quantity: row.quantity,
    minQuantity: row.minQuantity,
    source: row.source,
    updatedAt: row.updatedAt,
    createdAt: row.createdAt
  }
}

function shoppingDto(row: typeof shoppingItems.$inferSelect): ShoppingItemDto {
  return {
    id: row.id,
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    note: row.note,
    checked: row.checked,
    sortOrder: row.sortOrder,
    storeId: row.storeId,
    aisleId: row.aisleId,
    recipeId: row.recipeId,
    recipeTitle: row.recipeTitle,
    createdAt: row.createdAt
  }
}

function aisleDto(row: typeof aisles.$inferSelect): AisleDto {
  return { id: row.id, storeId: row.storeId, name: row.name, sortOrder: row.sortOrder }
}

function receiptDto(row: typeof receiptScans.$inferSelect): ReceiptScanDto {
  return {
    id: row.id,
    store: row.store,
    total: row.total,
    itemCount: row.itemCount,
    applied: row.appliedAt !== null,
    scannedAt: row.scannedAt
  }
}

export function createGroceriesService(db: AppDb) {
  const now = (): string => isoUtc(DateTime.utc())

  function findPantryByKey(nameKey: string): typeof pantryItems.$inferSelect | undefined {
    return db
      .select()
      .from(pantryItems)
      .where(and(eq(pantryItems.nameKey, nameKey), isNull(pantryItems.deletedAt)))
      .get()
  }

  function listPantry(): PantryItemDto[] {
    return db
      .select()
      .from(pantryItems)
      .where(isNull(pantryItems.deletedAt))
      .orderBy(asc(pantryItems.name))
      .all()
      .map(pantryDto)
  }

  function listShopping(): ShoppingItemDto[] {
    const rows = db.select().from(shoppingItems).orderBy(asc(shoppingItems.sortOrder), asc(shoppingItems.createdAt)).all()
    return rows.map(shoppingDto).sort((a, b) => Number(a.checked) - Number(b.checked))
  }

  function lowStock(): PantryItemDto[] {
    return listPantry().filter((p) => p.quantity <= p.minQuantity)
  }

  function getState(): GroceriesStateDto {
    return { pantry: listPantry(), shopping: listShopping(), lowStock: lowStock(), stores: listStores() }
  }

  function listStores(): StoreDto[] {
    const storeRows = db
      .select()
      .from(stores)
      .where(isNull(stores.deletedAt))
      .orderBy(asc(stores.sortOrder), asc(stores.createdAt))
      .all()
    const aisleRows = db.select().from(aisles).orderBy(asc(aisles.sortOrder)).all()
    return storeRows.map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      shopUrl: s.shopUrl,
      sortOrder: s.sortOrder,
      aisles: aisleRows.filter((a) => a.storeId === s.id).map(aisleDto)
    }))
  }

  function getStore(id: string): StoreDto {
    const store = listStores().find((s) => s.id === id)
    if (!store) throw notFound('Store')
    return store
  }

  function createStore(input: StoreCreateInput): StoreDto {
    const id = uuidv7()
    const [{ value: maxSort }] = db.select({ value: max(stores.sortOrder) }).from(stores).all()
    db.insert(stores)
      .values({
        id,
        name: input.name.trim(),
        color: input.color ?? '#336640',
        shopUrl: input.shopUrl ?? null,
        sortOrder: (maxSort ?? 0) + 1,
        createdAt: now()
      })
      .run()
    ;(input.aisles ?? []).forEach((name, i) => {
      db.insert(aisles).values({ id: uuidv7(), storeId: id, name, sortOrder: i }).run()
    })
    return getStore(id)
  }

  function updateStore(input: StoreUpdateInput): StoreDto {
    const [row] = db.select().from(stores).where(and(eq(stores.id, input.id), isNull(stores.deletedAt))).all()
    if (!row) throw notFound('Store')
    const patch: Partial<typeof stores.$inferInsert> = {}
    if (input.name !== undefined) patch.name = input.name.trim()
    if (input.color !== undefined) patch.color = input.color
    if (input.shopUrl !== undefined) patch.shopUrl = input.shopUrl
    if (Object.keys(patch).length > 0) db.update(stores).set(patch).where(eq(stores.id, input.id)).run()
    if (input.aisles !== undefined) {
      const desired = input.aisles
      db.transaction((tx) => {
        const existing = tx.select().from(aisles).where(eq(aisles.storeId, input.id)).all()
        const keepIds = new Set(desired.filter((a) => a.id).map((a) => a.id as string))
        // a removed aisle leaves its groceries at the store and forgets the memory
        for (const a of existing) {
          if (keepIds.has(a.id)) continue
          tx.update(shoppingItems).set({ aisleId: null }).where(eq(shoppingItems.aisleId, a.id)).run()
          tx.delete(ingredientAisleMemory).where(eq(ingredientAisleMemory.aisleId, a.id)).run()
          tx.delete(aisles).where(eq(aisles.id, a.id)).run()
        }
        desired.forEach((a, i) => {
          if (a.id && existing.some((e) => e.id === a.id)) {
            tx.update(aisles).set({ name: a.name, sortOrder: i }).where(eq(aisles.id, a.id)).run()
          } else {
            tx.insert(aisles).values({ id: uuidv7(), storeId: input.id, name: a.name, sortOrder: i }).run()
          }
        })
      })
    }
    return getStore(input.id)
  }

  function removeStore(id: string): void {
    const result = db
      .update(stores)
      .set({ deletedAt: now() })
      .where(and(eq(stores.id, id), isNull(stores.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('Store')
    // lines stay on the list but no longer group under the removed store
    db.update(shoppingItems).set({ storeId: null, aisleId: null }).where(eq(shoppingItems.storeId, id)).run()
  }

  /**
   * Assign a shopping line to a store/aisle and remember the aisle for that
   * ingredient at that store, so the next line for the same ingredient lands
   * in the right aisle on its own.
   */
  function shoppingSetAisle(input: { id: string; storeId: string | null; aisleId: string | null }): ShoppingItemDto {
    const [row] = db.select().from(shoppingItems).where(eq(shoppingItems.id, input.id)).all()
    if (!row) throw notFound('Shopping item')
    if (input.aisleId) {
      const [aisle] = db.select().from(aisles).where(eq(aisles.id, input.aisleId)).all()
      if (!aisle) throw notFound('Aisle')
      if (input.storeId && aisle.storeId !== input.storeId) throw invalid('Aisle does not belong to that store')
    }
    db.update(shoppingItems)
      .set({ storeId: input.storeId, aisleId: input.aisleId })
      .where(eq(shoppingItems.id, input.id))
      .run()
    if (input.storeId && input.aisleId) {
      db.insert(ingredientAisleMemory)
        .values({ nameKey: row.nameKey, storeId: input.storeId, aisleId: input.aisleId })
        .onConflictDoUpdate({
          target: [ingredientAisleMemory.nameKey, ingredientAisleMemory.storeId],
          set: { aisleId: input.aisleId }
        })
        .run()
    }
    return shoppingDto(db.select().from(shoppingItems).where(eq(shoppingItems.id, input.id)).get()!)
  }

  /** Add to the pantry; an existing item with the same normalized name gets its quantity increased. */
  function pantryAdd(input: {
    name: string
    quantity?: number
    unit?: string | null
    minQuantity?: number
    category?: string | null
    source?: PantrySource
  }): PantryItemDto {
    const name = input.name.trim()
    if (!name) throw notFound('Item')
    const nameKey = normalizeItemName(name)
    const quantity = input.quantity ?? 1
    const existing = findPantryByKey(nameKey)
    if (existing) {
      db.update(pantryItems)
        .set({
          quantity: existing.quantity + quantity,
          unit: input.unit ?? existing.unit,
          minQuantity: input.minQuantity ?? existing.minQuantity,
          category: input.category ?? existing.category,
          updatedAt: now()
        })
        .where(eq(pantryItems.id, existing.id))
        .run()
      return pantryDto(db.select().from(pantryItems).where(eq(pantryItems.id, existing.id)).get()!)
    }
    const id = uuidv7()
    const ts = now()
    db.insert(pantryItems)
      .values({
        id,
        name,
        nameKey,
        category: input.category ?? null,
        unit: input.unit ?? null,
        quantity,
        minQuantity: input.minQuantity ?? 0,
        source: input.source ?? 'manual',
        updatedAt: ts,
        createdAt: ts
      })
      .run()
    return pantryDto(db.select().from(pantryItems).where(eq(pantryItems.id, id)).get()!)
  }

  function pantryUpdate(input: {
    id: string
    name?: string
    quantity?: number
    unit?: string | null
    minQuantity?: number
    category?: string | null
  }): PantryItemDto {
    const [row] = db.select().from(pantryItems).where(and(eq(pantryItems.id, input.id), isNull(pantryItems.deletedAt))).all()
    if (!row) throw notFound('Pantry item')
    const patch: Partial<typeof pantryItems.$inferInsert> = { updatedAt: now() }
    if (input.name !== undefined) {
      const name = input.name.trim()
      if (!name) throw notFound('Pantry item')
      patch.name = name
      patch.nameKey = normalizeItemName(name)
    }
    if (input.quantity !== undefined) patch.quantity = Math.max(0, input.quantity)
    if (input.unit !== undefined) patch.unit = input.unit
    if (input.minQuantity !== undefined) patch.minQuantity = Math.max(0, input.minQuantity)
    if (input.category !== undefined) patch.category = input.category
    db.update(pantryItems).set(patch).where(eq(pantryItems.id, input.id)).run()
    return pantryDto(db.select().from(pantryItems).where(eq(pantryItems.id, input.id)).get()!)
  }

  /** Relative adjustment (voice "used 2 eggs"); floored at zero. */
  function pantryAdjust(id: string, delta: number): PantryItemDto {
    const [row] = db.select().from(pantryItems).where(and(eq(pantryItems.id, id), isNull(pantryItems.deletedAt))).all()
    if (!row) throw notFound('Pantry item')
    return pantryUpdate({ id, quantity: Math.max(0, row.quantity + delta) })
  }

  /**
   * Cook-mode "used this ingredient": match the pantry row by normalized name,
   * deduct one (floored at zero), and put it on the shopping list when it drops
   * to/below its minimum — all inside one transaction, so a crash between the
   * deduct and the list add cannot lose either half. The renderer used to
   * compose these steps as a saga across three channels; the match also moves
   * main-side, onto the nameKey column groceries already maintains.
   */
  function consumeIngredient(input: { name: string; recipeTitle?: string }): {
    consumed: boolean
    item: PantryItemDto | null
    addedToShopping: boolean
  } {
    const nameKey = normalizeItemName(input.name)
    return db.transaction((tx) => {
      const row = tx
        .select()
        .from(pantryItems)
        .where(and(eq(pantryItems.nameKey, nameKey), isNull(pantryItems.deletedAt)))
        .get()
      if (!row) return { consumed: false, item: null, addedToShopping: false }
      const quantity = Math.max(0, row.quantity - 1)
      tx.update(pantryItems).set({ quantity, updatedAt: now() }).where(eq(pantryItems.id, row.id)).run()
      let addedToShopping = false
      if (quantity <= row.minQuantity) {
        // same bump-or-insert semantics as shoppingAdd, inside this transaction
        const note = input.recipeTitle ? `Low stock — used in ${input.recipeTitle}` : null
        const existing = tx
          .select()
          .from(shoppingItems)
          .where(and(eq(shoppingItems.nameKey, nameKey), eq(shoppingItems.checked, false)))
          .get()
        if (existing) {
          tx.update(shoppingItems)
            .set({ quantity: existing.quantity + 1, note: note ?? existing.note })
            .where(eq(shoppingItems.id, existing.id))
            .run()
        } else {
          const [{ value: maxSort }] = tx.select({ value: max(shoppingItems.sortOrder) }).from(shoppingItems).all()
          tx.insert(shoppingItems)
            .values({
              id: uuidv7(),
              name: row.name,
              nameKey,
              quantity: 1,
              unit: row.unit,
              note,
              checked: false,
              sortOrder: (maxSort ?? 0) + 1,
              createdAt: now()
            })
            .run()
        }
        addedToShopping = true
      }
      return { consumed: true, item: pantryDto({ ...row, quantity }), addedToShopping }
    })
  }

  function pantryRemove(id: string): void {
    const result = db
      .update(pantryItems)
      .set({ deletedAt: now() })
      .where(and(eq(pantryItems.id, id), isNull(pantryItems.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('Pantry item')
  }

  function shoppingAdd(input: { name: string; quantity?: number; unit?: string | null; note?: string | null }): ShoppingItemDto {
    const name = input.name.trim()
    if (!name) throw notFound('Item')
    const nameKey = normalizeItemName(name)
    const quantity = input.quantity ?? 1
    // bump an existing unchecked line instead of duplicating it
    const existing = db
      .select()
      .from(shoppingItems)
      .where(and(eq(shoppingItems.nameKey, nameKey), eq(shoppingItems.checked, false)))
      .get()
    if (existing) {
      db.update(shoppingItems)
        .set({ quantity: existing.quantity + quantity, note: input.note ?? existing.note })
        .where(eq(shoppingItems.id, existing.id))
        .run()
      return shoppingDto(db.select().from(shoppingItems).where(eq(shoppingItems.id, existing.id)).get()!)
    }
    const id = uuidv7()
    const [{ value: maxSort }] = db.select({ value: max(shoppingItems.sortOrder) }).from(shoppingItems).all()
    db.insert(shoppingItems)
      .values({
        id,
        name,
        nameKey,
        quantity,
        unit: input.unit ?? null,
        note: input.note ?? null,
        checked: false,
        sortOrder: (maxSort ?? 0) + 1,
        createdAt: now()
      })
      .run()
    return shoppingDto(db.select().from(shoppingItems).where(eq(shoppingItems.id, id)).get()!)
  }

  function shoppingUpdate(input: { id: string; name?: string; quantity?: number; note?: string | null }): ShoppingItemDto {
    const [row] = db.select().from(shoppingItems).where(eq(shoppingItems.id, input.id)).all()
    if (!row) throw notFound('Shopping item')
    const patch: Partial<typeof shoppingItems.$inferInsert> = {}
    if (input.name !== undefined) {
      const name = input.name.trim()
      if (!name) throw notFound('Shopping item')
      patch.name = name
      patch.nameKey = normalizeItemName(name)
    }
    if (input.quantity !== undefined) patch.quantity = Math.max(0.5, input.quantity)
    if (input.note !== undefined) patch.note = input.note
    db.update(shoppingItems).set(patch).where(eq(shoppingItems.id, input.id)).run()
    return shoppingDto(db.select().from(shoppingItems).where(eq(shoppingItems.id, input.id)).get()!)
  }

  function shoppingToggle(id: string): void {
    const [row] = db.select().from(shoppingItems).where(eq(shoppingItems.id, id)).all()
    if (!row) throw notFound('Shopping item')
    db.update(shoppingItems).set({ checked: !row.checked }).where(eq(shoppingItems.id, id)).run()
  }

  function shoppingRemove(id: string): void {
    const result = db.delete(shoppingItems).where(eq(shoppingItems.id, id)).run()
    if (result.changes === 0) throw notFound('Shopping item')
  }

  function shoppingClearChecked(): void {
    db.delete(shoppingItems).where(eq(shoppingItems.checked, true)).run()
  }

  /** Push every low-stock pantry item onto the shopping list. */
  function shoppingAddLowStock(): { added: number } {
    let added = 0
    for (const item of lowStock()) {
      const onList = db
        .select({ id: shoppingItems.id })
        .from(shoppingItems)
        .where(and(eq(shoppingItems.nameKey, normalizeItemName(item.name)), eq(shoppingItems.checked, false)))
        .get()
      if (onList) continue
      shoppingAdd({ name: item.name, quantity: Math.max(1, item.minQuantity - item.quantity) || 1, unit: item.unit })
      added++
    }
    return { added }
  }

  /** Confirm parsed receipt items into the pantry (quantities are added on top of what's there). */
  function applyReceipt(scanId: string, items: { name: string; quantity: number; unit?: string | null }[]): { updated: number } {
    const [scan] = db.select().from(receiptScans).where(eq(receiptScans.id, scanId)).all()
    if (!scan) throw notFound('Receipt scan')
    let updated = 0
    for (const item of items) {
      if (!item.name.trim() || !(item.quantity > 0)) continue
      pantryAdd({ name: item.name, quantity: item.quantity, unit: item.unit ?? null, source: 'receipt' })
      updated++
    }
    db.update(receiptScans).set({ appliedAt: now() }).where(eq(receiptScans.id, scanId)).run()
    return { updated }
  }

  function listReceipts(): ReceiptScanDto[] {
    return db.select().from(receiptScans).orderBy(asc(receiptScans.scannedAt)).all().map(receiptDto).reverse()
  }

  return {
    getState,
    pantryAdd,
    pantryUpdate,
    pantryAdjust,
    consumeIngredient,
    pantryRemove,
    shoppingAdd,
    shoppingUpdate,
    shoppingToggle,
    shoppingRemove,
    shoppingClearChecked,
    shoppingAddLowStock,
    shoppingSetAisle,
    listStores,
    createStore,
    updateStore,
    removeStore,
    applyReceipt,
    listReceipts
  }
}

export type GroceriesService = ReturnType<typeof createGroceriesService>
