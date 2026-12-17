import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createCalendarService } from '../../src/main/services/calendarService'
import { createEventService } from '../../src/main/services/eventService'
import { createHolidayService, type HolidayService } from '../../src/main/services/holidayService'

const CHI = 'America/Chicago'

describe('US holidays calendar', () => {
  let handle: DbHandle
  let holidays: HolidayService
  let clock: string

  beforeEach(() => {
    handle = openDatabase(':memory:')
    clock = '2026-06-10T18:00:00Z'
    holidays = createHolidayService({
      db: handle.db,
      calendarService: createCalendarService(handle.db),
      eventService: createEventService(handle.db),
      deviceTz: () => CHI,
      now: () => clock
    })
  })

  const holidayCount = (): number =>
    (handle.sqlite.prepare("SELECT COUNT(*) AS n FROM events WHERE title = 'Thanksgiving'").get() as { n: number }).n

  it('creates the calendar and fills three years the first time', () => {
    const result = holidays.subscribe()
    expect(result).toMatchObject({ created: 33, skipped: 0 })
    expect(holidays.isSubscribed()).toBe(true)
    expect(holidayCount()).toBe(3)
  })

  it('is idempotent: pressing it again adds nothing', () => {
    holidays.subscribe()
    const again = holidays.subscribe()
    expect(again.created).toBe(0)
    expect(again.skipped).toBe(33)
    expect(holidayCount()).toBe(3)
  })

  it('tops up a new year without duplicating the old ones', () => {
    holidays.subscribe(0)
    expect(holidayCount()).toBe(1)
    // a year later, asking again fills in the new years
    clock = '2027-06-10T18:00:00Z'
    const result = holidays.subscribe(2)
    expect(result.created).toBe(33)
    // the 2026 one is still there, and 2027-2029 join it
    expect(holidayCount()).toBe(4)
  })

  it('writes all-day events that are not given a reminder', () => {
    const calendarId = holidays.subscribe().calendarId
    const row = handle.sqlite
      .prepare("SELECT all_day, reminder_minutes FROM events WHERE title = 'Christmas Day' AND calendar_id = ?")
      .get(calendarId) as { all_day: number; reminder_minutes: number }
    expect(row.all_day).toBe(1)
    expect(row.reminder_minutes).toBe(-1)
  })

  it('puts them on the right days, in the device zone', () => {
    const calendarId = holidays.subscribe().calendarId
    const row = handle.sqlite
      .prepare("SELECT start_at FROM events WHERE title = 'Independence Day' AND calendar_id = ?")
      .get(calendarId) as { start_at: string }
    // 2026-07-04 00:00 CDT is 05:00Z
    expect(row.start_at).toBe('2026-07-04T05:00:00Z')
  })

  it('only builds one US Holidays calendar even if the others are hidden', () => {
    holidays.subscribe()
    holidays.subscribe()
    const count = handle.sqlite
      .prepare("SELECT COUNT(*) AS n FROM calendars WHERE name = 'US Holidays'")
      .get() as { n: number }
    expect(count.n).toBe(1)
  })
})
