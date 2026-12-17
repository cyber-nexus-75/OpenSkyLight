import { and, eq, isNull } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { calendars, events } from '../db/schema'
import { isoUtc } from '@shared/dates'
import { usHolidaysBetween } from '@shared/usHolidays'
import type { CalendarService } from './calendarService'
import type { EventService } from './eventService'

const CALENDAR_NAME = 'US Holidays'
const CALENDAR_COLOR = '#46A758'

/**
 * Subscribe to the US holidays, as a normal local calendar you can hide like any
 * other. No provider, no download: the days are computed from rules in
 * @shared/usHolidays, so this works offline and the same way every year.
 *
 * Idempotent by (calendar, title, start): pressing the button again tops up the
 * years that are missing and never duplicates the ones that are there.
 */
export function createHolidayService(deps: {
  db: AppDb
  calendarService: CalendarService
  eventService: EventService
  deviceTz: () => string
  now?: () => string
}) {
  const { db, calendarService, eventService, deviceTz } = deps
  const now = deps.now ?? (() => isoUtc(DateTime.utc()))

  function ensureCalendar(): string {
    const existing = calendarService.list().find((c) => c.name === CALENDAR_NAME && c.provider === 'local')
    if (existing) return existing.id
    return calendarService.create({ name: CALENDAR_NAME, color: CALENDAR_COLOR }).id
  }

  /** Adds the holidays for this year and the `years` after it. */
  function subscribe(years = 2): { calendarId: string; created: number; skipped: number } {
    const zone = deviceTz()
    const calendarId = ensureCalendar()
    const thisYear = DateTime.fromISO(now(), { zone: 'utc' }).setZone(zone).year
    const wanted = usHolidaysBetween(thisYear, thisYear + Math.max(0, years))

    const already = new Set(
      db
        .select()
        .from(events)
        .where(and(eq(events.calendarId, calendarId), isNull(events.deletedAt)))
        .all()
        .map((row) => `${row.title}|${row.startAt}`)
    )

    let created = 0
    let skipped = 0
    for (const holiday of wanted) {
      const start = DateTime.fromISO(holiday.date, { zone }).startOf('day')
      const startAt = isoUtc(start)
      if (already.has(`${holiday.title}|${startAt}`)) {
        skipped += 1
        continue
      }
      eventService.create({
        calendarId,
        title: holiday.title,
        start: startAt,
        end: isoUtc(start.plus({ days: 1 })),
        tz: zone,
        allDay: true,
        personIds: [],
        // holidays are not appointments: no bell, and no countdown by default
        reminderMinutes: -1,
        recurrence: null
      })
      created += 1
    }
    return { calendarId, created, skipped }
  }

  /** Whether the calendar is already there, so the UI can say "added". */
  function isSubscribed(): boolean {
    return db
      .select()
      .from(calendars)
      .where(and(eq(calendars.name, CALENDAR_NAME), isNull(calendars.deletedAt)))
      .all()
      .length > 0
  }

  return { subscribe, isSubscribed }
}

export type HolidayService = ReturnType<typeof createHolidayService>
