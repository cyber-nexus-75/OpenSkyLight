/**
 * The US holidays a family wall calendar expects to see.
 *
 * Computed, not fetched: the same eleven days every year, five of which move
 * (third Monday, last Monday, fourth Thursday). Rules live here so the answer is
 * the same in a test as it is on the wall, and so nobody has to download a
 * calendar or remember what year Easter moved.
 */
import { DateTime } from 'luxon'

export interface UsHoliday {
  /** YYYY-MM-DD in the device zone */
  date: string
  title: string
}

/** The `n`th `weekday` (1 = Monday … 7 = Sunday) of a month. */
export function nthWeekdayOfMonth(year: number, month: number, weekday: number, n: number): DateTime {
  const first = DateTime.fromObject({ year, month, day: 1 })
  const offset = (weekday - first.weekday + 7) % 7
  return first.plus({ days: offset + (n - 1) * 7 })
}

/** The last `weekday` of a month. */
function lastWeekday(year: number, month: number, weekday: number): DateTime {
  const last = DateTime.fromObject({ year, month, day: 1 }).endOf('month').startOf('day')
  const offset = (last.weekday - weekday + 7) % 7
  return last.minus({ days: offset })
}

const fixed = (year: number, month: number, day: number): DateTime =>
  DateTime.fromObject({ year, month, day }).startOf('day')

/** Every US holiday in one calendar year, in date order. */
export function usHolidays(year: number): UsHoliday[] {
  const days: Array<[DateTime, string]> = [
    [fixed(year, 1, 1), "New Year's Day"],
    [nthWeekdayOfMonth(year, 1, 1, 3), 'Martin Luther King Jr. Day'],
    [nthWeekdayOfMonth(year, 2, 1, 3), "Presidents' Day"],
    [lastWeekday(year, 5, 1), 'Memorial Day'],
    [fixed(year, 6, 19), 'Juneteenth'],
    [fixed(year, 7, 4), 'Independence Day'],
    [nthWeekdayOfMonth(year, 9, 1, 1), 'Labor Day'],
    [nthWeekdayOfMonth(year, 10, 1, 2), 'Indigenous Peoples’ Day'],
    [fixed(year, 11, 11), 'Veterans Day'],
    [nthWeekdayOfMonth(year, 11, 4, 4), 'Thanksgiving'],
    [fixed(year, 12, 25), 'Christmas Day']
  ]
  return days
    .map(([date, title]) => ({ date: date.toISODate()!, title }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** The holidays for a span of years, inclusive. */
export function usHolidaysBetween(firstYear: number, lastYear: number): UsHoliday[] {
  const out: UsHoliday[] = []
  for (let year = firstYear; year <= lastYear; year++) out.push(...usHolidays(year))
  return out
}
