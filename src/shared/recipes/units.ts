/**
 * Recipe units and measurement conversion, shared by the wall, the companion
 * and the main-process services. Broader than the grocery CANONICAL_UNITS:
 * recipe lines use spoon and cup measures a shopping list never sees.
 *
 * Conversion follows the rules cooks expect: US→metric turns cups into
 * millilitres (or grams for foods with a known density), ounces into grams,
 * and leaves teaspoons and tablespoons as they are; metric→US picks the
 * largest US unit that fits. Oven temperatures in step text convert too.
 */

export type UnitSystem = 'metric' | 'us'
export type UnitKind = 'volume' | 'weight' | 'count'

interface UnitDef {
  kind: UnitKind
  /** millilitres per unit (volume) or grams per unit (weight); 0 for count units */
  factor: number
  system: UnitSystem | 'both'
  one: string
  many: string
  abbr: string
}

const UNITS: Record<string, UnitDef> = {
  ml: { kind: 'volume', factor: 1, system: 'metric', one: 'milliliter', many: 'milliliters', abbr: 'ml' },
  l: { kind: 'volume', factor: 1000, system: 'metric', one: 'liter', many: 'liters', abbr: 'l' },
  tsp: { kind: 'volume', factor: 4.92892, system: 'both', one: 'teaspoon', many: 'teaspoons', abbr: 'tsp' },
  tbsp: { kind: 'volume', factor: 14.7868, system: 'both', one: 'tablespoon', many: 'tablespoons', abbr: 'tbsp' },
  cup: { kind: 'volume', factor: 236.588, system: 'us', one: 'cup', many: 'cups', abbr: 'cup' },
  floz: { kind: 'volume', factor: 29.5735, system: 'us', one: 'fluid ounce', many: 'fluid ounces', abbr: 'fl oz' },
  pint: { kind: 'volume', factor: 473.176, system: 'us', one: 'pint', many: 'pints', abbr: 'pt' },
  quart: { kind: 'volume', factor: 946.353, system: 'us', one: 'quart', many: 'quarts', abbr: 'qt' },
  gallon: { kind: 'volume', factor: 3785.41, system: 'us', one: 'gallon', many: 'gallons', abbr: 'gal' },
  g: { kind: 'weight', factor: 1, system: 'metric', one: 'gram', many: 'grams', abbr: 'g' },
  kg: { kind: 'weight', factor: 1000, system: 'metric', one: 'kilogram', many: 'kilograms', abbr: 'kg' },
  oz: { kind: 'weight', factor: 28.3495, system: 'us', one: 'ounce', many: 'ounces', abbr: 'oz' },
  lb: { kind: 'weight', factor: 453.592, system: 'us', one: 'pound', many: 'pounds', abbr: 'lb' },
  clove: { kind: 'count', factor: 0, system: 'both', one: 'clove', many: 'cloves', abbr: 'clove' },
  pinch: { kind: 'count', factor: 0, system: 'both', one: 'pinch', many: 'pinches', abbr: 'pinch' },
  slice: { kind: 'count', factor: 0, system: 'both', one: 'slice', many: 'slices', abbr: 'slice' },
  sprig: { kind: 'count', factor: 0, system: 'both', one: 'sprig', many: 'sprigs', abbr: 'sprig' },
  stick: { kind: 'count', factor: 0, system: 'both', one: 'stick', many: 'sticks', abbr: 'stick' },
  can: { kind: 'count', factor: 0, system: 'both', one: 'can', many: 'cans', abbr: 'can' },
  jar: { kind: 'count', factor: 0, system: 'both', one: 'jar', many: 'jars', abbr: 'jar' },
  package: { kind: 'count', factor: 0, system: 'both', one: 'package', many: 'packages', abbr: 'pkg' },
  bunch: { kind: 'count', factor: 0, system: 'both', one: 'bunch', many: 'bunches', abbr: 'bunch' },
  head: { kind: 'count', factor: 0, system: 'both', one: 'head', many: 'heads', abbr: 'head' },
  stalk: { kind: 'count', factor: 0, system: 'both', one: 'stalk', many: 'stalks', abbr: 'stalk' }
}

const ALIASES: Record<string, string> = {
  ml: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  millilitre: 'ml',
  millilitres: 'ml',
  l: 'l',
  liter: 'l',
  liters: 'l',
  litre: 'l',
  litres: 'l',
  tsp: 'tsp',
  teaspoon: 'tsp',
  teaspoons: 'tsp',
  tbsp: 'tbsp',
  tablespoon: 'tbsp',
  tablespoons: 'tbsp',
  tbl: 'tbsp',
  tbs: 'tbsp',
  cup: 'cup',
  cups: 'cup',
  c: 'cup',
  floz: 'floz',
  pt: 'pint',
  pint: 'pint',
  pints: 'pint',
  qt: 'quart',
  quart: 'quart',
  quarts: 'quart',
  gal: 'gallon',
  gallon: 'gallon',
  gallons: 'gallon',
  g: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  oz: 'oz',
  ounce: 'oz',
  ounces: 'oz',
  lb: 'lb',
  lbs: 'lb',
  pound: 'lb',
  pounds: 'lb',
  clove: 'clove',
  cloves: 'clove',
  pinch: 'pinch',
  pinches: 'pinch',
  slice: 'slice',
  slices: 'slice',
  sprig: 'sprig',
  sprigs: 'sprig',
  stick: 'stick',
  sticks: 'stick',
  can: 'can',
  cans: 'can',
  jar: 'jar',
  jars: 'jar',
  package: 'package',
  packages: 'package',
  pkg: 'package',
  bunch: 'bunch',
  bunches: 'bunch',
  head: 'head',
  heads: 'head',
  stalk: 'stalk',
  stalks: 'stalk'
}

/** Grams per cup for foods you don't pour; matched by keyword, most specific first. */
const DENSITIES: Array<[keyword: string, gramsPerCup: number]> = [
  ['brown sugar', 220],
  ['powdered sugar', 120],
  ['chocolate chips', 170],
  ['shredded cheese', 113],
  ['flour', 125],
  ['sugar', 200],
  ['butter', 227],
  ['rice', 185],
  ['oats', 90],
  ['cocoa', 85],
  ['nuts', 140]
]

export function canonicalRecipeUnit(raw: string | null | undefined): string | null {
  if (!raw) return null
  const key = raw.toLowerCase().replace(/[^a-z]/g, '')
  return ALIASES[key] ?? null
}

/** Display name for a unit: written out ("grams") or abbreviated ("g"). */
export function unitDisplay(unit: string, quantity: number, abbreviate = false): string {
  const def = UNITS[unit]
  if (!def) return unit
  if (abbreviate) return def.abbr
  return quantity === 1 ? def.one : def.many
}

const round2 = (n: number): number => Math.round(n * 100) / 100

function densityFor(foodName: string): number | null {
  const name = foodName.toLowerCase()
  for (const [keyword, gramsPerCup] of DENSITIES) {
    if (name.includes(keyword)) return gramsPerCup
  }
  return null
}

export interface ConvertedQuantity {
  quantity: number
  unit: string
}

/**
 * Convert one quantity into the target system. Returns null when the unit
 * needs no conversion: count units, spoons (they stay as they are in both
 * systems), or units already in the target system.
 */
export function convertQuantity(
  quantity: number,
  from: string,
  to: UnitSystem,
  foodName: string
): ConvertedQuantity | null {
  const def = UNITS[from]
  if (!def || def.kind === 'count') return null
  if (from === 'tsp' || from === 'tbsp') return null
  if (def.system === to) return null

  if (def.kind === 'volume') {
    const ml = quantity * def.factor
    if (to === 'metric') {
      if (from === 'cup') {
        const density = densityFor(foodName)
        if (density !== null) return { quantity: round2(quantity * density), unit: 'g' }
      }
      if (ml >= 1000) return { quantity: round2(ml / 1000), unit: 'l' }
      return { quantity: round2(ml), unit: 'ml' }
    }
    if (ml >= 59.147) return { quantity: round2(ml / 236.588), unit: 'cup' }
    if (ml >= 7.3934) return { quantity: round2(ml / 14.7868), unit: 'tbsp' }
    return { quantity: round2(ml / 4.92892), unit: 'tsp' }
  }

  const grams = quantity * def.factor
  if (to === 'metric') {
    if (grams >= 1000) return { quantity: round2(grams / 1000), unit: 'kg' }
    return { quantity: round2(grams), unit: 'g' }
  }
  if (grams >= 453.592) return { quantity: round2(grams / 453.592), unit: 'lb' }
  return { quantity: round2(grams / 28.3495), unit: 'oz' }
}

/**
 * Convert oven temperatures inside step text: "350°F" ↔ "175°C". Fahrenheit
 * rounds to 25, Celsius to 5, the way recipes are actually written. A missing
 * degree sign stays missing.
 */
export function convertTemperatures(text: string, to: UnitSystem): string {
  return text.replace(
    /(\d{2,3})(\s*)(°?)(\s*)([FC])\b/g,
    (match, num: string, ws1: string, deg: string, ws2: string, unit: string) => {
      const from = unit as 'F' | 'C'
      if ((from === 'F') === (to === 'us')) return match
      const n = Number(num)
      const converted = from === 'F' ? ((n - 32) * 5) / 9 : (n * 9) / 5 + 32
      const rounded = to === 'metric' ? Math.round(converted / 5) * 5 : Math.round(converted / 25) * 25
      return `${rounded}${ws1}${deg}${ws2}${to === 'metric' ? 'C' : 'F'}`
    }
  )
}
