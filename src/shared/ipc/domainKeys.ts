import type { MutationDomain } from './channels'

/**
 * What a Domain means for refetch: the query-key roots a surface invalidates
 * when the domain changes. Declared once, here, and shared by the Wall's push
 * subscription, the Wall's and the Companion's mutation hooks, and the restore
 * broadcast — those lists used to be hand-copied at every call site and drifted:
 *
 * - a settings change made from the Companion left the Wall's weather and
 *   occurrences stale (the push chain invalidated only ['settings']);
 * - a reward redeemed from the phone left the Wall's rewards list stale
 *   (rewards:* declare the 'chores' domain, whose push chain knew nothing of
 *   the rewards keys);
 * - a camera added from the phone invalidated nothing at all (camera:add
 *   declared no domain);
 * - a restore announced 5 of the 12 domains and the Wall hand-invalidated
 *   6 keys, so most of the restored dataset stayed stale;
 * - the Companion invalidated ['history'], a key no query anywhere uses.
 *
 * Keys are root prefixes, not full literals: react-query matches partial keys,
 * so ['occurrences'] invalidates ['occurrences', start, end]. A domain's list
 * is the union of what every surface needed — over-invalidation refetches,
 * under-invalidation is the bug.
 *
 * Status keys (caldavStatus, webdavStatus, authStatus, …) are deliberately not
 * here: they belong to channels that declare no domain, and their mutation
 * hooks keep them as explicit extras.
 */
export const DOMAIN_KEYS: Record<MutationDomain, string[][]> = {
  events: [['occurrences'], ['countdowns'], ['event'], ['eventReminderDue']],
  people: [['people'], ['occurrences'], ['chores'], ['choresDay'], ['balances']],
  calendars: [['calendars'], ['occurrences']],
  settings: [['settings'], ['occurrences'], ['weather']],
  lists: [['lists']],
  meals: [['meals'], ['lists']],
  recipes: [['recipes'], ['meals']],
  chores: [
    ['chores'],
    ['choresDay'],
    ['choresTasks'],
    ['balances'],
    ['streaks'],
    ['rewards'],
    ['redemptions'],
    ['redemptionHistory']
  ],
  groceries: [['groceries']],
  reminders: [['reminders'], ['reminderUpcoming'], ['reminderDue']],
  messages: [['messages'], ['messagesDue']],
  cameras: [['cameras'], ['doorbellStatus']]
}

/** Every query-key root any domain refetches — what a full restore invalidates. */
export function allDomainKeys(): string[][] {
  return Object.values(DOMAIN_KEYS).flat()
}
