import { describe, expect, it } from 'vitest'
import { canonicalRecipeUnit, convertQuantity, convertTemperatures } from '../../src/shared/recipes/units'

describe('canonicalRecipeUnit', () => {
  it('maps aliases onto canonical units', () => {
    expect(canonicalRecipeUnit('tbsp')).toBe('tbsp')
    expect(canonicalRecipeUnit('Tablespoons')).toBe('tbsp')
    expect(canonicalRecipeUnit('cups')).toBe('cup')
    expect(canonicalRecipeUnit('c.')).toBe('cup')
    expect(canonicalRecipeUnit('grams')).toBe('g')
    expect(canonicalRecipeUnit('cloves')).toBe('clove')
    expect(canonicalRecipeUnit('bunches')).toBe('bunch')
  })

  it('returns null for non-units', () => {
    expect(canonicalRecipeUnit('spaghetti')).toBeNull()
    expect(canonicalRecipeUnit(null)).toBeNull()
    expect(canonicalRecipeUnit(undefined)).toBeNull()
  })
})

describe('convertQuantity', () => {
  it('converts US volume to metric, leaving spoons alone', () => {
    expect(convertQuantity(1, 'cup', 'metric', 'milk')).toEqual({ quantity: 236.59, unit: 'ml' })
    expect(convertQuantity(1, 'floz', 'metric', 'cream')).toEqual({ quantity: 29.57, unit: 'ml' })
    expect(convertQuantity(1, 'gallon', 'metric', 'milk')).toEqual({ quantity: 3.79, unit: 'l' })
    expect(convertQuantity(2, 'tbsp', 'metric', 'olive oil')).toBeNull()
    expect(convertQuantity(1, 'tsp', 'metric', 'vanilla')).toBeNull()
  })

  it('converts US weight to metric', () => {
    expect(convertQuantity(8, 'oz', 'metric', 'cheese')).toEqual({ quantity: 226.8, unit: 'g' })
    expect(convertQuantity(1, 'lb', 'metric', 'chicken')).toEqual({ quantity: 453.59, unit: 'g' })
    expect(convertQuantity(3, 'lb', 'metric', 'chicken')).toEqual({ quantity: 1.36, unit: 'kg' })
  })

  it('converts cups to grams for foods with a known density, ml for pourables', () => {
    expect(convertQuantity(1, 'cup', 'metric', 'all-purpose flour')).toEqual({ quantity: 125, unit: 'g' })
    expect(convertQuantity(2, 'cup', 'metric', 'butter')).toEqual({ quantity: 454, unit: 'g' })
    expect(convertQuantity(1, 'cup', 'metric', 'brown sugar')).toEqual({ quantity: 220, unit: 'g' })
    expect(convertQuantity(1, 'cup', 'metric', 'milk')).toEqual({ quantity: 236.59, unit: 'ml' })
  })

  it('converts metric to US, picking the largest unit that fits', () => {
    expect(convertQuantity(240, 'ml', 'us', 'milk')).toEqual({ quantity: 1.01, unit: 'cup' })
    expect(convertQuantity(15, 'ml', 'us', 'oil')).toEqual({ quantity: 1.01, unit: 'tbsp' })
    expect(convertQuantity(5, 'ml', 'us', 'vanilla')).toEqual({ quantity: 1.01, unit: 'tsp' })
    expect(convertQuantity(2, 'l', 'us', 'stock')).toEqual({ quantity: 8.45, unit: 'cup' })
    expect(convertQuantity(200, 'g', 'us', 'flour')).toEqual({ quantity: 7.05, unit: 'oz' })
    expect(convertQuantity(500, 'g', 'us', 'flour')).toEqual({ quantity: 1.1, unit: 'lb' })
    expect(convertQuantity(1, 'kg', 'us', 'flour')).toEqual({ quantity: 2.2, unit: 'lb' })
  })

  it('leaves count units and same-system units alone', () => {
    expect(convertQuantity(3, 'clove', 'metric', 'garlic')).toBeNull()
    expect(convertQuantity(200, 'g', 'metric', 'flour')).toBeNull()
    expect(convertQuantity(2, 'cup', 'us', 'milk')).toBeNull()
  })
})

describe('convertTemperatures', () => {
  it('converts F to C rounded to 5', () => {
    expect(convertTemperatures('Bake at 350°F for 20 minutes', 'metric')).toBe('Bake at 175°C for 20 minutes')
    expect(convertTemperatures('400 F oven', 'metric')).toBe('205 C oven')
  })

  it('converts C to F rounded to 25', () => {
    expect(convertTemperatures('175°C', 'us')).toBe('350°F')
    expect(convertTemperatures('160 C', 'us')).toBe('325 F')
  })

  it('leaves text without temperatures alone', () => {
    expect(convertTemperatures('Serves 4', 'metric')).toBe('Serves 4')
    expect(convertTemperatures('350°F', 'us')).toBe('350°F')
  })
})
