import { describe, expect, it } from 'vitest'
import { parseIngredientLine } from '../../src/shared/recipes/ingredientLine'

describe('parseIngredientLine', () => {
  it('parses quantity, unit and name', () => {
    expect(parseIngredientLine('200 g spaghetti')).toEqual({
      raw: '200 g spaghetti',
      heading: false,
      quantity: 200,
      quantityMax: null,
      unit: 'g',
      name: 'spaghetti',
      note: null
    })
    expect(parseIngredientLine('2 tbsp olive oil')).toMatchObject({ quantity: 2, unit: 'tbsp', name: 'olive oil' })
  })

  it('parses ranges', () => {
    expect(parseIngredientLine('1–2 tbsp olive oil')).toMatchObject({
      quantity: 1,
      quantityMax: 2,
      unit: 'tbsp',
      name: 'olive oil'
    })
    expect(parseIngredientLine('1-2 onions')).toMatchObject({ quantity: 1, quantityMax: 2, unit: null, name: 'onions' })
  })

  it('parses fractions', () => {
    expect(parseIngredientLine('1 1/2 cups flour')).toMatchObject({ quantity: 1.5, unit: 'cup', name: 'flour' })
    expect(parseIngredientLine('½ onion')).toMatchObject({ quantity: 0.5, unit: null, name: 'onion' })
    expect(parseIngredientLine('¾ cup sugar')).toMatchObject({ quantity: 0.75, unit: 'cup', name: 'sugar' })
  })

  it('drops "of" after the unit', () => {
    expect(parseIngredientLine('2 cups of milk')).toMatchObject({ quantity: 2, unit: 'cup', name: 'milk' })
  })

  it('keeps size words in the name', () => {
    expect(parseIngredientLine('2 large eggs')).toMatchObject({ quantity: 2, unit: null, name: 'large eggs' })
  })

  it('extracts a trailing parenthetical as the note', () => {
    expect(parseIngredientLine('2 tbsp olive oil (divided)')).toMatchObject({ name: 'olive oil', note: 'divided' })
  })

  it('parses headings', () => {
    expect(parseIngredientLine('# For the sauce')).toEqual({
      raw: '# For the sauce',
      heading: true,
      quantity: null,
      quantityMax: null,
      unit: null,
      name: 'For the sauce',
      note: null
    })
  })

  it('leaves unquantified lines whole', () => {
    expect(parseIngredientLine('salt to taste')).toMatchObject({ quantity: null, unit: null, name: 'salt to taste' })
  })

  it('returns null for blank lines', () => {
    expect(parseIngredientLine('')).toBeNull()
    expect(parseIngredientLine('   ')).toBeNull()
  })
})
