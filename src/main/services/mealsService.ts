import { and, asc, eq, gt, gte, inArray, isNull, lte, max } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import {
  ingredientAisleMemory,
  mealSlotPeople,
  mealSlots,
  pantryItems,
  recipeIngredients,
  recipes,
  shoppingItems,
  stores
} from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import { normalizeItemName } from '@shared/groceries/normalize'
import type { MealSlotDto, MealSlotKind } from '@shared/types'
import { invalid, notFound } from './errors'

type MealRow = typeof mealSlots.$inferSelect
type RecipeRow = typeof recipes.$inferSelect

export interface SetInput {
  text: string | null
  recipeId?: string | null
  personIds?: string[]
}

export function createMealsService(db: AppDb) {
  function peopleFor(mealIds: string[]): Map<string, string[]> {
    const map = new Map<string, string[]>()
    if (mealIds.length === 0) return map
    for (const row of db.select().from(mealSlotPeople).where(inArray(mealSlotPeople.mealSlotId, mealIds)).all()) {
      const arr = map.get(row.mealSlotId) ?? []
      arr.push(row.personId)
      map.set(row.mealSlotId, arr)
    }
    return map
  }

  function slotDto(row: MealRow, recipeRows: RecipeRow[], people: Map<string, string[]>): MealSlotDto {
    const recipe = row.recipeId ? recipeRows.find((r) => r.id === row.recipeId) : undefined
    const text = row.freeText?.trim() ? row.freeText : (recipe?.title ?? '')
    return {
      id: row.id,
      date: row.date,
      slot: row.slot,
      text,
      recipeId: row.recipeId,
      personIds: people.get(row.id) ?? [],
      sortOrder: row.sortOrder
    }
  }

  /** Inclusive date range of meal entries (free text or recipe-linked). */
  function getRange(start: string, end: string): MealSlotDto[] {
    const rows = db
      .select()
      .from(mealSlots)
      .where(and(gte(mealSlots.date, start), lte(mealSlots.date, end)))
      .orderBy(asc(mealSlots.date), asc(mealSlots.sortOrder), asc(mealSlots.slot))
      .all()
    const recipeIds = [...new Set(rows.map((r) => r.recipeId).filter((id): id is string => !!id))]
    const recipeRows = recipeIds.length
      ? db.select().from(recipes).where(inArray(recipes.id, recipeIds)).all()
      : []
    const people = peopleFor(rows.map((r) => r.id))
    return rows
      .filter((r) => (r.freeText ?? '').trim().length > 0 || r.recipeId)
      .map((r) => slotDto(r, recipeRows, people))
  }

  function set(date: string, slot: MealSlotKind, input: SetInput): void {
    const text = (input.text ?? '').trim()
    const recipeId = input.recipeId ?? null
    if (!text && !recipeId) {
      const [existing] = db.select().from(mealSlots).where(and(eq(mealSlots.date, date), eq(mealSlots.slot, slot))).all()
      if (existing) {
        db.delete(mealSlotPeople).where(eq(mealSlotPeople.mealSlotId, existing.id)).run()
        db.delete(mealSlots).where(eq(mealSlots.id, existing.id)).run()
      }
      return
    }
    if (recipeId) {
      const [recipe] = db.select().from(recipes).where(and(eq(recipes.id, recipeId), isNull(recipes.deletedAt))).all()
      if (!recipe) throw notFound('Recipe')
    }
    const [existing] = db.select().from(mealSlots).where(and(eq(mealSlots.date, date), eq(mealSlots.slot, slot))).all()
    const id = existing?.id ?? uuidv7()
    if (existing) {
      db.update(mealSlots)
        .set({ freeText: text || null, recipeId })
        .where(eq(mealSlots.id, existing.id))
        .run()
    } else {
      const [{ value: maxSort }] = db.select({ value: max(mealSlots.sortOrder) }).from(mealSlots).all()
      db.insert(mealSlots)
        .values({ id, date, slot, freeText: text || null, recipeId, sortOrder: (maxSort ?? 0) + 1 })
        .run()
    }
    if (input.personIds) {
      db.delete(mealSlotPeople).where(eq(mealSlotPeople.mealSlotId, id)).run()
      for (const personId of [...new Set(input.personIds)]) {
        db.insert(mealSlotPeople).values({ mealSlotId: id, personId }).run()
      }
    }
  }

  /** Move a meal to another day/slot; swaps with the occupant if the target is taken. */
  function move(id: string, date: string, slot: MealSlotKind): void {
    const [row] = db.select().from(mealSlots).where(eq(mealSlots.id, id)).all()
    if (!row) throw notFound('Meal')
    if (row.date === date && row.slot === slot) return
    const [occupant] = db
      .select()
      .from(mealSlots)
      .where(and(eq(mealSlots.date, date), eq(mealSlots.slot, slot)))
      .all()
    if (occupant && occupant.id !== id) {
      // three-step swap: UNIQUE(date, slot) forbids moving onto an occupied cell directly
      db.transaction((tx) => {
        tx.update(mealSlots).set({ date: '__swap__' }).where(eq(mealSlots.id, id)).run()
        tx.update(mealSlots).set({ date: row.date, slot: row.slot }).where(eq(mealSlots.id, occupant.id)).run()
        tx.update(mealSlots).set({ date, slot }).where(eq(mealSlots.id, id)).run()
      })
    } else {
      db.update(mealSlots).set({ date, slot }).where(eq(mealSlots.id, id)).run()
    }
  }

  /**
   * Append a linked recipe's ingredients to the shopping list. Pantry items
   * with stock above zero are skipped (pantry exclusion); each line remembers
   * the recipe it came from, and when the household has exactly one store the
   * aisle remembered for that ingredient at that store is applied. An
   * existing unchecked line for the same ingredient is bumped instead of
   * duplicated, and keeps its first recipe grouping.
   */
  function addIngredients(mealSlotId: string): { added: number; skipped: number } {
    const [slotRow] = db.select().from(mealSlots).where(eq(mealSlots.id, mealSlotId)).all()
    if (!slotRow?.recipeId) throw invalid('Meal has no linked recipe')
    const [recipe] = db.select().from(recipes).where(and(eq(recipes.id, slotRow.recipeId), isNull(recipes.deletedAt))).all()
    if (!recipe) throw notFound('Recipe')
    const rows = db
      .select()
      .from(recipeIngredients)
      .where(eq(recipeIngredients.recipeId, recipe.id))
      .orderBy(asc(recipeIngredients.position))
      .all()
    if (rows.length === 0) return { added: 0, skipped: 0 }

    const pantryKeys = new Set(
      db
        .select({ nameKey: pantryItems.nameKey })
        .from(pantryItems)
        .where(and(isNull(pantryItems.deletedAt), gt(pantryItems.quantity, 0)))
        .all()
        .map((r) => r.nameKey)
    )
    const storeRows = db.select().from(stores).where(isNull(stores.deletedAt)).orderBy(asc(stores.sortOrder)).limit(2).all()
    const singleStore = storeRows.length === 1 ? storeRows[0] : null

    let added = 0
    let skipped = 0
    for (const row of rows) {
      if (row.heading) continue
      const name = row.name.trim()
      const nameKey = normalizeItemName(name)
      if (!name || !nameKey) continue
      if (pantryKeys.has(nameKey)) {
        skipped++
        continue
      }
      const quantity = row.quantityMax ?? row.quantity ?? 1
      const existing = db
        .select()
        .from(shoppingItems)
        .where(and(eq(shoppingItems.nameKey, nameKey), eq(shoppingItems.checked, false)))
        .get()
      if (existing) {
        db.update(shoppingItems)
          .set({
            quantity: existing.quantity + quantity,
            recipeId: existing.recipeId ?? recipe.id,
            recipeTitle: existing.recipeTitle ?? recipe.title
          })
          .where(eq(shoppingItems.id, existing.id))
          .run()
        added++
        continue
      }
      let storeId: string | null = null
      let aisleId: string | null = null
      if (singleStore) {
        storeId = singleStore.id
        const memory = db
          .select()
          .from(ingredientAisleMemory)
          .where(
            and(eq(ingredientAisleMemory.nameKey, nameKey), eq(ingredientAisleMemory.storeId, singleStore.id))
          )
          .get()
        aisleId = memory?.aisleId ?? null
      }
      const [{ value: maxSort }] = db.select({ value: max(shoppingItems.sortOrder) }).from(shoppingItems).all()
      db.insert(shoppingItems)
        .values({
          id: uuidv7(),
          name,
          nameKey,
          quantity,
          unit: row.unit,
          note: null,
          checked: false,
          sortOrder: (maxSort ?? 0) + 1,
          storeId,
          aisleId,
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          createdAt: isoUtc(DateTime.utc())
        })
        .run()
      added++
    }
    return { added, skipped }
  }

  return { getRange, set, move, addIngredients }
}

export type MealsService = ReturnType<typeof createMealsService>
