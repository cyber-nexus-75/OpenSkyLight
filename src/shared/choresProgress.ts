import type { ChoreRoutine } from './types'
import type { DayPart } from './daypart'

/**
 * When a run of chores is worth cheering about.
 *
 * Two surfaces check chores off — the Chores screen, the all-tasks screen and,
 * through the same service, a tile on the home screen — and each one learns
 * about a completion the same way: the list it renders changes. So the rule is
 * a pure comparison of the list before a check against the list after it, and
 * every surface that has both lists gets the same answer.
 */

/** The parts of a day that can be finished. `null` (anytime) is not one. */
export const CHORE_PARTS: DayPart[] = ['morning', 'afternoon', 'evening']

/** Just the part of a chore this module needs, so both DTOs fit. */
export interface ChoreProgressItem {
  choreId: string
  routine: ChoreRoutine
  completed: boolean
}

export interface Celebration {
  /** 'part' = one part of the day, 'day' = every chore for the day */
  kind: 'part' | 'day'
  part: DayPart | null
}

const allDone = (items: ChoreProgressItem[]): boolean =>
  items.length > 0 && items.every((item) => item.completed)

/**
 * Which celebrations the change from `before` to `after` has earned.
 *
 * Fires at most once per part per transition, and reports the whole day as one
 * celebration rather than as its last part: finishing the last chore of the day
 * is a bigger moment than finishing the afternoon.
 */
export function celebrationsFor(
  before: ChoreProgressItem[],
  after: ChoreProgressItem[]
): Celebration[] {
  const dayDone = allDone(after) && !allDone(before)
  if (dayDone) return [{ kind: 'day', part: null }]

  const earned: Celebration[] = []
  for (const part of CHORE_PARTS) {
    const was = before.filter((item) => item.routine === part)
    const now = after.filter((item) => item.routine === part)
    if (allDone(now) && !allDone(was)) earned.push({ kind: 'part', part })
  }
  return earned
}

/** How far through each part of the day a list is — for a header that says
 * "2 of 3", and for a test that wants to see the same numbers the screen does. */
export function partProgress(
  items: ChoreProgressItem[],
  part: DayPart
): { done: number; total: number } {
  const forPart = items.filter((item) => item.routine === part)
  return { done: forPart.filter((item) => item.completed).length, total: forPart.length }
}
