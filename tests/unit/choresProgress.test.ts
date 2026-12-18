import { describe, expect, it } from 'vitest'
import { celebrationsFor, partProgress, type ChoreProgressItem } from '@shared/choresProgress'
import type { ChoreRoutine } from '@shared/types'

const chore = (id: string, routine: ChoreRoutine, completed = false): ChoreProgressItem => ({
  choreId: id,
  routine,
  completed
})

const withDone = (items: ChoreProgressItem[], ids: string[]): ChoreProgressItem[] =>
  items.map((item) => (ids.includes(item.choreId) ? { ...item, completed: true } : item))

describe('partProgress', () => {
  it('counts only the chores in that part, and only the finished ones', () => {
    const items = [chore('a', 'morning', true), chore('b', 'morning'), chore('c', 'evening')]
    expect(partProgress(items, 'morning')).toEqual({ done: 1, total: 2 })
    expect(partProgress(items, 'afternoon')).toEqual({ done: 0, total: 0 })
  })
})

describe('celebrationsFor', () => {
  const morning = [chore('a', 'morning'), chore('b', 'morning'), chore('c', 'evening')]

  it('cheers when the last chore of a part is checked', () => {
    const before = withDone(morning, ['a'])
    const after = withDone(morning, ['a', 'b'])
    expect(celebrationsFor(before, after)).toEqual([{ kind: 'part', part: 'morning' }])
  })

  it('says nothing while a part is still unfinished', () => {
    expect(celebrationsFor(morning, withDone(morning, ['a']))).toEqual([])
  })

  it('says nothing for a part with no chores in it', () => {
    const items = [chore('a', 'morning'), chore('b', 'evening')]
    expect(celebrationsFor(items, withDone(items, ['a']))).toEqual([{ kind: 'part', part: 'morning' }])
    // an empty afternoon is not "finished"
    expect(partProgress(items, 'afternoon').total).toBe(0)
  })

  it('reports the whole day as one cheer instead of its last part', () => {
    const before = withDone(morning, ['a', 'b'])
    const after = withDone(morning, ['a', 'b', 'c'])
    expect(celebrationsFor(before, after)).toEqual([{ kind: 'day', part: null }])
  })

  it('does not cheer twice for a day that is already finished', () => {
    const done = withDone(morning, ['a', 'b', 'c'])
    expect(celebrationsFor(done, done)).toEqual([])
  })

  it('does not cheer when a chore is un-checked, or when the day is empty', () => {
    const done = withDone(morning, ['a', 'b', 'c'])
    expect(celebrationsFor(done, morning)).toEqual([])
    expect(celebrationsFor([], [])).toEqual([])
  })

  it('counts anytime chores towards the day, not towards a part', () => {
    const items = [chore('a', 'morning'), chore('t', null)]
    // morning finished but the anytime chore is still open: no day cheer
    expect(celebrationsFor(items, withDone(items, ['a']))).toEqual([{ kind: 'part', part: 'morning' }])
    // and the anytime one only finishes the day
    expect(celebrationsFor(withDone(items, ['a']), withDone(items, ['a', 't']))).toEqual([
      { kind: 'day', part: null }
    ])
  })

  it('reports two parts finished by one check in a fixed order', () => {
    // one mutation can complete linked chores in two parts at once; the evening
    // stays open so this is not the day's cheer
    const items = [chore('a', 'morning'), chore('b', 'afternoon'), chore('c', 'evening'), chore('d', 'evening')]
    expect(celebrationsFor(withDone(items, ['d']), withDone(items, ['a', 'b', 'd']))).toEqual([
      { kind: 'part', part: 'morning' },
      { kind: 'part', part: 'afternoon' }
    ])
  })
})
