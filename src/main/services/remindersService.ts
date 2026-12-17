import { and, asc, eq, isNull } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { reminders, reminderAcks } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import { buildRRuleString, parseRRuleString } from '@shared/recurrence/build'
import { expandOccurrences } from '@shared/recurrence/expand'
import type {
  DueReminderDto,
  ReminderAckInput,
  ReminderCreateInput,
  ReminderDto,
  ReminderUpdateInput
} from '@shared/types'
import { invalid, notFound } from './errors'

type ReminderRow = typeof reminders.$inferSelect
type AckRow = typeof reminderAcks.$inferSelect

/** How far back a due query catches up by default — long enough for an
 * overnight sleep window, short enough that a stale nudge does not ambush a
 * family that came back from holiday. */
export const DEFAULT_LOOKBACK_MINUTES = 180

/**
 * Reminders: a timed nudge at a wall-clock time, optionally repeating on an
 * RRULE, with one answer per occurrence. The occurrence instant is the
 * identity — `reminder_acks` is unique on (reminder, occurrence), so "done"
 * and "snoozed" can never produce a second alert for the same instant.
 *
 * `now` is injected so a test can stand anywhere on the clock.
 */
export function createRemindersService(
  db: AppDb,
  deviceTz: () => string,
  now: () => string = () => isoUtc(DateTime.utc())
) {
  function toDto(row: ReminderRow, zone: string): ReminderDto {
    return {
      id: row.id,
      title: row.title,
      personId: row.personId ?? null,
      anchorDate: row.anchorDate,
      atTime: row.atTime,
      recurrence: row.scheduleRrule ? parseRRuleString(row.scheduleRrule, zone) : null,
      active: row.active
    }
  }

  function liveRows(): ReminderRow[] {
    return db
      .select()
      .from(reminders)
      .where(and(isNull(reminders.deletedAt), eq(reminders.active, true)))
      .all()
  }

  /** The UTC instants this reminder fires on inside [startIso, endIso). */
  function occurrencesIn(row: ReminderRow, startIso: string, endIso: string): string[] {
    const zone = deviceTz()
    const first = DateTime.fromISO(`${row.anchorDate}T${row.atTime}`, { zone })
    if (!first.isValid) return []
    if (!row.scheduleRrule) {
      const at = isoUtc(first)
      return at >= startIso && at < endIso ? [at] : []
    }
    const starts = first.setZone(zone)
    return expandOccurrences(
      {
        id: row.id,
        startAt: isoUtc(starts),
        endAt: isoUtc(starts.plus({ minutes: 1 })),
        tz: zone,
        allDay: false,
        rrule: row.scheduleRrule,
        rdates: null,
        exdates: null
      },
      [],
      startIso,
      endIso
    ).map((o) => o.start)
  }

  function acksFor(): Map<string, AckRow> {
    const byKey = new Map<string, AckRow>()
    for (const ack of db.select().from(reminderAcks).all()) {
      byKey.set(`${ack.reminderId}|${ack.occurrenceStart}`, ack)
    }
    return byKey
  }

  /**
   * Occurrences that are due now: everything that came up in the lookback
   * window and has no answer yet, plus snoozes whose new time has arrived.
   * `now` itself is inclusive, so a reminder answered at exactly its instant
   * still counts as due on the tick that saw it.
   */
  function due(lookbackMinutes: number = DEFAULT_LOOKBACK_MINUTES): DueReminderDto[] {
    const nowIso = now()
    const nowDt = DateTime.fromISO(nowIso, { zone: 'utc' })
    const startIso = isoUtc(nowDt.minus({ minutes: lookbackMinutes }))
    const endIso = isoUtc(nowDt.plus({ seconds: 1 }))
    const acks = acksFor()
    const out: DueReminderDto[] = []

    for (const row of liveRows()) {
      for (const at of occurrencesIn(row, startIso, endIso)) {
        if (at > nowIso) continue
        if (acks.has(`${row.id}|${at}`)) continue // answered, snoozed or not
        out.push({
          reminderId: row.id,
          title: row.title,
          personId: row.personId ?? null,
          occurrenceStart: at,
          dueAt: at,
          snoozed: false
        })
      }
    }

    // A snooze re-arms the same occurrence at a later instant, keeping the
    // original occurrence as its identity.
    for (const ack of acks.values()) {
      if (ack.status !== 'snoozed' || !ack.snoozeUntil) continue
      if (ack.snoozeUntil > nowIso || ack.snoozeUntil < startIso) continue
      const row = db.select().from(reminders).where(eq(reminders.id, ack.reminderId)).all()[0]
      if (!row || row.deletedAt !== null || !row.active) continue
      out.push({
        reminderId: row.id,
        title: row.title,
        personId: row.personId ?? null,
        occurrenceStart: ack.occurrenceStart,
        dueAt: ack.snoozeUntil,
        snoozed: true
      })
    }

    return out.sort((a, b) => a.dueAt.localeCompare(b.dueAt))
  }

  /** The next occurrence of every live reminder inside the next `days`, soonest first. */
  function upcoming(days = 7): DueReminderDto[] {
    const nowIso = now()
    const untilIso = isoUtc(DateTime.fromISO(nowIso, { zone: 'utc' }).plus({ days }))
    const acks = acksFor()
    const out: DueReminderDto[] = []
    for (const row of liveRows()) {
      const next = occurrencesIn(row, nowIso, untilIso).find((at) => !acks.has(`${row.id}|${at}`))
      if (!next) continue
      out.push({
        reminderId: row.id,
        title: row.title,
        personId: row.personId ?? null,
        occurrenceStart: next,
        dueAt: next,
        snoozed: false
      })
    }
    return out.sort((a, b) => a.dueAt.localeCompare(b.dueAt))
  }

  function list(): ReminderDto[] {
    const zone = deviceTz()
    return db
      .select()
      .from(reminders)
      .where(isNull(reminders.deletedAt))
      .orderBy(asc(reminders.atTime), asc(reminders.title))
      .all()
      .map((row) => toDto(row, zone))
  }

  function create(input: ReminderCreateInput): ReminderDto {
    const zone = deviceTz()
    const anchor = input.anchorDate ?? DateTime.fromISO(now(), { zone: 'utc' }).setZone(zone).toISODate()!
    const id = uuidv7()
    db.insert(reminders)
      .values({
        id,
        title: input.title,
        personId: input.personId ?? null,
        anchorDate: anchor,
        atTime: input.atTime,
        scheduleRrule: input.recurrence ? buildRRuleString(input.recurrence, zone) : null,
        active: true,
        sortOrder: 0,
        createdAt: now()
      })
      .run()
    const [row] = db.select().from(reminders).where(eq(reminders.id, id)).all()
    return toDto(row, zone)
  }

  function update(input: ReminderUpdateInput): ReminderDto {
    const zone = deviceTz()
    const patch: Partial<typeof reminders.$inferInsert> = {}
    if (input.title !== undefined) patch.title = input.title
    if (input.personId !== undefined) patch.personId = input.personId
    if (input.anchorDate !== undefined) patch.anchorDate = input.anchorDate
    if (input.atTime !== undefined) patch.atTime = input.atTime
    if (input.recurrence !== undefined) {
      patch.scheduleRrule = input.recurrence ? buildRRuleString(input.recurrence, zone) : null
    }
    if (input.active !== undefined) patch.active = input.active
    if (Object.keys(patch).length > 0) {
      const result = db
        .update(reminders)
        .set(patch)
        .where(and(eq(reminders.id, input.id), isNull(reminders.deletedAt)))
        .run()
      if (result.changes === 0) throw notFound('Reminder')
    }
    const [row] = db.select().from(reminders).where(eq(reminders.id, input.id)).all()
    if (!row) throw notFound('Reminder')
    return toDto(row, zone)
  }

  function remove(id: string): void {
    const result = db
      .update(reminders)
      .set({ deletedAt: now() })
      .where(and(eq(reminders.id, id), isNull(reminders.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('Reminder')
  }

  /**
   * Answer one occurrence. `snoozed` keeps the occurrence identity and moves
   * the alert to `snoozeUntil`; done/dismissed retire it for good.
   */
  function ack(input: ReminderAckInput): void {
    const [row] = db.select().from(reminders).where(eq(reminders.id, input.reminderId)).all()
    if (!row) throw notFound('Reminder')
    let snoozeUntil: string | null = null
    if (input.status === 'snoozed') {
      const minutes = input.snoozeMinutes ?? 10
      if (minutes < 1) throw invalid('Snooze needs at least a minute')
      snoozeUntil = isoUtc(DateTime.fromISO(now(), { zone: 'utc' }).plus({ minutes }))
    }
    const [existing] = db
      .select()
      .from(reminderAcks)
      .where(
        and(
          eq(reminderAcks.reminderId, input.reminderId),
          eq(reminderAcks.occurrenceStart, input.occurrenceStart)
        )
      )
      .all()
    if (existing) {
      db.update(reminderAcks)
        .set({ status: input.status, snoozeUntil })
        .where(eq(reminderAcks.id, existing.id))
        .run()
      return
    }
    db.insert(reminderAcks)
      .values({
        id: uuidv7(),
        reminderId: input.reminderId,
        occurrenceStart: input.occurrenceStart,
        status: input.status,
        snoozeUntil,
        createdAt: now()
      })
      .run()
  }

  return { list, create, update, remove, due, upcoming, ack }
}

export type RemindersService = ReturnType<typeof createRemindersService>
