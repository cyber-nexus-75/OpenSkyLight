import { beforeEach, describe, expect, it } from 'vitest'
import { DateTime } from 'luxon'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createCalendarService } from '../../src/main/services/calendarService'
import { createEventService, type EventService } from '../../src/main/services/eventService'
import { createSettingsService } from '../../src/main/services/settingsService'
import { createCountdownService, type CountdownService } from '../../src/main/services/countdownService'
import { countdownEmoji, countdownLabel, countdownVisible, daysUntil } from '../../src/shared/countdown'

const CHI = 'America/Chicago'

describe('countdown text', () => {
  it('reads out loud at every distance', () => {
    expect(countdownLabel(0)).toBe('Today')
    expect(countdownLabel(1)).toBe('Tomorrow')
    expect(countdownLabel(9)).toBe('in 9 days')
    expect(countdownLabel(21)).toBe('in 3 weeks')
    expect(countdownLabel(120)).toBe('in 4 months')
    expect(countdownLabel(730)).toBe('in 2 years')
    expect(countdownLabel(-1)).toBeNull()
  })

  it('guesses a fitting emoji, and never fails to pick one', () => {
    expect(countdownEmoji('Emma’s birthday')).toBe('🎂')
    expect(countdownEmoji('Christmas at Grandma’s')).toBe('🎄')
    expect(countdownEmoji('Beach vacation')).toBe('🏖️')
    expect(countdownEmoji('Swim meet')).toBe('🏆')
    expect(countdownEmoji('Haircut')).toBe('🎉')
  })

  it('respects the lead time, and always shows today', () => {
    expect(countdownVisible(9, 90)).toBe(true)
    expect(countdownVisible(120, 90)).toBe(false)
    expect(countdownVisible(400, null)).toBe(true)
    expect(countdownVisible(0, 30)).toBe(true)
    expect(countdownVisible(-1, null)).toBe(false)
  })

  it('counts calendar days in the device zone, not raw hours', () => {
    // 04:30Z is still the previous evening in Chicago — today, not tomorrow
    expect(daysUntil('2026-06-11T04:30:00Z', '2026-06-10', CHI)).toBe(0)
    // 06:30Z is 01:30 in Chicago, so this one really is tomorrow
    expect(daysUntil('2026-06-11T06:30:00Z', '2026-06-10', CHI)).toBe(1)
    expect(daysUntil('2026-06-10T04:30:00Z', '2026-06-10', CHI)).toBe(-1)
  })
})

describe('countdown service', () => {
  let handle: DbHandle
  let events: EventService
  let countdowns: CountdownService
  let calendarId: string
  let clock: string

  const create = (title: string, startIso: string, countdown = true): string =>
    events.create({
      calendarId,
      title,
      start: startIso,
      end: DateTime.fromISO(startIso, { zone: 'utc' }).plus({ hours: 1 }).toISO()!.replace('.000', ''),
      tz: CHI,
      allDay: false,
      personIds: [],
      countdown,
      recurrence: null
    }).id

  beforeEach(() => {
    handle = openDatabase(':memory:')
    events = createEventService(handle.db)
    calendarId = createCalendarService(handle.db).list()[0].id
    clock = '2026-06-10T18:00:00Z' // 13:00 in Chicago
    countdowns = createCountdownService({
      db: handle.db,
      events,
      settings: createSettingsService(handle.db),
      deviceTz: () => CHI,
      now: () => clock
    })
  })

  it('lists only events marked as countdowns, nearest first', () => {
    create('Dentist', '2026-06-12T17:00:00Z')
    create('Ordinary dinner', '2026-06-11T23:00:00Z', false)
    const list = countdowns.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ title: 'Dentist', label: 'in 2 days', emoji: '🩺' })
  })

  it('honours the lead-time setting', () => {
    create('Faraway trip', '2026-09-30T17:00:00Z') // ~112 days out
    const settings = createSettingsService(handle.db)
    expect(countdowns.list()).toHaveLength(0) // 90-day default
    settings.set({ countdowns: { leadDays: null } })
    expect(countdowns.list()).toHaveLength(1)
  })

  it('counts a repeating event down to its next occurrence, once', () => {
    events.create({
      calendarId,
      title: 'Piano recital',
      start: '2026-06-14T23:00:00Z',
      end: '2026-06-15T00:00:00Z',
      tz: CHI,
      allDay: false,
      personIds: [],
      countdown: true,
      recurrence: { freq: 'weekly' }
    })
    const list = countdowns.list()
    expect(list).toHaveLength(1)
    expect(list[0].start).toBe('2026-06-14T23:00:00Z')
  })

  it('uses a stored emoji over the guess', () => {
    events.create({
      calendarId,
      title: 'Grandma visits',
      start: '2026-06-14T17:00:00Z',
      end: '2026-06-14T18:00:00Z',
      tz: CHI,
      allDay: false,
      personIds: [],
      countdown: true,
      countdownEmoji: '🧶',
      recurrence: null
    })
    expect(countdowns.list()[0].emoji).toBe('🧶')
  })

  it('says Today through the event, and drops it once it is over', () => {
    create('Picnic', '2026-06-10T18:00:00Z') // 13:00–14:00 Chicago
    clock = '2026-06-10T17:00:00Z'
    expect(countdowns.list()[0].label).toBe('Today')
    // still Today while it is happening
    clock = '2026-06-10T18:30:00Z'
    expect(countdowns.list()).toHaveLength(1)
    // and gone the moment it ends
    clock = '2026-06-10T19:30:00Z'
    expect(countdowns.list()).toHaveLength(0)
  })
})
