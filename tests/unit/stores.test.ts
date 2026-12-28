import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { ingredientAisleMemory } from '../../src/main/db/schema'
import { createGroceriesService, type GroceriesService } from '../../src/main/services/groceriesService'
import { createMealsService, type MealsService } from '../../src/main/services/mealsService'
import { createRecipeService, type RecipeService } from '../../src/main/services/recipeService'

describe('stores and aisles', () => {
  let handle: DbHandle
  let groceries: GroceriesService

  beforeEach(() => {
    handle = openDatabase(':memory:')
    groceries = createGroceriesService(handle.db)
  })

  it('creates a store with aisles in order and lists it in the state', () => {
    const store = groceries.createStore({ name: 'Albert Heijn', aisles: ['Produce', 'Bakery', 'Frozen'] })
    expect(store.aisles.map((a) => a.name)).toEqual(['Produce', 'Bakery', 'Frozen'])
    expect(groceries.getState().stores).toHaveLength(1)
    expect(groceries.listStores()[0].name).toBe('Albert Heijn')
  })

  it('updates a store and reconciles its aisle list', () => {
    const store = groceries.createStore({ name: 'AH', aisles: ['Produce', 'Bakery'] })
    const [produce, bakery] = store.aisles
    const updated = groceries.updateStore({
      id: store.id,
      name: 'Albert Heijn',
      aisles: [{ id: produce.id, name: 'Groente & fruit' }, { name: 'Frozen' }]
    })
    expect(updated.name).toBe('Albert Heijn')
    expect(updated.aisles.map((a) => a.name)).toEqual(['Groente & fruit', 'Frozen'])
    // the removed aisle is gone; the kept one kept its id
    expect(updated.aisles[0].id).toBe(produce.id)
    expect(updated.aisles.find((a) => a.id === bakery.id)).toBeUndefined()
  })

  it('removing an aisle leaves its groceries at the store', () => {
    const store = groceries.createStore({ name: 'AH', aisles: ['Produce', 'Bakery'] })
    const item = groceries.shoppingAdd({ name: 'Milk' })
    groceries.shoppingSetAisle({ id: item.id, storeId: store.id, aisleId: store.aisles[1].id })
    groceries.updateStore({ id: store.id, aisles: [{ id: store.aisles[0].id, name: 'Produce' }] })
    const after = groceries.getState().shopping.find((i) => i.id === item.id)!
    expect(after.storeId).toBe(store.id)
    expect(after.aisleId).toBeNull()
  })

  it('assigns a line to a store aisle and records the memory', () => {
    const store = groceries.createStore({ name: 'AH', aisles: ['Produce', 'Dairy'] })
    const milk = groceries.shoppingAdd({ name: 'Milk' })
    const updated = groceries.shoppingSetAisle({ id: milk.id, storeId: store.id, aisleId: store.aisles[1].id })
    expect(updated.storeId).toBe(store.id)
    expect(updated.aisleId).toBe(store.aisles[1].id)
    const memory = handle.db.select().from(ingredientAisleMemory).all()
    expect(memory).toHaveLength(1)
    expect(memory[0]).toMatchObject({ storeId: store.id, aisleId: store.aisles[1].id })
  })

  it('refuses an aisle that belongs to another store', () => {
    const a = groceries.createStore({ name: 'A', aisles: ['One'] })
    const b = groceries.createStore({ name: 'B', aisles: ['Two'] })
    const item = groceries.shoppingAdd({ name: 'Milk' })
    expect(() =>
      groceries.shoppingSetAisle({ id: item.id, storeId: a.id, aisleId: b.aisles[0].id })
    ).toThrow(/does not belong/)
  })

  it('soft-deletes a store and ungroups its lines', () => {
    const store = groceries.createStore({ name: 'AH', aisles: ['Produce'] })
    const item = groceries.shoppingAdd({ name: 'Milk' })
    groceries.shoppingSetAisle({ id: item.id, storeId: store.id, aisleId: store.aisles[0].id })
    groceries.removeStore(store.id)
    expect(groceries.listStores()).toHaveLength(0)
    const after = groceries.getState().shopping.find((i) => i.id === item.id)!
    expect(after.storeId).toBeNull()
    expect(after.aisleId).toBeNull()
  })
})

describe('aisle memory on recipe ingredients', () => {
  let handle: DbHandle
  let groceries: GroceriesService
  let meals: MealsService
  let recipes: RecipeService

  beforeEach(() => {
    handle = openDatabase(':memory:')
    groceries = createGroceriesService(handle.db)
    meals = createMealsService(handle.db)
    recipes = createRecipeService(handle.db)
  })

  it('applies the remembered aisle when the household has exactly one store', () => {
    const store = groceries.createStore({ name: 'AH', aisles: ['Produce', 'Dairy'] })
    const milk = groceries.shoppingAdd({ name: 'Milk' })
    groceries.shoppingSetAisle({ id: milk.id, storeId: store.id, aisleId: store.aisles[1].id })
    groceries.shoppingRemove(milk.id)

    const r = recipes.create({ title: 'Pancakes', ingredients: ['2 cups flour', '1 cup milk'] })
    meals.set('2026-06-10', 'breakfast', { text: null, recipeId: r.id })
    const [m] = meals.getRange('2026-06-10', '2026-06-10')
    meals.addIngredients(m.id)

    const shopping = groceries.getState().shopping
    const milkLine = shopping.find((i) => i.name === 'milk')!
    expect(milkLine.storeId).toBe(store.id)
    expect(milkLine.aisleId).toBe(store.aisles[1].id)
    const flourLine = shopping.find((i) => i.name === 'flour')!
    expect(flourLine.storeId).toBe(store.id)
    expect(flourLine.aisleId).toBeNull()
  })
})
