/**
 * The phone's tabs: what the bottom bar shows, in order.
 *
 * A table with no UI, beside the home tiles, so the suite can read it without a
 * browser — which is how the icons became a checked fact instead of two literals
 * in a component. They were once written as `'\U0001F6D2'`, a Python escape
 * JavaScript does not have, so the bar printed the word `U0001F6D2` across a
 * whole tab and pushed the other seven labels on top of each other.
 */
export type TabId = 'lists' | 'meals' | 'chores' | 'calendar' | 'groceries' | 'recipes' | 'messages' | 'settings'

export const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: 'lists', label: 'Lists', icon: '✓' },
  { id: 'meals', label: 'Meals', icon: '🍽' },
  { id: 'chores', label: 'Chores', icon: '★' },
  { id: 'calendar', label: 'Calendar', icon: '▤' },
  { id: 'groceries', label: 'Groceries', icon: '🛒' },
  { id: 'recipes', label: 'Recipes', icon: '🍳' },
  { id: 'messages', label: 'Message', icon: '💬' },
  { id: 'settings', label: 'Settings', icon: '⚙' }
]
