import { and, eq, isNull } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { events } from '../db/schema'
import { isoUtc } from '@shared/dates'
import { countdownEmoji, countdownLabel, countdownVisible, daysUntil } from '@shared/countdown'
import type { CountdownDto } from '@shared/types'
import type { EventService } from './eventService'
import type { SettingsService } from './settingsService'

/** How far ahead countdowns are looked for; far enough for "next summer". */
export const COUNTDOWN_HORIZON_DAYS = 400

/**
 * Countdowns: which events are worth counting down to, and how far away each
 * one is right now.
 *
 * Occurrences come from the event service, so a countdown follows the same
 * visibility rules as the calendar — a hidden calendar counts down to nothing —
 * and a repeating event counts down to its *next* occurrence rather than to
 * whatever the series started with.
 *
 * One row per event, not per occurrence: the wall wants "9 days until Grandma
 * visits", not four copies of it.
 */
export function createCountdownService(deps: {
  db: AppDb
  events: EventService
  settings: SettingsService
  deviceTz: () => string
  now?: () => string
}) {
  const { db, events: eventService, settings, deviceTz } = deps
  const now = deps.now ?? (() => isoUtc(DateTime.utc()))

  function list(): CountdownDto[] {
    const { leadDays } = settings.getAll().countdowns
    const rows = db
      .select()
      .from(events)
      .where(and(isNull(events.deletedAt), eq(events.countdown, true), isNull(events.recurringEventId)))
      .all()
    if (rows.length === 0) return []

    const byMaster = new Map(rows.map((row) => [row.id, row]))
    const nowIso = now()
    const zone = deviceTz()
    const todayIso = DateTime.fromISO(nowIso, { zone: 'utc' }).setZone(zone).toISODate()!
    const horizon = isoUtc(DateTime.fromISO(nowIso, { zone: 'utc' }).plus({ days: COUNTDOWN_HORIZON_DAYS }))

    const earliest = new Map<string, CountdownDto>()
    for (const occ of eventService.getOccurrences({ start: nowIso, end: horizon })) {
      const row = byMaster.get(occ.masterId)
      if (!row || earliest.has(occ.masterId)) continue
      // "Today" is the whole day, so a countdown outlives its own start and
      // only goes away once the thing it was counting down to is over
      if (occ.end <= nowIso) continue
      const days = daysUntil(occ.start, todayIso, zone)
      if (!countdownVisible(days, leadDays)) continue
      const label = countdownLabel(days)
      if (!label) continue
      earliest.set(occ.masterId, {
        eventId: occ.eventId,
        masterId: occ.masterId,
        title: occ.title,
        start: occ.start,
        days,
        label,
        emoji: row.countdownEmoji ?? countdownEmoji(occ.title)
      })
    }

    return [...earliest.values()].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
  }

  return { list }
}

export type CountdownService = ReturnType<typeof createCountdownService>
