import { describe, expect, it } from 'vitest'
import { parseIngredientLine } from '../../src/shared/recipes/ingredientLine'
import { formatIngredient, formatQuantity, scaleFactor, scaleParsed } from '../../src/shared/recipes/scale'

describe('formatQuantity', () => {
  it('uses fraction glyphs for common fractions', () => {
    expect(formatQuantity(0.5)).toBe('½')
    expect(formatQuantity(1.5)).toBe('1½')
    expect(formatQuantity(0.25)).toBe('¼')
    expect(formatQuantity(2.25)).toBe('2¼')
    expect(formatQuantity(0.75)).toBe('¾')
    expect(formatQuantity(0.33)).toBe('⅓')
  })

  it('trims decimals otherwise', () => {
    expect(formatQuantity(2)).toBe('2')
    expect(formatQuantity(1.234)).toBe('1.23')
  })
})

describe('scaleParsed', () => {
  it('scales quantities and ranges', () => {
    const range = parseIngredientLine('1–2 tbsp olive oil')!
    expect(scaleParsed(range, 1.5)).toMatchObject({ quantity: 1.5, quantityMax: 3 })
    const grams = parseIngredientLine('200 g spaghetti')!
    expect(scaleParsed(grams, 2)).toMatchObject({ quantity: 400 })
  })

  it('leaves unquantified lines and headings alone', () => {
    expect(scaleParsed(parseIngredientLine('salt to taste')!, 3).quantity).toBeNull()
    expect(scaleParsed(parseIngredientLine('# Sauce')!, 3).heading).toBe(true)
  })
})

describe('scaleFactor', () => {
  it('divides target servings by the recipe base', () => {
    expect(scaleFactor(4, 2)).toBe(2)
    expect(scaleFactor(1, 4)).toBe(0.25)
  })
})

describe('formatIngredient', () => {
  it('writes units out by default', () => {
    expect(formatIngredient(parseIngredientLine('200 g spaghetti')!)).toBe('200 grams spaghetti')
    expect(formatIngredient(parseIngredientLine('1 cup milk')!)).toBe('1 cup milk')
    expect(formatIngredient(parseIngredientLine('2 cups milk')!)).toBe('2 cups milk')
    expect(formatIngredient(parseIngredientLine('1–2 tbsp olive oil')!)).toBe('1–2 tablespoons olive oil')
  })

  it('abbreviates on request', () => {
    expect(formatIngredient(parseIngredientLine('200 g spaghetti')!, { abbreviate: true })).toBe('200 g spaghetti')
    expect(formatIngredient(parseIngredientLine('2 tbsp olive oil')!, { abbreviate: true })).toBe('2 tbsp olive oil')
  })

  it('keeps the note and headings', () => {
    expect(formatIngredient(parseIngredientLine('2 tbsp olive oil (divided)')!)).toBe(
      '2 tablespoons olive oil (divided)'
    )
    expect(formatIngredient(parseIngredientLine('# For the sauce')!)).toBe('# For the sauce')
  })

  it('formats unquantified lines as their name', () => {
    expect(formatIngredient(parseIngredientLine('salt to taste')!)).toBe('salt to taste')
  })
})
