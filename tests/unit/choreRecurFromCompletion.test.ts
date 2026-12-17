import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createChoresService, type ChoresService } from '../../src/main/services/choresService'

const CHI = 'America/Chicago'

/**
 * "Water the plants, three days after you last did." The point of repeating from
 * the completion date is that a missed week does not become a week of chores owed
 * — the next one is measured from the day it was actually done.
 */
describe('chore recurrence from completion', () => {
  let handle: DbHandle
  let chores: ChoresService
  let choreId: string

  beforeEach(() => {
    handle = openDatabase(':memory:')
    handle.sqlite
      .prepare(
        "INSERT INTO people (id, name, color, role, sort_order, created_at) VALUES ('p1','Emma','#46A758','child',0,'2026-06-01T00:00:00Z')"
      )
      .run()
    chores = createChoresService(handle.db, () => CHI)
    choreId = chores.create({
      title: 'Water the plants',
      personId: 'p1',
      starsValue: 1,
      anchorDate: '2026-06-10',
      recurFrom: 'completed',
      recurDelayDays: 3
    }).id
  })

  it('is due on its anchor before anyone has done it', () => {
    expect(chores.getDay('2026-06-09')).toHaveLength(0)
    expect(chores.getDay('2026-06-10').map((c) => c.title)).toEqual(['Water the plants'])
  })

  it('comes back the configured number of days after it was finished', () => {
    chores.complete(choreId, '2026-06-10')
    expect(chores.getDay('2026-06-11')).toHaveLength(0)
    expect(chores.getDay('2026-06-12')).toHaveLength(0)
    expect(chores.getDay('2026-06-13')).toHaveLength(1)
  })

  it('does not pile up missed days when nobody does it', () => {
    chores.complete(choreId, '2026-06-10')
    // 13th came and went undone; only the 13th is owed, not the 14th and 15th
    expect(chores.getDay('2026-06-15')).toHaveLength(0)
    chores.complete(choreId, '2026-06-13')
    expect(chores.getDay('2026-06-16').map((c) => c.choreId)).toEqual([choreId])
  })

  it('never becomes due twice on the same day', () => {
    chores.complete(choreId, '2026-06-10')
    const list = chores.getDay('2026-06-10')
    // the day it was completed is not due again
    expect(list).toHaveLength(0)
  })
})
