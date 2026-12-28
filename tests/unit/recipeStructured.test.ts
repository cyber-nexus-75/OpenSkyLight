import { beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Buffer } from 'node:buffer'
import { eq } from 'drizzle-orm'
import { backfillRecipeIngredients, openDatabase, type DbHandle } from '../../src/main/db/client'
import { recipeIngredients, recipes } from '../../src/main/db/schema'
import { createRecipeService, type RecipeService } from '../../src/main/services/recipeService'

describe('structured recipe ingredients', () => {
  let handle: DbHandle
  let service: RecipeService

  beforeEach(() => {
    handle = openDatabase(':memory:')
    service = createRecipeService(handle.db)
  })

  it('writes parsed rows on create, keeping the legacy JSON in sync', () => {
    const recipe = service.create({
      title: 'Pasta',
      ingredients: ['200 g spaghetti', '# Sauce', '1–2 tbsp olive oil']
    })
    const rows = handle.db
      .select()
      .from(recipeIngredients)
      .where(eq(recipeIngredients.recipeId, recipe.id))
      .all()
    expect(rows.map((r) => r.position)).toEqual([0, 1, 2])
    expect(rows[0]).toMatchObject({ raw: '200 g spaghetti', quantity: 200, unit: 'g', name: 'spaghetti', heading: false })
    expect(rows[1]).toMatchObject({ heading: true, name: 'Sauce', quantity: null })
    expect(rows[2]).toMatchObject({ quantity: 1, quantityMax: 2, unit: 'tbsp', name: 'olive oil' })
    // the legacy column still carries the same raw lines for old readers (ADR-0010)
    const [row] = handle.db.select().from(recipes).where(eq(recipes.id, recipe.id)).all()
    expect(JSON.parse(row.ingredients!)).toEqual(['200 g spaghetti', '# Sauce', '1–2 tbsp olive oil'])
  })

  it('rewrites the rows on update', () => {
    const recipe = service.create({ title: 'Pasta', ingredients: ['200 g spaghetti'] })
    service.update({ id: recipe.id, ingredients: ['100 g spaghetti', 'salt to taste'] })
    const rows = handle.db
      .select()
      .from(recipeIngredients)
      .where(eq(recipeIngredients.recipeId, recipe.id))
      .all()
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ quantity: 100, name: 'spaghetti' })
    expect(rows[1]).toMatchObject({ quantity: null, name: 'salt to taste' })
  })

  it('backfills parsed rows for recipes that only have the legacy column, once per recipe', () => {
    handle.db
      .insert(recipes)
      .values({
        id: 'r1',
        title: 'Old',
        ingredients: JSON.stringify(['2 cups flour', '# Topping', 'salt']),
        createdAt: new Date().toISOString()
      })
      .run()
    backfillRecipeIngredients(handle.sqlite)
    const rows = handle.db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, 'r1')).all()
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({ quantity: 2, unit: 'cup', name: 'flour' })
    expect(rows[1]).toMatchObject({ heading: true, name: 'Topping' })
    expect(rows[2]).toMatchObject({ quantity: null, name: 'salt' })
    // a second run adds nothing: recipes that have rows are skipped
    backfillRecipeIngredients(handle.sqlite)
    expect(handle.db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, 'r1')).all()).toHaveLength(3)
  })

  it('reads back a persisted source URL', () => {
    handle.db
      .insert(recipes)
      .values({ id: 'r2', title: 'Imported', sourceUrl: 'https://example.com/r', createdAt: new Date().toISOString() })
      .run()
    const dto = service.list().find((r) => r.id === 'r2')
    expect(dto?.sourceUrl).toBe('https://example.com/r')
  })

  it('carries servings, times, nutrition, provenance and the parsed rows in the DTO', () => {
    const recipe = service.create({
      title: 'Stew',
      ingredients: ['500 g beef', '2 cups of stock'],
      servings: 4,
      prepMinutes: 15,
      cookMinutes: 90,
      otherMinutes: 30,
      nutrition: { calories: 320, fatG: 12, carbsG: 20, proteinG: 30, estimated: true },
      provenance: { country: 'Ireland', summary: 'A farmhouse stew.' }
    })
    const dto = service.list().find((r) => r.id === recipe.id)!
    expect(dto).toMatchObject({
      servings: 4,
      prepMinutes: 15,
      cookMinutes: 90,
      otherMinutes: 30,
      nutrition: { calories: 320, estimated: true },
      provenance: { country: 'Ireland' }
    })
    expect(dto.ingredientRows.map((r) => r.name)).toEqual(['beef', 'stock'])
    expect(dto.ingredientRows[1]).toMatchObject({ quantity: 2, unit: 'cup' })
  })

  it('updates the new fields and rates the recipe', () => {
    const recipe = service.create({ title: 'Stew', ingredients: ['500 g beef'] })
    service.update({ id: recipe.id, servings: 6, rating: 4 })
    const rated = service.rate(recipe.id, 5)
    expect(rated.rating).toBe(5)
    expect(rated.servings).toBe(6)
    expect(service.rate(recipe.id, 0).rating).toBe(0)
    expect(() => service.rate('missing', 3)).toThrow(/not found/i)
  })

  it('setImage stores the photo and records its path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'osl-recipe-images-'))
    const withImages = createRecipeService(handle.db, { imagesDir: dir })
    const recipe = withImages.create({ title: 'Pie' })
    // 1x1 PNG
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    )
    const dto = withImages.setImage(recipe.id, png.toString('base64'))
    expect(dto.imagePath).toBe(`${recipe.id}.png`)
    expect(existsSync(join(dir, `${recipe.id}.png`))).toBe(true)
    expect(() => withImages.setImage(recipe.id, 'aGVsbG8=')).toThrow(/PNG, JPEG or WebP/)
  })
})
