/**
 * Seasonal trimmings: a small emoji hat on each face, and a frame of the same
 * motif around the edges of the display.
 *
 * Deliberately tiny and switchable. A wall display that grows pumpkins in
 * October should be a setting, not a surprise — and which holidays are allowed
 * to dress the wall is a setting too, because a house that keeps a garland up
 * from December into February is not a house that wants a heart border.
 */
import type { PaletteId } from './themes'

/** The holidays that can dress the wall: the seasonal palettes, one each. */
export type HolidayId = 'blossom' | 'fireworks' | 'spooky' | 'harvest' | 'festive'

export const HOLIDAY_IDS: readonly HolidayId[] = [
  'blossom',
  'fireworks',
  'spooky',
  'harvest',
  'festive'
]

/** What a picker offers, and what the settings row shows. */
export const HOLIDAYS: readonly { id: HolidayId; title: string; emoji: string }[] = [
  { id: 'blossom', title: "Valentine's", emoji: '💗' },
  { id: 'fireworks', title: 'The Fourth', emoji: '🎆' },
  { id: 'spooky', title: 'Halloween', emoji: '🎃' },
  { id: 'harvest', title: 'Thanksgiving', emoji: '🦃' },
  { id: 'festive', title: 'Holidays', emoji: '🎄' }
]

export interface Decorations {
  id: HolidayId
  /** worn by every profile picture */
  hat: string
  /** the edge pattern, repeated along all four borders */
  frame: string
  /** what sits in each corner, bigger than the frame */
  corner: string
  /** the tint the frame takes, so it belongs to the season it is in */
  accent: string
}

export const SEASONAL_DECORATIONS: Record<HolidayId, Decorations> = {
  spooky: { id: 'spooky', hat: '🎃', frame: '🕸️', corner: '🕷️', accent: '#8E4EC6' },
  harvest: { id: 'harvest', hat: '🍂', frame: '🍁', corner: '🦃', accent: '#B45309' },
  festive: { id: 'festive', hat: '🎅', frame: '🎄', corner: '⭐', accent: '#B91C1C' },
  blossom: { id: 'blossom', hat: '💗', frame: '🌸', corner: '💕', accent: '#D6336C' },
  fireworks: { id: 'fireworks', hat: '🎆', frame: '🇺🇸', corner: '✨', accent: '#1B4B8F' }
}

/** The holiday a palette dresses for, or null for the everyday palettes. */
export function holidayOf(paletteId: PaletteId): HolidayId | null {
  return (HOLIDAY_IDS as readonly string[]).includes(paletteId) ? (paletteId as HolidayId) : null
}

/** The trimmings for whatever palette is in season, ignoring the settings. */
export function decorationsFor(paletteId: PaletteId): Decorations | null {
  const id = holidayOf(paletteId)
  return id ? SEASONAL_DECORATIONS[id] : null
}

/** What the display setting says about dressing the wall. */
export interface DecorationSetting {
  /** the master switch */
  decorations: boolean
  /** the holidays allowed to dress it; empty means none of them */
  holidays: readonly HolidayId[]
}

/**
 * Whether the wall is dressed right now: in season, switched on, and that
 * holiday chosen. One answer for the hat, the frame and the settings row, so
 * the switch and the thing it draws cannot disagree.
 */
export function decorationsForDisplay(
  display: DecorationSetting,
  paletteId: PaletteId
): Decorations | null {
  const id = holidayOf(paletteId)
  if (!id || !display.decorations || !display.holidays.includes(id)) return null
  return SEASONAL_DECORATIONS[id]
}
