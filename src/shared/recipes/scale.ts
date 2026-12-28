/**
 * Servings scaling and line formatting for parsed ingredients. Scaling
 * multiplies quantities (both ends of a range); formatting renders a parsed
 * line back to text — units written out ("200 grams") or abbreviated
 * ("200 g"), quantities as fraction glyphs where a cook would recognize them.
 */

import type { ParsedIngredient } from './ingredientLine'
import { unitDisplay } from './units'

/** The multiplier that takes a recipe written for baseServings to servings. */
export function scaleFactor(servings: number, baseServings: number): number {
  return servings / baseServings
}

const GLYPHS: Array<[value: number, glyph: string]> = [
  [0.125, '⅛'],
  [0.2, '⅕'],
  [0.25, '¼'],
  [1 / 3, '⅓'],
  [0.4, '⅖'],
  [0.5, '½'],
  [0.6, '⅗'],
  [2 / 3, '⅔'],
  [0.75, '¾'],
  [0.8, '⅘']
]

/** 0.5 → "½", 1.5 → "1½", 2 → "2", 1.234 → "1.23". */
export function formatQuantity(q: number): string {
  const rounded = Math.round(q * 100) / 100
  const whole = Math.floor(rounded)
  const frac = rounded - whole
  for (const [value, glyph] of GLYPHS) {
    if (Math.abs(frac - value) < 0.02) return whole > 0 ? `${whole}${glyph}` : glyph
  }
  return frac === 0 ? String(whole) : String(rounded)
}

const round2 = (n: number): number => Math.round(n * 100) / 100

/** Scale a parsed line by factor; headings and unquantified lines pass through. */
export function scaleParsed(p: ParsedIngredient, factor: number): ParsedIngredient {
  if (p.heading || p.quantity === null) return p
  return {
    ...p,
    quantity: round2(p.quantity * factor),
    quantityMax: p.quantityMax === null ? null : round2(p.quantityMax * factor)
  }
}

export interface FormatOptions {
  abbreviate?: boolean
}

/** Render a parsed line back to text, e.g. "1–2 tablespoons olive oil". */
export function formatIngredient(p: ParsedIngredient, opts: FormatOptions = {}): string {
  if (p.heading) return p.raw
  const note = p.note ? ` (${p.note})` : ''
  if (p.quantity === null) return `${p.name}${note}`.trim()
  const shown = p.quantityMax ?? p.quantity
  const qty =
    p.quantityMax === null
      ? formatQuantity(p.quantity)
      : `${formatQuantity(p.quantity)}–${formatQuantity(p.quantityMax)}`
  const unit = p.unit ? ` ${unitDisplay(p.unit, shown, opts.abbreviate)}` : ''
  return `${qty}${unit} ${p.name}${note}`.trim()
}
