import { describe, expect, it } from 'vitest'
import {
  HOLIDAYS,
  HOLIDAY_IDS,
  decorationsForDisplay,
  dressingWindow,
  dressingWindowLabel,
  isDressing,
  DEFAULT_HOLIDAYS,
  type Holiday,
  type HolidayId
} from '@shared/decorations'
import { DEFAULT_SETTINGS } from '@shared/types'

const holiday = (id: HolidayId): Holiday => HOLIDAYS.find((h) => h.id === id)!
const everyHoliday = { decorations: true, holidays: [...HOLIDAY_IDS] }

/** Every day of `year`, as ISO dates. */
function days(year: number): string[] {
  const out: string[] = []
  for (let month = 1; month <= 12; month++) {
    for (let day = 1; day <= 31; day++) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      // reject the 31st of a short month without pulling in a date library here
      if (new Date(`${iso}T12:00:00Z`).toISOString().slice(0, 10) === iso) out.push(iso)
    }
  }
  return out
}

describe('dressing the wall for a holiday', () => {
  it('gives every holiday its own hat, motif and tint', () => {
    expect(HOLIDAY_IDS).toEqual(HOLIDAYS.map((h) => h.id))
    const motifs = new Set<string>()
    const hats = new Set<string>()
    const accents = new Set<string>()
    for (const id of HOLIDAY_IDS) {
      const d = holiday(id)
      expect(d.id).toBe(id)
      expect(d.title.length).toBeGreaterThan(0)
      expect(d.hat.length).toBeGreaterThan(0)
      expect(d.motif.length).toBeGreaterThan(0)
      expect(d.accent).toMatch(/^#[0-9A-Fa-f]{6}$/)
      expect(d.lead + d.tail).toBeGreaterThan(0)
      motifs.add(d.motif)
      hats.add(d.hat)
      accents.add(d.accent)
    }
    // a shared glyph or tint would make two holidays look alike on the wall
    expect(motifs.size).toBe(HOLIDAY_IDS.length)
    expect(hats.size).toBe(HOLIDAY_IDS.length)
    expect(accents.size).toBe(HOLIDAY_IDS.length)
  })

  it('counts the window from the day the holiday actually falls on', () => {
    // Halloween is a date, so the garland goes up a week before and comes down
    // the morning after — not for the whole of October
    expect(dressingWindow(holiday('spooky'), 2026)).toEqual({
      from: '2026-10-24',
      to: '2026-11-01'
    })
    // the Fourth keeps two days on either side of a summer weekend
    expect(dressingWindow(holiday('fireworks'), 2026)).toEqual({
      from: '2026-06-28',
      to: '2026-07-06'
    })
    // Christmas is a season: a tree up for December, gone by the second of January
    expect(dressingWindow(holiday('festive'), 2026)).toEqual({
      from: '2026-12-01',
      to: '2027-01-02'
    })
  })

  it('follows Thanksgiving, which moves every year', () => {
    // fourth Thursday of November: the 26th in 2026, the 25th in 2027
    expect(dressingWindow(holiday('harvest'), 2026)).toEqual({
      from: '2026-11-19',
      to: '2026-11-27'
    })
    expect(dressingWindow(holiday('harvest'), 2027)).toEqual({
      from: '2027-11-18',
      to: '2027-11-26'
    })
  })

  it("keeps December up on New Year's Day, because that garland is last year's", () => {
    const festive = holiday('festive')
    expect(isDressing(festive, '2027-01-02')).toBe(true)
    expect(isDressing(festive, '2027-01-03')).toBe(false)
    expect(isDressing(festive, '2026-11-30')).toBe(false)
    expect(isDressing(festive, '2026-12-01')).toBe(true)
    // and the boundary is inclusive on the day it starts
    expect(isDressing(holiday('spooky'), '2026-10-24')).toBe(true)
    expect(isDressing(holiday('spooky'), '2026-10-23')).toBe(false)
  })

  it('dresses the wall for one holiday at a time, on any palette', () => {
    // the palette is not an argument: a house on the paper planner still gets
    // its pumpkins, which is what the frame used to get wrong
    const all = days(2026)
    for (const iso of all) {
      const dressing = HOLIDAYS.filter((h) => isDressing(h, iso))
      expect(dressing.length).toBeLessThanOrEqual(1)
    }
    expect(decorationsForDisplay(everyHoliday, '2026-10-28')?.id).toBe('spooky')
    expect(decorationsForDisplay(everyHoliday, '2026-10-28')?.motif).toBe('🕷️')
    // a quiet week in the middle of the month is quiet
    expect(decorationsForDisplay(everyHoliday, '2026-10-14')).toBeNull()
  })

  it('dresses the wall only when it is switched on and that holiday is chosen', () => {
    expect(decorationsForDisplay({ ...everyHoliday, decorations: false }, '2026-10-28')).toBeNull()
    expect(
      decorationsForDisplay({ decorations: true, holidays: ['festive'] }, '2026-10-28')
    ).toBeNull()
    expect(decorationsForDisplay({ decorations: true, holidays: [] }, '2026-12-20')).toBeNull()
    // the hat comes from the same answer as the trim, so the two cannot disagree
    expect(decorationsForDisplay(everyHoliday, '2026-12-20')?.hat).toBe('🎅')
  })

  it('says the days in words, for a picker that has to explain a bare wall', () => {
    expect(dressingWindowLabel(holiday('spooky'), 2026)).toBe('Oct 24 – Nov 1')
    expect(dressingWindowLabel(holiday('harvest'), 2026)).toBe('Nov 19 – Nov 27')
    expect(dressingWindowLabel(holiday('festive'), 2026)).toBe('Dec 1 – Jan 2')
  })

  it('ships switched on for every holiday, so a wall looks dressed without a visit to settings', () => {
    expect(DEFAULT_SETTINGS.display.decorations).toBe(true)
    expect(DEFAULT_SETTINGS.display.holidays).toEqual(DEFAULT_HOLIDAYS)
    expect([...DEFAULT_SETTINGS.display.holidays].sort()).toEqual([...HOLIDAY_IDS].sort())
  })
})
