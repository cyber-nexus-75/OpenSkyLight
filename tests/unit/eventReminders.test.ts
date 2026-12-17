import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createCalendarService } from '../../src/main/services/calendarService'
import { createEventService, type EventService } from '../../src/main/services/eventService'
import { createSettingsService } from '../../src/main/services/settingsService'
import {
  createEventRemindersService,
  type EventRemindersService
} from '../../src/main/services/eventRemindersService'

const CHI = 'America/Chicago'

/**
 * Event reminders: a lead time on an event, answered per occurrence.
 *
 * The clock is injected, so these stand at a chosen instant instead of waiting
 * for one — a reminder that only works when you watch it happen is untested.
 */
describe('event reminders', () => {
  let handle: DbHandle
  let events: EventService
  let reminders: EventRemindersService
  let clock: string
  let calendarId: string

  function createEvent(startIso: string, endIso: string, reminderMinutes: number | null = null): string {
    const dto = events.create({
      calendarId,
      title: 'Swimming',
      start: startIso,
      end: endIso,
      tz: CHI,
      allDay: false,
      personIds: [],
      reminderMinutes,
      recurrence: null
    })
    return dto.id
  }

  beforeEach(() => {
    handle = openDatabase(':memory:')
    events = createEventService(handle.db)
    calendarId = createCalendarService(handle.db).list()[0].id
    clock = '2026-06-10T18:00:00Z'
    reminders = createEventRemindersService({
      db: handle.db,
      events,
      settings: createSettingsService(handle.db),
      now: () => clock
    })
    const settings = createSettingsService(handle.db)
    settings.set({ eventReminders: { enabled: true, minutesBefore: 30, chime: true } })
  })

  it('is silent while the feature is off', () => {
    createEvent('2026-06-10T18:20:00Z', '2026-06-10T19:00:00Z')
    clock = '2026-06-10T18:10:00Z'
    createSettingsService(handle.db).set({ eventReminders: { enabled: false, minutesBefore: 30, chime: true } })
    expect(reminders.due()).toHaveLength(0)
  })

  it('waits for the lead time, then names the event it is about', () => {
    const id = createEvent('2026-06-10T19:00:00Z', '2026-06-10T20:00:00Z')
    clock = '2026-06-10T18:29:00Z'
    expect(reminders.due()).toHaveLength(0)

    clock = '2026-06-10T18:30:00Z'
    const due = reminders.due()
    expect(due).toHaveLength(1)
    expect(due[0]).toMatchObject({
      eventId: id,
      occurrenceStart: '2026-06-10T19:00:00Z',
      title: 'Swimming',
      start: '2026-06-10T19:00:00Z',
      minutesBefore: 30,
      snoozed: false
    })
  })

  it('lets one event override the family default, including off', () => {
    createEvent('2026-06-10T19:00:00Z', '2026-06-10T20:00:00Z', 0)
    createEvent('2026-06-10T19:00:00Z', '2026-06-10T20:00:00Z', -1)
    clock = '2026-06-10T18:45:00Z'
    // the "at start" event is not due yet, and the "off" one never will be
    expect(reminders.due()).toHaveLength(0)

    clock = '2026-06-10T19:00:00Z'
    const due = reminders.due()
    expect(due).toHaveLength(1)
    expect(due[0].minutesBefore).toBe(0)
  })

  it('stops once the event has started — a late nudge is noise', () => {
    createEvent('2026-06-10T19:00:00Z', '2026-06-10T20:00:00Z')
    clock = '2026-06-10T19:01:00Z'
    expect(reminders.due()).toHaveLength(0)
  })

  it('comes back after a snooze, and not before', () => {
    const id = createEvent('2026-06-10T19:00:00Z', '2026-06-10T20:00:00Z')
    clock = '2026-06-10T18:30:00Z'
    const [due] = reminders.due()
    reminders.ack({
      eventId: id,
      occurrenceStart: due.occurrenceStart,
      status: 'snoozed',
      snoozeMinutes: 5
    })
    expect(reminders.due()).toHaveLength(0)

    clock = '2026-06-10T18:35:00Z'
    const [again] = reminders.due()
    expect(again.snoozed).toBe(true)
    expect(again.dueAt).toBe('2026-06-10T18:35:00Z')
  })

  it('a dismissed occurrence never returns, even across the lookahead window', () => {
    const id = createEvent('2026-06-10T19:00:00Z', '2026-06-10T20:00:00Z')
    clock = '2026-06-10T18:30:00Z'
    const [due] = reminders.due()
    reminders.ack({ eventId: id, occurrenceStart: due.occurrenceStart, status: 'dismissed' })
    clock = '2026-06-10T18:45:00Z'
    expect(reminders.due()).toHaveLength(0)
  })

  it('reminds once per occurrence of a repeating event', () => {
    events.create({
      calendarId,
      title: 'Practice',
      start: '2026-06-10T23:00:00Z',
      end: '2026-06-11T00:00:00Z',
      tz: CHI,
      allDay: false,
      personIds: [],
      recurrence: { freq: 'daily' }
    })
    clock = '2026-06-10T22:30:00Z'
    const [first] = reminders.due()
    expect(first.occurrenceStart).toBe('2026-06-10T23:00:00Z')
    reminders.ack({
      eventId: first.eventId,
      occurrenceStart: first.occurrenceStart,
      status: 'dismissed'
    })

    // tomorrow's occurrence is a different event instant, so it still nudges
    clock = '2026-06-11T22:30:00Z'
    const [next] = reminders.due()
    expect(next.occurrenceStart).toBe('2026-06-11T23:00:00Z')
  })

  it('answers idempotently: a second tap moves the answer rather than duplicating it', () => {
    const id = createEvent('2026-06-10T19:00:00Z', '2026-06-10T20:00:00Z')
    clock = '2026-06-10T18:30:00Z'
    const [due] = reminders.due()
    reminders.ack({ eventId: id, occurrenceStart: due.occurrenceStart, status: 'dismissed' })
    reminders.ack({ eventId: id, occurrenceStart: due.occurrenceStart, status: 'snoozed', snoozeMinutes: 10 })
    clock = '2026-06-10T18:40:00Z'
    expect(reminders.due()).toHaveLength(1)
    const rows = handle.sqlite.prepare('SELECT COUNT(*) AS n FROM event_reminder_acks').get() as { n: number }
    expect(rows.n).toBe(1)
  })

  it('leaves all-day events alone — "thirty minutes before" means nothing there', () => {
    events.create({
      calendarId,
      title: 'No school',
      start: '2026-06-10T05:00:00Z',
      end: '2026-06-11T05:00:00Z',
      tz: CHI,
      allDay: true,
      personIds: [],
      recurrence: null
    })
    clock = '2026-06-10T04:30:00Z'
    expect(reminders.due()).toHaveLength(0)
  })
})
