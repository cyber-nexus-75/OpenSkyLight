import { eq } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { eventReminderAcks } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import type { DueEventReminderDto, EventReminderAckInput } from '@shared/types'
import type { EventService } from './eventService'
import type { SettingsService } from './settingsService'

/** The furthest lead the settings and the event editor both allow. */
export const MAX_LEAD_MINUTES = 120

type AckRow = typeof eventReminderAcks.$inferSelect

/**
 * Event reminders: the "swimming starts in thirty minutes" nudge.
 *
 * This is deliberately a different thing from a Reminder (a nudge standing on
 * its own at a wall-clock time). Here the *event* is the subject: the lead time
 * comes from the family setting unless the event overrides it, and the answer
 * is stored per occurrence, so a weekly practice reminds you every week but a
 * dismissed one never comes back.
 *
 * The occurrence identity is reused from the event service rather than
 * recomputed, so a reminder can never fire for an occurrence the calendar does
 * not show (cancelled exception, hidden calendar, series ended).
 *
 * `now` is injected so a test can stand anywhere on the clock.
 */
export function createEventRemindersService(deps: {
  db: AppDb
  events: EventService
  settings: SettingsService
  now?: () => string
}) {
  const { db, events, settings } = deps
  const now = deps.now ?? (() => isoUtc(DateTime.utc()))

  function acksByKey(): Map<string, AckRow> {
    const byKey = new Map<string, AckRow>()
    for (const ack of db.select().from(eventReminderAcks).all()) {
      byKey.set(`${ack.eventId}|${ack.occurrenceStart}`, ack)
    }
    return byKey
  }

  /**
   * Occurrences whose reminder has come round and stands unanswered.
   *
   * The window is forward-looking only: once an event has started the nudge is
   * noise, so it drops out on its own rather than lingering. An event that
   * started while the screen slept therefore never ambushes the family — but a
   * nudge that fired during the sleep window and was never answered is still
   * here, because its event has not begun.
   */
  function due(): DueEventReminderDto[] {
    const config = settings.getAll().eventReminders
    if (!config.enabled) return []
    const nowIso = now()
    const windowEnd = isoUtc(DateTime.fromISO(nowIso, { zone: 'utc' }).plus({ minutes: MAX_LEAD_MINUTES }))
    const occurrences = events.getOccurrences({ start: nowIso, end: windowEnd })
    const acks = acksByKey()

    const out: DueEventReminderDto[] = []
    for (const occ of occurrences) {
      // all-day events have no meaningful "thirty minutes before"
      if (occ.allDay) continue
      // and a nudge for something that already began is noise, not a reminder.
      // Strictly before: a lead of zero fires as the event starts, which is
      // the one moment the two instants are equal.
      if (occ.start < nowIso) continue
      const override = occ.reminderMinutes
      if (override === -1) continue
      const minutesBefore = override ?? config.minutesBefore
      const ack = acks.get(`${occ.eventId}|${occ.occurrenceStart}`)
      const fireAt = isoUtc(DateTime.fromISO(occ.start, { zone: 'utc' }).minus({ minutes: minutesBefore }))

      let dueAt: string | null = null
      if (ack?.status === 'dismissed') continue
      if (ack?.status === 'snoozed') {
        if (ack.snoozeUntil && ack.snoozeUntil <= nowIso) dueAt = ack.snoozeUntil
        else continue
      } else if (fireAt <= nowIso) {
        dueAt = fireAt
      }
      if (!dueAt) continue

      out.push({
        key: `${occ.eventId}|${occ.occurrenceStart}`,
        eventId: occ.eventId,
        occurrenceStart: occ.occurrenceStart,
        title: occ.title,
        location: occ.location,
        start: occ.start,
        minutesBefore,
        dueAt,
        snoozed: ack?.status === 'snoozed'
      })
    }
    return out.sort((a, b) => (a.dueAt === b.dueAt ? a.title.localeCompare(b.title) : a.dueAt < b.dueAt ? -1 : 1))
  }

  /** Answer one occurrence. Idempotent: answering twice just moves the answer. */
  function ack(input: EventReminderAckInput): void {
    const snoozeUntil =
      input.status === 'snoozed'
        ? isoUtc(DateTime.fromISO(now(), { zone: 'utc' }).plus({ minutes: input.snoozeMinutes ?? 5 }))
        : null
    const existing = db
      .select()
      .from(eventReminderAcks)
      .where(eq(eventReminderAcks.eventId, input.eventId))
      .all()
      .find((row) => row.occurrenceStart === input.occurrenceStart)
    if (existing) {
      db.update(eventReminderAcks)
        .set({ status: input.status, snoozeUntil })
        .where(eq(eventReminderAcks.id, existing.id))
        .run()
      return
    }
    db.insert(eventReminderAcks)
      .values({
        id: uuidv7(),
        eventId: input.eventId,
        occurrenceStart: input.occurrenceStart,
        status: input.status,
        snoozeUntil,
        createdAt: now()
      })
      .run()
  }

  return { due, ack }
}

export type EventRemindersService = ReturnType<typeof createEventRemindersService>
