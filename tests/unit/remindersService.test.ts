import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import {
  createRemindersService,
  DEFAULT_LOOKBACK_MINUTES,
  type RemindersService
} from '../../src/main/services/remindersService'

const CHI = 'America/Chicago'

/** 2026-03-08 is the US spring-forward; anything after it is CDT (UTC-5). */
describe('reminders service', () => {
  let handle: DbHandle
  let reminders: RemindersService
  let clock: string

  const service = (): RemindersService => createRemindersService(handle.db, () => CHI, () => clock)

  beforeEach(() => {
    handle = openDatabase(':memory:')
    handle.sqlite
      .prepare(
        "INSERT INTO people (id, name, color, role, sort_order, created_at) VALUES ('kid1','Emma','#46A758','child',0,'2026-01-01T00:00:00Z')"
      )
      .run()
    clock = '2026-03-10T00:00:00Z'
    reminders = service()
  })

  describe('when a reminder is due', () => {
    it('is silent before its wall-clock time', () => {
      reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      clock = '2026-03-10T20:29:00Z' // 15:29 CDT
      expect(reminders.due()).toHaveLength(0)
    })

    it('fires at the instant, and names the occurrence it is firing for', () => {
      const created = reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      clock = '2026-03-10T20:30:00Z' // 15:30 CDT
      const due = reminders.due()
      expect(due).toHaveLength(1)
      expect(due[0]).toMatchObject({
        reminderId: created.id,
        title: 'Pack lunch',
        occurrenceStart: '2026-03-10T20:30:00Z',
        dueAt: '2026-03-10T20:30:00Z',
        snoozed: false
      })
    })

    it('catches up inside the lookback window and stops outside it', () => {
      reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      clock = '2026-03-10T23:00:00Z' // 2.5 h late
      expect(reminders.due()).toHaveLength(1) // 180 min lookback
      expect(reminders.due(60)).toHaveLength(0)
      expect(DEFAULT_LOOKBACK_MINUTES).toBe(180)
    })

    it('does not fire before the anchor date', () => {
      reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      clock = '2026-03-09T20:30:00Z'
      expect(reminders.due()).toHaveLength(0)
    })

    it('ignores a deleted reminder', () => {
      const created = reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      reminders.remove(created.id)
      clock = '2026-03-10T20:30:00Z'
      expect(reminders.due()).toHaveLength(0)
      expect(reminders.list()).toHaveLength(0)
    })

    it('ignores an inactive reminder but still lists it', () => {
      const created = reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      reminders.update({ id: created.id, active: false })
      clock = '2026-03-10T20:30:00Z'
      expect(reminders.due()).toHaveLength(0)
      expect(reminders.list()).toHaveLength(1)
    })
  })

  describe('repeating reminders', () => {
    it('fires every day at the same wall-clock time', () => {
      const created = reminders.create({
        title: 'Vitamins',
        atTime: '15:30',
        anchorDate: '2026-03-10',
        recurrence: { freq: 'daily' }
      })
      clock = '2026-03-11T20:30:00Z'
      expect(reminders.due()[0]?.occurrenceStart).toBe('2026-03-11T20:30:00Z')
      // unanswered, so it is still due on the next tick — the ack is what retires it
      clock = '2026-03-11T20:31:00Z'
      expect(reminders.due()[0]?.occurrenceStart).toBe('2026-03-11T20:30:00Z')
      const [due] = reminders.due()
      reminders.ack({ reminderId: created.id, occurrenceStart: due.occurrenceStart, status: 'done' })
      expect(reminders.due()).toHaveLength(0)
    })

    it('keeps the wall-clock time across a DST change', () => {
      // anchored before the 2026-03-08 spring forward: 15:30 CST = 21:30 UTC
      reminders.create({
        title: 'Vitamins',
        atTime: '15:30',
        anchorDate: '2026-03-06',
        recurrence: { freq: 'daily' }
      })
      clock = '2026-03-06T21:30:00Z'
      expect(reminders.due(0)).toHaveLength(1) // CST day
      clock = '2026-03-10T21:30:00Z'
      expect(reminders.due(0)).toHaveLength(0) // 16:30 local now, not 15:30
      clock = '2026-03-10T20:30:00Z'
      expect(reminders.due(0)).toHaveLength(1) // CDT day
    })

    it('honours weekly weekdays', () => {
      // 2026-03-09 is a Monday (rrule weekday 0)
      reminders.create({
        title: 'Library books',
        atTime: '15:30',
        anchorDate: '2026-03-02',
        recurrence: { freq: 'weekly', byWeekdays: [0] }
      })
      clock = '2026-03-09T20:30:00Z'
      expect(reminders.due()).toHaveLength(1)
      clock = '2026-03-10T20:30:00Z'
      expect(reminders.due()).toHaveLength(0)
    })
  })

  describe('answering an occurrence', () => {
    it('stops a done occurrence from firing again', () => {
      const created = reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      clock = '2026-03-10T20:30:00Z'
      const [due] = reminders.due()
      reminders.ack({ reminderId: created.id, occurrenceStart: due.occurrenceStart, status: 'done' })
      expect(reminders.due()).toHaveLength(0)
      clock = '2026-03-10T21:00:00Z'
      expect(reminders.due()).toHaveLength(0)
    })

    it('treats a dismissal like an answer', () => {
      const created = reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      clock = '2026-03-10T20:30:00Z'
      const [due] = reminders.due()
      reminders.ack({ reminderId: created.id, occurrenceStart: due.occurrenceStart, status: 'dismissed' })
      expect(reminders.due()).toHaveLength(0)
    })

    it('is idempotent — acking the same occurrence twice leaves one row', () => {
      const created = reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      clock = '2026-03-10T20:30:00Z'
      const [due] = reminders.due()
      reminders.ack({ reminderId: created.id, occurrenceStart: due.occurrenceStart, status: 'snoozed', snoozeMinutes: 10 })
      reminders.ack({ reminderId: created.id, occurrenceStart: due.occurrenceStart, status: 'snoozed', snoozeMinutes: 20 })
      clock = '2026-03-10T20:50:00Z'
      expect(reminders.due()).toHaveLength(1) // the 10-minute snooze was replaced by the 20-minute one
    })

    it('re-fires a snooze once, at the snooze time, then retires with done', () => {
      const created = reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      clock = '2026-03-10T20:30:00Z'
      const [due] = reminders.due()
      reminders.ack({
        reminderId: created.id,
        occurrenceStart: due.occurrenceStart,
        status: 'snoozed',
        snoozeMinutes: 10
      })

      clock = '2026-03-10T20:35:00Z'
      expect(reminders.due()).toHaveLength(0)

      clock = '2026-03-10T20:40:00Z'
      const again = reminders.due()
      expect(again).toHaveLength(1)
      expect(again[0]).toMatchObject({ snoozed: true, occurrenceStart: due.occurrenceStart })

      reminders.ack({ reminderId: created.id, occurrenceStart: due.occurrenceStart, status: 'done' })
      expect(reminders.due()).toHaveLength(0)
      clock = '2026-03-10T20:45:00Z'
      expect(reminders.due()).toHaveLength(0)
    })

    it('rejects an unknown reminder', () => {
      expect(() =>
        reminders.ack({ reminderId: 'nope', occurrenceStart: '2026-03-10T20:30:00Z', status: 'done' })
      ).toThrow(/Reminder not found/)
    })
  })

  describe('the week ahead', () => {
    it('names the next occurrence of each live reminder, soonest first', () => {
      clock = '2026-03-10T12:00:00Z'
      reminders = service()
      reminders.create({ title: 'Dinner prep', atTime: '17:00', anchorDate: '2026-03-10' })
      reminders.create({ title: 'Pack lunch', atTime: '07:00', anchorDate: '2026-03-11' })
      const next = reminders.upcoming(7)
      expect(next.map((r) => r.title)).toEqual(['Dinner prep', 'Pack lunch'])
      expect(next[0].dueAt).toBe('2026-03-10T22:00:00Z') // 17:00 CDT
    })

    it('skips an occurrence that is already answered', () => {
      clock = '2026-03-10T12:00:00Z'
      reminders = service()
      const created = reminders.create({
        title: 'Vitamins',
        atTime: '15:30',
        anchorDate: '2026-03-10',
        recurrence: { freq: 'daily' }
      })
      clock = '2026-03-10T20:30:00Z'
      const [due] = reminders.due()
      reminders.ack({ reminderId: created.id, occurrenceStart: due.occurrenceStart, status: 'done' })
      expect(reminders.upcoming(2)[0]?.dueAt).toBe('2026-03-11T20:30:00Z')
    })
  })

  describe('editing', () => {
    it('lists by time of day and keeps the person', () => {
      const late = reminders.create({ title: 'Late', atTime: '18:00', personId: 'kid1', anchorDate: '2026-03-10' })
      reminders.create({ title: 'Early', atTime: '07:00', anchorDate: '2026-03-10' })
      expect(reminders.list().map((r) => r.title)).toEqual(['Early', 'Late'])
      expect(reminders.list().find((r) => r.id === late.id)?.personId).toBe('kid1')
    })

    it('round-trips a recurrence through the stored rrule', () => {
      const created = reminders.create({
        title: 'Trash out',
        atTime: '19:00',
        anchorDate: '2026-03-10',
        recurrence: { freq: 'weekly', byWeekdays: [0, 3] }
      })
      expect(created.recurrence).toEqual({ freq: 'weekly', byWeekdays: [0, 3] })
      const updated = reminders.update({ id: created.id, recurrence: null })
      expect(updated.recurrence).toBeNull()
    })

    it('reports a missing reminder rather than silently no-oping', () => {
      expect(() => reminders.update({ id: 'nope', title: 'x' })).toThrow(/Reminder not found/)
      expect(() => reminders.remove('nope')).toThrow(/Reminder not found/)
    })

    it('moves a reminder when its time changes', () => {
      const created = reminders.create({ title: 'Pack lunch', atTime: '15:30', anchorDate: '2026-03-10' })
      clock = '2026-03-10T20:30:00Z'
      expect(reminders.due()).toHaveLength(1)
      reminders.update({ id: created.id, atTime: '16:30' })
      expect(reminders.due()).toHaveLength(0)
      clock = '2026-03-10T21:30:00Z'
      expect(reminders.due()).toHaveLength(1)
    })
  })
})
