import { describe, expect, it } from 'vitest'
import { CALENDAR_VIEWS, HOUSE_VIEWS, VIEWS, isCalendarView, viewEntry, viewHasPeriod, viewLabel, viewMovement } from '@shared/views'
import type { CalendarViewKind } from '@shared/types'

// The screens the app can show, written out once here so a screen added to
// CalendarViewKind without a row in the table fails this suite rather than
// disappearing from the header.
const EVERY_SCREEN: CalendarViewKind[] = [
  'home',
  'day',
  'week',
  'month',
  'agenda',
  'chores',
  'tasks',
  'lists',
  'groceries',
  'reminders',
  'rewards',
  'recipes',
  'assistant'
]

describe('the view table', () => {
  it('holds one row per screen, in the order the switcher shows them', () => {
    expect(VIEWS.map((v) => v.value)).toEqual(EVERY_SCREEN)
    expect(CALENDAR_VIEWS.map((v) => v.value)).toEqual(['home', 'day', 'week', 'month', 'agenda'])
    expect(HOUSE_VIEWS.map((v) => v.value)).toEqual([
      'chores',
      'tasks',
      'lists',
      'groceries',
      'reminders',
      'rewards',
      'recipes',
      'assistant'
    ])
  })

  it('gives every screen a label a kiosk can print, with no two the same', () => {
    const labels = VIEWS.map((v) => v.label)
    expect(labels.every((label) => label.length > 0)).toBe(true)
    expect(new Set(labels).size).toBe(labels.length)
    // short enough to sit eleven of them in a row without truncating
    expect(labels.every((label) => label.length <= 10)).toBe(true)
  })

  it('splits the screens into calendar and house, and nothing else', () => {
    expect(CALENDAR_VIEWS.length + HOUSE_VIEWS.length).toBe(VIEWS.length)
    for (const view of EVERY_SCREEN) {
      expect(isCalendarView(view)).toBe(VIEWS.find((v) => v.value === view)!.group === 'calendar')
    }
  })

  it('answers how each screen moves, which is what the arrows do', () => {
    expect(viewMovement('day')).toBe('day')
    expect(viewMovement('chores')).toBe('day')
    expect(viewMovement('month')).toBe('month')
    expect(viewMovement('week')).toBe('week')
    // agenda reads as a week that starts where the focus is
    expect(viewMovement('agenda')).toBe('week')
    // and these have no period to move at all
    for (const view of ['home', 'lists', 'groceries', 'reminders', 'rewards', 'recipes', 'assistant'] as const) {
      expect(viewMovement(view)).toBe('none')
      expect(viewHasPeriod(view)).toBe(false)
    }
    expect(viewHasPeriod('chores')).toBe(true)
  })

  it('labels a screen by its row, and refuses one it has no row for', () => {
    expect(viewLabel('groceries')).toBe('Groceries')
    expect(viewEntry('assistant').group).toBe('house')
    expect(() => viewLabel('nope' as CalendarViewKind)).toThrow(/no view entry/)
  })
})
