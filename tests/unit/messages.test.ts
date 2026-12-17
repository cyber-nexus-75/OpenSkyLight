import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createMessagesService, type MessagesService } from '../../src/main/services/messagesService'

/**
 * A message takes over the display until someone taps OK. The two rules worth
 * pinning: a scheduled one keeps quiet until its time, and a dismissed one never
 * comes back — a broadcast that reappears every twenty seconds is a bug.
 */
describe('messages', () => {
  let handle: DbHandle
  let messages: MessagesService
  let clock: string

  beforeEach(() => {
    handle = openDatabase(':memory:')
    handle.sqlite
      .prepare(
        "INSERT INTO people (id, name, color, role, sort_order, created_at) VALUES ('p1','Mum','#d95b3a','parent',0,'2026-01-01T00:00:00Z')"
      )
      .run()
    clock = '2026-06-10T18:00:00Z'
    messages = createMessagesService(handle.db, () => clock)
  })

  it('shows an unscheduled message immediately', () => {
    messages.create({ body: 'Leftovers in the fridge', personId: 'p1' })
    expect(messages.due()).toHaveLength(1)
    expect(messages.due()[0]).toMatchObject({ body: 'Leftovers in the fridge', personId: 'p1' })
  })

  it('keeps a scheduled message quiet until its time, then shows it', () => {
    messages.create({ body: 'Happy birthday!', scheduledFor: '2026-06-11T12:00:00Z' })
    expect(messages.due()).toHaveLength(0)
    clock = '2026-06-11T12:00:01Z'
    expect(messages.due()).toHaveLength(1)
  })

  it('never comes back once answered, but stays in the inbox as history', () => {
    const created = messages.create({ body: 'Dinner at six' })
    messages.dismiss(created.id)
    expect(messages.due()).toHaveLength(0)
    expect(messages.list()[0]).toMatchObject({ id: created.id, body: 'Dinner at six' })
    expect(messages.list()[0].dismissedAt).not.toBeNull()
  })

  it('deletes out of the inbox without touching the others', () => {
    const keep = messages.create({ body: 'Keep me' })
    const drop = messages.create({ body: 'Drop me' })
    messages.remove(drop.id)
    expect(messages.list().map((m) => m.id)).toEqual([keep.id])
  })

  it('refuses an empty message, and trims what is left', () => {
    expect(() => messages.create({ body: '   ' })).toThrow(/write something/i)
    expect(messages.create({ body: '  Hi all  ' }).body).toBe('Hi all')
  })

  it('lists newest first, so the inbox reads like a conversation', () => {
    messages.create({ body: 'first' })
    clock = '2026-06-10T18:05:00Z'
    messages.create({ body: 'second' })
    expect(messages.list().map((m) => m.body)).toEqual(['second', 'first'])
  })

  it('queues several waiting messages oldest first, so they are read in order', () => {
    messages.create({ body: 'first' })
    clock = '2026-06-10T18:05:00Z'
    messages.create({ body: 'second' })
    expect(messages.due().map((m) => m.body)).toEqual(['first', 'second'])
  })
})
