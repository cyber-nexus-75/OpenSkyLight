/**
 * One recipe ingredient line, parsed. A line is either a heading ("# For the
 * sauce"), a quantified ingredient ("200 g spaghetti", "1–2 tbsp olive oil",
 * "1 1/2 cups flour") or an unquantified one ("salt to taste"). Size words
 * stay in the name; a trailing parenthetical becomes the note. The raw line
 * is kept so the recipe can always be shown as it was written.
 */

import { canonicalRecipeUnit } from './units'

export interface ParsedIngredient {
  /** the original line, trimmed */
  raw: string
  heading: boolean
  /** lower bound of the quantity, or the exact quantity */
  quantity: number | null
  /** upper bound for ranges ("1–2"), else null */
  quantityMax: number | null
  /** canonical recipe unit (see units.ts), else null */
  unit: string | null
  name: string
  note: string | null
}

const FRACTIONS: Record<string, number> = {
  '½': 0.5,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '¼': 0.25,
  '¾': 0.75,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
  '⅕': 0.2,
  '⅖': 0.4,
  '⅗': 0.6,
  '⅘': 0.8,
  '⅙': 1 / 6,
  '⅚': 5 / 6
}

const FRACTION_CHARS = '½⅓¼¾⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚'
const NUMBER_PATTERN = `(?:\\d+\\s+)?\\d+\\/\\d+|\\d+(?:\\.\\d+)?|[${FRACTION_CHARS}]`
const QUANTITY_RE = new RegExp(`^(${NUMBER_PATTERN})(?:\\s*[-–]\\s*(${NUMBER_PATTERN}))?\\s+`)

function parseNumber(token: string): number | null {
  if (token in FRACTIONS) return FRACTIONS[token]
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(token)
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3])
  const frac = /^(\d+)\/(\d+)$/.exec(token)
  if (frac) return Number(frac[1]) / Number(frac[2])
  if (/^\d+(\.\d+)?$/.test(token)) return Number(token)
  return null
}

/** Parse one ingredient line; null for blank lines. */
export function parseIngredientLine(line: string): ParsedIngredient | null {
  const raw = line.trim()
  if (!raw) return null

  if (raw.startsWith('#')) {
    return { raw, heading: true, quantity: null, quantityMax: null, unit: null, name: raw.slice(1).trim(), note: null }
  }

  const qtyMatch = QUANTITY_RE.exec(raw)
  if (!qtyMatch) {
    return { raw, heading: false, quantity: null, quantityMax: null, unit: null, name: raw, note: null }
  }

  const quantity = parseNumber(qtyMatch[1])
  const quantityMax = qtyMatch[2] ? parseNumber(qtyMatch[2]) : null
  if (quantity === null) {
    return { raw, heading: false, quantity: null, quantityMax: null, unit: null, name: raw, note: null }
  }

  let rest = raw.slice(qtyMatch[0].length)
  let unit: string | null = null
  const firstToken = rest.split(/\s+/)[0]
  const maybeUnit = canonicalRecipeUnit(firstToken)
  if (maybeUnit) {
    unit = maybeUnit
    rest = rest.slice(firstToken.length).trim()
    if (rest.startsWith('of ')) rest = rest.slice(3)
  }

  let note: string | null = null
  const noteMatch = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(rest)
  if (noteMatch && noteMatch[1].trim()) {
    rest = noteMatch[1].trim()
    note = noteMatch[2].trim()
  }

  return { raw, heading: false, quantity, quantityMax, unit, name: rest.trim(), note }
}
