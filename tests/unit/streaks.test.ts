import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createChoresService, type ChoresService } from '../../src/main/services/choresService'

const CHI = 'America/Chicago'

/**
 * Streaks: consecutive days a person finished a whole routine.
 *
 * The rule that needs guarding is the neutral day. A habit that is only owed on
 * Tuesdays must not lose its streak six days a week, and today being unfinished
 * must not count as a break until the day is actually over.
 */
describe('habit streaks', () => {
  let handle: DbHandle
  let chores: ChoresService
  let emma: string
  let noah: string

  const insertPerson = (id: string, name: string): void => {
    handle.sqlite
      .prepare(
        "INSERT INTO people (id, name, color, role, sort_order, created_at) VALUES (?,?,'#46A758','child',0,'2026-01-01T00:00:00Z')"
      )
      .run(id, name)
  }

  const dailyRoutine = (title: string, personId: string) =>
    chores.create({
      title,
      personId,
      starsValue: 1,
      routine: 'morning',
      anchorDate: '2026-06-01',
      recurrence: { freq: 'daily' }
    })

  beforeEach(() => {
    handle = openDatabase(':memory:')
    chores = createChoresService(handle.db, () => CHI)
    emma = 'kid1'
    noah = 'kid2'
    insertPerson(emma, 'Emma')
    insertPerson(noah, 'Noah')
  })

  it('counts the days she finished, walking back from today', () => {
    dailyRoutine('Brush teeth', emma)
    for (const date of ['2026-06-10', '2026-06-11', '2026-06-12']) {
      chores.complete(chores.getDay(date)[0].choreId, date)
    }
    const [streak] = chores.streaks('2026-06-12')
    expect(streak).toMatchObject({ personId: emma, routine: 'morning', days: 3, todayDone: true })
  })

  it('does not break the streak just because today is not finished yet', () => {
    dailyRoutine('Brush teeth', emma)
    for (const date of ['2026-06-10', '2026-06-11']) {
      chores.complete(chores.getDay(date)[0].choreId, date)
    }
    const [streak] = chores.streaks('2026-06-12')
    expect(streak.days).toBe(2)
    expect(streak.todayDone).toBe(false)
  })

  it('breaks on a day that was owed and skipped', () => {
    dailyRoutine('Brush teeth', emma)
    for (const date of ['2026-06-08', '2026-06-09', '2026-06-11']) {
      chores.complete(chores.getDay(date)[0].choreId, date)
    }
    // 06-10 was owed and missed; only 06-11 counts now
    expect(chores.streaks('2026-06-11')[0].days).toBe(1)
  })

  it('steps over days with nothing due', () => {
    // Mondays only: 2026-06-01 and 06-08 are Mondays
    chores.create({
      title: 'Take out recycling',
      personId: emma,
      starsValue: 1,
      routine: 'evening',
      anchorDate: '2026-06-01',
      recurrence: { freq: 'weekly', byWeekdays: [0] }
    })
    for (const date of ['2026-06-01', '2026-06-08']) {
      chores.complete(chores.getDay(date)[0].choreId, date)
    }
    // six empty days in between must not read as six misses
    expect(chores.streaks('2026-06-08')[0].days).toBe(2)
  })

  it('needs the whole routine, not part of it', () => {
    dailyRoutine('Brush teeth', emma)
    dailyRoutine('Make bed', emma)
    const ids = chores.getDay('2026-06-11').map((c) => c.choreId)
    chores.complete(ids[0], '2026-06-11')
    expect(chores.streaks('2026-06-11')).toHaveLength(0)

    chores.complete(ids[1], '2026-06-11')
    expect(chores.streaks('2026-06-11')[0]).toMatchObject({ days: 1, todayDone: true })
  })

  it('keeps each person and each routine apart', () => {
    dailyRoutine('Brush teeth', emma)
    dailyRoutine('Feed the dog', noah)
    chores.complete(chores.getDay('2026-06-11')[0].choreId, '2026-06-11')
    const result = chores.streaks('2026-06-11')
    expect(result).toHaveLength(1)
    expect(result[0].personId).toBe(emma)
  })

  it('leaves up-for-grabs chores out of the count', () => {
    chores.create({
      title: 'Wipe the table',
      personId: null,
      upForGrabs: true,
      starsValue: 1,
      routine: 'evening',
      anchorDate: '2026-06-01',
      recurrence: { freq: 'daily' }
    })
    chores.complete(chores.getDay('2026-06-11')[0].choreId, '2026-06-11', emma)
    expect(chores.streaks('2026-06-11')).toHaveLength(0)
  })

  it('names a milestone on the day it is reached', () => {
    dailyRoutine('Brush teeth', emma)
    const days = ['2026-06-05', '2026-06-06', '2026-06-07', '2026-06-08', '2026-06-09', '2026-06-10', '2026-06-11']
    for (const date of days) chores.complete(chores.getDay(date)[0].choreId, date)
    expect(chores.streaks('2026-06-11')[0]).toMatchObject({ days: 7, milestone: 7 })
    // a plain day in the middle of a streak is not a celebration
    expect(chores.streaks('2026-06-09')[0].milestone).toBeNull()
  })
})
