/**
 * Seasonal trimmings: a garland above and below the screens, and a hat on every
 * face.
 *
 * Two things keep it from being wallpaper. It belongs to a *day*, not to a
 * theme: each holiday owns a short window around the date it actually falls on,
 * so the trim arrives when the holiday does and leaves when it goes — the
 * palette keeps its own, longer season (all of October, all of November) and no
 * longer decides whether the wall is dressed, so a house that likes the paper
 * planner still gets its pumpkins. And the trim is drawn, not tiled: the frame is
 * a strip with a height of its own, so no glyph ever lands on a calendar cell.
 */
import { DateTime } from 'luxon'
import { nthWeekdayOfMonth } from './usHolidays'

/** The holidays that can dress the wall. */
export type HolidayId = 'blossom' | 'fireworks' | 'spooky' | 'harvest' | 'festive'

/** A holiday, the day it falls on, and how long it is allowed to dress the wall. */
export interface Holiday {
  id: HolidayId
  title: string
  /** the day itself in `year`, as a local `YYYY-MM-DD` */
  dayOf: (year: number) => string
  /** days before `dayOf` that the wall starts dressing */
  lead: number
  /** and days after it that it stops */
  tail: number
  /** worn by every profile picture */
  hat: string
  /** the one glyph the trim hangs at each end */
  motif: string
  /** the tint of the garland */
  accent: string
}

/** The holidays that keep the same day every year. */
function fixedDay(month: number, day: number): (year: number) => string {
  return (year) => DateTime.fromObject({ year, month, day }).toISODate()!
}

/**
 * In date order, because a settings row reads as a year and the trim takes the
 * first holiday whose window is open.
 *
 * The windows are deliberately uneven. A house puts the tree up for the whole of
 * December and wants it gone by the second, while the Fourth is over the morning
 * after; either side is counted from the holiday itself, so Thanksgiving follows
 * the fourth Thursday wherever that lands instead of sitting on a fixed date.
 */
export const HOLIDAYS: readonly Holiday[] = [
  {
    id: 'blossom',
    title: "Valentine's",
    dayOf: fixedDay(2, 14),
    lead: 13,
    tail: 1,
    hat: '💗',
    motif: '🌸',
    accent: '#D6336C'
  },
  {
    id: 'fireworks',
    title: 'The Fourth',
    dayOf: fixedDay(7, 4),
    lead: 6,
    tail: 2,
    hat: '🎆',
    motif: '🇺🇸',
    accent: '#1B4B8F'
  },
  {
    id: 'spooky',
    title: 'Halloween',
    dayOf: fixedDay(10, 31),
    lead: 7,
    tail: 1,
    hat: '🎃',
    motif: '🕷️',
    accent: '#8E4EC6'
  },
  {
    id: 'harvest',
    title: 'Thanksgiving',
    dayOf: (year) => nthWeekdayOfMonth(year, 11, 4, 4).toISODate()!,
    lead: 7,
    tail: 1,
    hat: '🦃',
    motif: '🍂',
    accent: '#B45309'
  },
  {
    id: 'festive',
    title: 'Holidays',
    dayOf: fixedDay(12, 25),
    lead: 24,
    tail: 8,
    hat: '🎅',
    motif: '🎄',
    accent: '#B91C1C'
  }
]

export const HOLIDAY_IDS: readonly HolidayId[] = HOLIDAYS.map((h) => h.id)

/** Every holiday may dress the wall until someone says otherwise. */
export const DEFAULT_HOLIDAYS: HolidayId[] = [...HOLIDAY_IDS]

/** What the display setting says about dressing the wall. */
export interface DecorationSetting {
  /** the master switch */
  decorations: boolean
  /** the holidays allowed to dress it; empty means none of them */
  holidays: readonly HolidayId[]
}

/** What dresses the wall, once the day has picked the holiday. */
export interface Decorations {
  id: HolidayId
  title: string
  hat: string
  motif: string
  accent: string
}

/** The days a holiday dresses the wall in `year`, both ends included. */
export function dressingWindow(holiday: Holiday, year: number): { from: string; to: string } {
  const day = DateTime.fromISO(holiday.dayOf(year))
  return {
    from: day.minus({ days: holiday.lead }).toISODate()!,
    to: day.plus({ days: holiday.tail }).toISODate()!
  }
}

/**
 * Whether `isoDate` falls in the holiday's window. The year before `isoDate` is
 * asked as well, because December's window runs into January: on the 1st, the
 * garland still up is last year's.
 */
export function isDressing(holiday: Holiday, isoDate: string): boolean {
  const year = Number(isoDate.slice(0, 4))
  return [year - 1, year].some((candidate) => {
    const { from, to } = dressingWindow(holiday, candidate)
    return isoDate >= from && isoDate <= to
  })
}

/** "Oct 24 – Nov 1": why the wall is bare in the middle of the month. */
export function dressingWindowLabel(holiday: Holiday, year: number): string {
  const { from, to } = dressingWindow(holiday, year)
  const short = (iso: string): string => DateTime.fromISO(iso).toFormat('LLL d')
  return `${short(from)} – ${short(to)}`
}

/**
 * What dresses the wall on `isoDate`, or null: switched off, that holiday not
 * chosen, or simply not its week. No palette in sight — the theme says what the
 * wall is made of, the calendar says whether it is dressed.
 */
export function decorationsForDisplay(
  display: DecorationSetting,
  isoDate: string
): Decorations | null {
  if (!display.decorations) return null
  const holiday = HOLIDAYS.find((h) => display.holidays.includes(h.id) && isDressing(h, isoDate))
  if (!holiday) return null
  const { id, title, hat, motif, accent } = holiday
  return { id, title, hat, motif, accent }
}
