/**
 * Seasonal trimmings: a small emoji hat on each face and a garland along the
 * bottom of the home screen, keyed to the palette that is in season.
 *
 * Deliberately tiny and switchable. A wall display that grows pumpkins in
 * October should be a setting, not a surprise, and it should cost nothing the
 * rest of the year.
 */
import type { PaletteId } from './themes'

export interface Decorations {
  /** worn by every profile picture */
  hat: string
  /** repeated along the bottom edge of the home screen */
  garland: string
  title: string
}

export const SEASONAL_DECORATIONS: Partial<Record<PaletteId, Decorations>> = {
  spooky: { hat: '🎃', garland: '🕸️', title: 'Halloween' },
  harvest: { hat: '🍂', garland: '🦃', title: 'Thanksgiving' },
  festive: { hat: '🎅', garland: '🎄', title: 'Holidays' },
  blossom: { hat: '💗', garland: '🌸', title: "Valentine's" },
  fireworks: { hat: '🎆', garland: '🇺🇸', title: 'The Fourth' }
}

/** The trimmings for a palette, or null when that palette has none. */
export function decorationsFor(paletteId: PaletteId): Decorations | null {
  return SEASONAL_DECORATIONS[paletteId] ?? null
}
