import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createChoresService, type ChoresService } from '../../src/main/services/choresService'

const CHI = 'America/Chicago'

/**
 * Multi-assign: one chore owed by several people at once. Each assignee gets the
 * chore on their own day and checks it off for themselves — the completions,
 * stars and streaks are all per person.
 */
describe('multi-assign chores', () => {
  let handle: DbHandle
  let chores: ChoresService

  beforeEach(() => {
    handle = openDatabase(':memory:')
    chores = createChoresService(handle.db, () => CHI)
    for (const [id, name] of [
      ['kid1', 'Emma'],
      ['kid2', 'Liam'],
      ['kid3', 'Nova']
    ]) {
      handle.sqlite
        .prepare(
          `INSERT INTO people (id, name, color, role, sort_order, created_at) VALUES ('${id}','${name}','#46A758','child',0,'2026-01-01T00:00:00Z')`
        )
        .run()
    }
  })

  const create = (overrides: Record<string, unknown> = {}) =>
    chores.create({
      title: 'Empty dishwasher',
      personId: null,
      assigneeIds: ['kid1', 'kid2'],
      starsValue: 3,
      recurrence: { freq: 'daily' },
      anchorDate: '2026-06-01',
      ...overrides
    })

  it('puts the chore on each assignee’s day, each unchecked', () => {
    const chore = create()
    expect(chore.assigneeIds).toEqual(['kid1', 'kid2'])
    expect(chore.personId).toBeNull()
    const day = chores.getDay('2026-06-10')
    expect(day).toHaveLength(2)
    expect(day.map((d) => d.personId).sort()).toEqual(['kid1', 'kid2'])
    expect(day.every((d) => d.choreId === chore.id && !d.completed && !d.upForGrabs)).toBe(true)
    // a person who is not an assignee does not see it
    expect(day.some((d) => d.personId === 'kid3')).toBe(false)
  })

  it('each assignee checks off their own row and earns their own stars', () => {
    const chore = create()
    expect(chores.complete(chore.id, '2026-06-10', 'kid1').balance).toBe(3)
    let day = chores.getDay('2026-06-10')
    expect(day.find((d) => d.personId === 'kid1')?.completed).toBe(true)
    expect(day.find((d) => d.personId === 'kid2')?.completed).toBe(false)
    // the other assignee still owes it and can finish it themselves
    expect(chores.complete(chore.id, '2026-06-10', 'kid2').balance).toBe(3)
    day = chores.getDay('2026-06-10')
    expect(day.every((d) => d.completed)).toBe(true)
    expect(chores.balanceOf('kid1')).toBe(3)
    expect(chores.balanceOf('kid2')).toBe(3)
    // idempotent per person: checking again does not double-pay
    expect(chores.complete(chore.id, '2026-06-10', 'kid1').balance).toBe(3)
    expect(chores.balanceOf('kid1')).toBe(3)
  })

  it('refuses a check from someone who is not an assignee', () => {
    const chore = create()
    expect(() => chores.complete(chore.id, '2026-06-10', 'kid3')).toThrow(/assigned to/)
    expect(() => chores.complete(chore.id, '2026-06-10')).toThrow(/assigned to/)
    expect(chores.getDay('2026-06-10').every((d) => !d.completed)).toBe(true)
  })

  it('unchecks one person without touching the other', () => {
    const chore = create()
    chores.complete(chore.id, '2026-06-10', 'kid1')
    chores.complete(chore.id, '2026-06-10', 'kid2')
    expect(chores.uncomplete(chore.id, '2026-06-10', 'kid1').balance).toBe(0)
    const day = chores.getDay('2026-06-10')
    expect(day.find((d) => d.personId === 'kid1')?.completed).toBe(false)
    expect(day.find((d) => d.personId === 'kid2')?.completed).toBe(true)
    expect(chores.balanceOf('kid1')).toBe(0)
    expect(chores.balanceOf('kid2')).toBe(3)
  })

  it('fans the all-tasks view out per assignee with per-person overdue', () => {
    const chore = chores.create({
      title: 'One-off',
      personId: null,
      assigneeIds: ['kid1', 'kid2'],
      starsValue: 1,
      recurrence: null,
      anchorDate: '2026-06-01'
    })
    chores.complete(chore.id, '2026-06-01', 'kid1')
    const tasks = chores.getTasks('2026-06-10')
    const mine = tasks.filter((t) => t.choreId === chore.id)
    expect(mine).toHaveLength(2)
    expect(mine.find((t) => t.personId === 'kid1')?.overdue).toBe(false)
    expect(mine.find((t) => t.personId === 'kid2')?.overdue).toBe(true)
  })

  it('counts streaks per assignee', () => {
    const chore = chores.create({
      title: 'Morning routine',
      personId: null,
      assigneeIds: ['kid1', 'kid2'],
      starsValue: 1,
      recurrence: { freq: 'daily' },
      anchorDate: '2026-06-01',
      routine: 'morning'
    })
    for (const date of ['2026-06-08', '2026-06-09', '2026-06-10']) {
      chores.complete(chore.id, date, 'kid1')
    }
    chores.complete(chore.id, '2026-06-10', 'kid2')
    const streaks = chores.streaks('2026-06-10')
    const emma = streaks.find((s) => s.personId === 'kid1')
    const liam = streaks.find((s) => s.personId === 'kid2')
    expect(emma?.days).toBe(3)
    expect(emma?.todayDone).toBe(true)
    // Liam owed the routine all three days but finished only today: a 1-day streak
    expect(liam?.days).toBe(1)
    expect(liam?.todayDone).toBe(true)
    // someone who is not an assignee is owed nothing and streaks nothing
    expect(streaks.find((s) => s.personId === 'kid3')).toBeUndefined()
  })

  it('refuses the modes that cannot combine with multi-assign', () => {
    expect(() => create({ upForGrabs: true })).toThrow(/up for grabs/)
    expect(() => create({ rotationPersonIds: ['kid1', 'kid2'] })).toThrow(/rotate/)
    expect(() => create({ recurFrom: 'completed' })).toThrow(/recur from completion/)
    expect(() =>
      chores.create({ title: 'Nobody', personId: null, starsValue: 1, recurrence: { freq: 'daily' } })
    ).toThrow(/needs a person/)
  })

  it('a single assignee id is just the fixed person', () => {
    const chore = create({ assigneeIds: ['kid1'] })
    expect(chore.assigneeIds).toEqual([])
    expect(chore.personId).toBe('kid1')
    expect(chores.getDay('2026-06-10')).toHaveLength(1)
  })

  it('update switches modes: multi clears person and rotation, and back', () => {
    const chore = create()
    // to a fixed person
    const single = chores.update({ id: chore.id, personId: 'kid3' })
    expect(single.assigneeIds).toEqual([])
    expect(single.personId).toBe('kid3')
    // back to multi
    const multi = chores.update({ id: chore.id, assigneeIds: ['kid1', 'kid2', 'kid3'] })
    expect(multi.assigneeIds).toEqual(['kid1', 'kid2', 'kid3'])
    expect(multi.personId).toBeNull()
    expect(chores.getDay('2026-06-10')).toHaveLength(3)
    // clearing the multi without naming an owner is refused
    expect(() => chores.update({ id: chore.id, assigneeIds: [] })).toThrow(/needs a person/)
    // and a multi chore cannot be switched to recur-from-completion
    expect(() => chores.update({ id: chore.id, assigneeIds: ['kid1', 'kid2'], recurFrom: 'completed' })).toThrow(
      /recur from completion/
    )
  })

  it('editing the chore once updates every assignee’s row', () => {
    const chore = create()
    chores.update({ id: chore.id, title: 'Load dishwasher', starsValue: 5 })
    const day = chores.getDay('2026-06-10')
    expect(day).toHaveLength(2)
    expect(day.every((d) => d.title === 'Load dishwasher' && d.starsValue === 5)).toBe(true)
  })
})
