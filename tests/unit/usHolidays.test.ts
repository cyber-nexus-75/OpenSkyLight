import { describe, expect, it } from 'vitest'
import { usHolidays, usHolidaysBetween } from '../../src/shared/usHolidays'

describe('US holidays', () => {
  it('places the fixed days', () => {
    const byTitle = new Map(usHolidays(2026).map((h) => [h.title, h.date]))
    expect(byTitle.get("New Year's Day")).toBe('2026-01-01')
    expect(byTitle.get('Juneteenth')).toBe('2026-06-19')
    expect(byTitle.get('Independence Day')).toBe('2026-07-04')
    expect(byTitle.get('Veterans Day')).toBe('2026-11-11')
    expect(byTitle.get('Christmas Day')).toBe('2026-12-25')
  })

  it('places the ones that move', () => {
    const byTitle = new Map(usHolidays(2026).map((h) => [h.title, h.date]))
    expect(byTitle.get('Martin Luther King Jr. Day')).toBe('2026-01-19') // 3rd Monday
    expect(byTitle.get("Presidents' Day")).toBe('2026-02-16') // 3rd Monday
    expect(byTitle.get('Memorial Day')).toBe('2026-05-25') // last Monday
    expect(byTitle.get('Labor Day')).toBe('2026-09-07') // 1st Monday
    expect(byTitle.get('Indigenous Peoples’ Day')).toBe('2026-10-12') // 2nd Monday
    expect(byTitle.get('Thanksgiving')).toBe('2026-11-26') // 4th Thursday
  })

  it('moves them correctly in a different year', () => {
    const byTitle = new Map(usHolidays(2027).map((h) => [h.title, h.date]))
    expect(byTitle.get('Martin Luther King Jr. Day')).toBe('2027-01-18')
    expect(byTitle.get('Thanksgiving')).toBe('2027-11-25')
    expect(byTitle.get('Memorial Day')).toBe('2027-05-31')
  })

  it('returns a year in date order, once each', () => {
    const year = usHolidays(2026)
    expect(year).toHaveLength(11)
    expect(new Set(year.map((h) => h.date)).size).toBe(11)
    expect([...year].sort((a, b) => a.date.localeCompare(b.date))).toEqual(year)
  })

  it('spans several years when asked', () => {
    const list = usHolidaysBetween(2026, 2028)
    expect(list).toHaveLength(33)
    expect(list.at(-1)?.date.startsWith('2028')).toBe(true)
  })

  it('handles a leap year February without inventing a holiday on the 29th', () => {
    const dates = usHolidays(2028).map((h) => h.date)
    expect(dates).not.toContain('2028-02-29')
    expect(dates).toContain('2028-02-21') // 3rd Monday of Feb 2028
  })
})
