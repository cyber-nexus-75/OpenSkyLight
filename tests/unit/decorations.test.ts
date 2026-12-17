import { describe, expect, it } from 'vitest'
import {
  HOLIDAYS,
  HOLIDAY_IDS,
  SEASONAL_DECORATIONS,
  decorationsFor,
  decorationsForDisplay,
  holidayOf
} from '@shared/decorations'
import { DEFAULT_SETTINGS } from '@shared/types'

describe('dressing the wall for a holiday', () => {
  it('knows which palettes are a holiday and which are everyday', () => {
    expect(holidayOf('spooky')).toBe('spooky')
    expect(holidayOf('festive')).toBe('festive')
    expect(holidayOf('classic')).toBeNull()
    expect(holidayOf('sage')).toBeNull()
    expect(decorationsFor('classic')).toBeNull()
  })

  it('gives every holiday a frame, a corner, a hat and a tint of its own', () => {
    expect(HOLIDAYS.map((h) => h.id)).toEqual([...HOLIDAY_IDS])
    const frames = new Set<string>()
    const corners = new Set<string>()
    for (const id of HOLIDAY_IDS) {
      const d = SEASONAL_DECORATIONS[id]
      expect(d.id).toBe(id)
      expect(d.hat.length).toBeGreaterThan(0)
      expect(d.frame.length).toBeGreaterThan(0)
      expect(d.corner.length).toBeGreaterThan(0)
      expect(d.accent).toMatch(/^#[0-9A-Fa-f]{6}$/)
      frames.add(d.frame)
      corners.add(d.corner)
    }
    // a shared glyph would make two holidays look alike on the border
    expect(frames.size).toBe(HOLIDAY_IDS.length)
    expect(corners.size).toBe(HOLIDAY_IDS.length)
  })

  it('dresses the wall only when it is switched on and that holiday is chosen', () => {
    const all = { decorations: true, holidays: [...HOLIDAY_IDS] }
    expect(decorationsForDisplay(all, 'spooky')?.frame).toBe('🕸️')

    // switched off entirely
    expect(decorationsForDisplay({ ...all, decorations: false }, 'spooky')).toBeNull()
    // switched on, but not for this one
    expect(decorationsForDisplay({ decorations: true, holidays: ['festive'] }, 'spooky')).toBeNull()
    expect(decorationsForDisplay({ decorations: true, holidays: [] }, 'festive')).toBeNull()
    // and an everyday palette is never dressed, whatever the setting says
    expect(decorationsForDisplay(all, 'sage')).toBeNull()
  })

  it('ships switched on for every holiday, so a wall looks dressed without a visit to settings', () => {
    expect(DEFAULT_SETTINGS.display.decorations).toBe(true)
    expect([...DEFAULT_SETTINGS.display.holidays].sort()).toEqual([...HOLIDAY_IDS].sort())
  })
})
