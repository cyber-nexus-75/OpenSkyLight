/**
 * The screens the wall can show, and what the header needs to know about them.
 *
 * Three places used to enumerate "screens that are not calendar-shaped" by hand
 * — the header's period label, the period nav's own condition, and the store's
 * stepper — and the header laid every one of the twelve screens out in a single
 * row beside the clock, which is wider than the display it runs on: the last
 * buttons were clipped, so the way to Chores or Assistant was simply gone.
 *
 * One list is the home for the screens that exist. The header lays them out from
 * it, the store moves the focus with the movement it names, and the pages that
 * ask "is this a calendar screen?" ask it here.
 */
import type { CalendarViewKind } from './types'

/** How the focus moves when the header's arrows are pressed. */
export type ViewMovement = 'none' | 'day' | 'week' | 'month'

export interface ViewEntry {
  value: CalendarViewKind
  label: string
  /** calendar-shaped: part of the date-sense of the wall, not of the house */
  group: 'calendar' | 'house'
  /** 'none' also means the header shows no period at all on this screen */
  movement: ViewMovement
}

/**
 * In the order the switcher shows them: the calendar first, because that is
 * what a family wall asks for most, then the house screens.
 */
export const VIEWS: readonly ViewEntry[] = [
  { value: 'home', label: 'Home', group: 'calendar', movement: 'none' },
  { value: 'day', label: 'Day', group: 'calendar', movement: 'day' },
  { value: 'week', label: 'Week', group: 'calendar', movement: 'week' },
  { value: 'month', label: 'Month', group: 'calendar', movement: 'month' },
  { value: 'agenda', label: 'Agenda', group: 'calendar', movement: 'week' },
  { value: 'chores', label: 'Chores', group: 'house', movement: 'day' },
  { value: 'tasks', label: 'Tasks', group: 'house', movement: 'day' },
  { value: 'lists', label: 'Lists', group: 'house', movement: 'none' },
  { value: 'groceries', label: 'Groceries', group: 'house', movement: 'none' },
  { value: 'reminders', label: 'Reminders', group: 'house', movement: 'none' },
  { value: 'rewards', label: 'Rewards', group: 'house', movement: 'none' },
  { value: 'recipes', label: 'Recipes', group: 'house', movement: 'none' },
  { value: 'assistant', label: 'Assistant', group: 'house', movement: 'none' }
]

export const CALENDAR_VIEWS: readonly ViewEntry[] = VIEWS.filter((v) => v.group === 'calendar')

export const HOUSE_VIEWS: readonly ViewEntry[] = VIEWS.filter((v) => v.group === 'house')

/** The one entry for a screen, so a caller never reads a second table. */
export function viewEntry(view: CalendarViewKind): ViewEntry {
  const found = VIEWS.find((v) => v.value === view)
  if (!found) throw new Error(`no view entry for '${view}'`)
  return found
}

export function viewLabel(view: CalendarViewKind): string {
  return viewEntry(view).label
}

/** How the header's arrows move the date on this screen. */
export function viewMovement(view: CalendarViewKind): ViewMovement {
  return viewEntry(view).movement
}

/** Whether the header shows a period, and the arrows, on this screen. */
export function viewHasPeriod(view: CalendarViewKind): boolean {
  return viewMovement(view) !== 'none'
}

export function isCalendarView(view: CalendarViewKind): boolean {
  return viewEntry(view).group === 'calendar'
}
