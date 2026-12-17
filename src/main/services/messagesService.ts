import { and, desc, eq, isNull, lte, or } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { messages } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import type { MessageCreateInput, MessageDto } from '@shared/types'
import { invalid } from './errors'

type MessageRow = typeof messages.$inferSelect

/**
 * Messages: something one person says to the whole house, which takes over the
 * display until someone taps OK.
 *
 * This is not a reminder. A reminder is a private nudge with an answer that
 * belongs to one person; a message is a broadcast — "leftovers in the fridge,
 * I'm home at seven" — and it is answered by whoever is standing there. It is
 * also not the wall note: the note is a standing object, a message arrives.
 *
 * `now` is injected so a test can stand anywhere on the clock.
 */
export function createMessagesService(
  db: AppDb,
  now: () => string = () => isoUtc(DateTime.utc())
) {
  function toDto(row: MessageRow): MessageDto {
    return {
      id: row.id,
      body: row.body,
      personId: row.personId ?? null,
      scheduledFor: row.scheduledFor ?? null,
      createdAt: row.createdAt,
      dismissedAt: row.dismissedAt ?? null
    }
  }

  /** The inbox: everything not deleted, newest first. */
  function list(limit = 50): MessageDto[] {
    return db
      .select()
      .from(messages)
      .where(isNull(messages.deletedAt))
      .orderBy(desc(messages.createdAt))
      .all()
      .slice(0, limit)
      .map(toDto)
  }

  /**
   * What should be on screen now: unscheduled or due, and not yet dismissed.
   * A message that comes due while the house is asleep is still waiting in the
   * morning — that is the point of leaving one.
   */
  function due(): MessageDto[] {
    const nowIso = now()
    return db
      .select()
      .from(messages)
      .where(
        and(
          isNull(messages.deletedAt),
          isNull(messages.dismissedAt),
          or(isNull(messages.scheduledFor), lte(messages.scheduledFor, nowIso))
        )
      )
      .all()
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
      .map(toDto)
  }

  function create(input: MessageCreateInput): MessageDto {
    const body = input.body.trim()
    if (body.length === 0) throw invalid('Write something first')
    if (input.scheduledFor && Number.isNaN(Date.parse(input.scheduledFor))) throw invalid('Invalid send time')
    const row: MessageRow = {
      id: uuidv7(),
      body,
      personId: input.personId ?? null,
      scheduledFor: input.scheduledFor ?? null,
      createdAt: now(),
      dismissedAt: null,
      deletedAt: null
    }
    db.insert(messages).values(row).run()
    return toDto(row)
  }

  /** Answered: it stops showing, stays in the inbox as history. */
  function dismiss(id: string): void {
    db.update(messages).set({ dismissedAt: now() }).where(eq(messages.id, id)).run()
  }

  function remove(id: string): void {
    db.update(messages).set({ deletedAt: now() }).where(eq(messages.id, id)).run()
  }

  return { list, due, create, dismiss, remove }
}

export type MessagesService = ReturnType<typeof createMessagesService>
