import { and, asc, eq, isNull } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { calendars, events } from '../db/schema'
import type { CalDavSync } from './caldavSync'
import { ConflictError } from './caldavClient'

type EventRow = typeof events.$inferSelect

/**
 * Push engine. The `dirty` flag on event rows IS the outbox: every local
 * mutation sets it; this worker drains dirty rows for CalDAV-backed calendars.
 * The operation is derived from row state (tombstone / missing provider id / etc.).
 */
export function createOutboxWorker(deps: {
  db: AppDb
  caldav?: CalDavSync
  onConflict: (title: string) => void
}) {
  const { db, caldav } = deps
  // transient retry state, in memory only
  const retries = new Map<string, { attempts: number; nextAtMs: number }>()

  /** Clear dirty only if the row wasn't touched again while we were pushing. */
  function finishRow(row: EventRow, patch: Partial<typeof events.$inferInsert>): void {
    db.update(events)
      .set({ ...patch, dirty: false })
      .where(and(eq(events.id, row.id), eq(events.updatedAt, row.updatedAt)))
      .run()
    retries.delete(row.id)
  }

  /** Returns true if any row was pushed (i.e. remote state changed). */
  async function drain(): Promise<boolean> {
    let pushedAny = false
    const nowMs = DateTime.utc().toMillis()
    // CalDAV calendars share the same dirty-flag outbox
    if (caldav) {
      const davCals = db
        .select()
        .from(calendars)
        .where(and(eq(calendars.provider, 'caldav'), isNull(calendars.deletedAt), eq(calendars.readOnly, false)))
        .all()
      for (const cal of davCals) {
        const dirtyRows = db
          .select()
          .from(events)
          .where(and(eq(events.calendarId, cal.id), eq(events.dirty, true)))
          .orderBy(asc(events.updatedAt))
          .all()
        dirtyRows.sort((a, b) => Number(a.recurringEventId !== null) - Number(b.recurringEventId !== null))
        for (const row of dirtyRows) {
          const retry = retries.get(row.id)
          if (retry && retry.nextAtMs > nowMs) continue
          try {
            await caldav.pushRow(cal, row)
            finishRow(row, {})
            pushedAny = true
          } catch (err) {
            if (err instanceof ConflictError) {
              // 412: changed on the server while we held a local edit. Local wins
              // (last-writer-wins): the row stays dirty
              // with a null etag, so the next drain PUTs unconditionally and
              // overwrites the remote change; the toast surfaces the clash.
              db.update(events).set({ etag: null }).where(eq(events.id, row.id)).run()
              deps.onConflict(row.title)
              pushedAny = true
            } else {
              const attempts = (retry?.attempts ?? 0) + 1
              const backoffMs = Math.min(2 ** attempts * 30_000, 30 * 60_000)
              retries.set(row.id, { attempts, nextAtMs: nowMs + backoffMs })
              db.update(calendars)
                .set({ syncError: err instanceof Error ? err.message : 'push failed' })
                .where(eq(calendars.id, cal.id))
                .run()
              break
            }
          }
        }
      }
    }

    return pushedAny
  }

  return { drain }
}

export type OutboxWorker = ReturnType<typeof createOutboxWorker>
