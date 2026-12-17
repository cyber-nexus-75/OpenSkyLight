/**
 * Countdowns: "9 days until Grandma visits".
 *
 * Pure date and text work — the pieces that decide *what a countdown says* live
 * here so they can be tested without a database, a screen or a clock. The
 * service only supplies the events; the renderer only draws the result.
 */
import { DateTime } from 'luxon'

/** The guess is a keyword scan, not a model call: it must work offline. */
const EMOJI_HINTS: Array<[RegExp, string]> = [
  [/\b(birthday|bday|turns? \d+)\b/i, '🎂'],
  [/\b(vacation|holiday|beach|hawaii|disney|cruise|trip|travel|flight)\b/i, '🏖️'],
  [/\b(christmas|xmas|hanukkah|kwanzaa)\b/i, '🎄'],
  [/\b(halloween|spooky)\b/i, '🎃'],
  [/\b(thanksgiving|turkey)\b/i, '🦃'],
  [/\b(easter|spring break)\b/i, '🐣'],
  [/\b(valentine|anniversary)\b/i, '💗'],
  [/\b(wedding|shower|engagement)\b/i, '💍'],
  [/\b(school|first day|semester|graduation|report card)\b/i, '🎒'],
  [/\b(game|match|tournament|playoff|swim meet|recital|concert|competition)\b/i, '🏆'],
  [/\b(camp|camping|hike|outdoors)\b/i, '🏕️'],
  [/\b(movie|theater|theatre|show)\b/i, '🎬'],
  [/\b(dentist|doctor|appointment|checkup|vaccine)\b/i, '🩺'],
  [/\b(party|celebration|reunion)\b/i, '🥳'],
  [/\b(deadline|due|tax|exam|test)\b/i, '📌'],
  [/\b(snow|ski|winter)\b/i, '❄️'],
  [/\b(summer|pool|splash)\b/i, '☀️']
]

/** A fitting emoji for a countdown title, or a party hat when nothing fits. */
export function countdownEmoji(title: string): string {
  for (const [pattern, emoji] of EMOJI_HINTS) {
    if (pattern.test(title)) return emoji
  }
  return '🎉'
}

/**
 * Whole calendar days from `todayIso` to the day `startIso` lands on, in the
 * device zone — "2 days" means two squares on the wall calendar, so an event at
 * 23:00 tomorrow is one day away, not zero.
 */
export function daysUntil(startIso: string, todayIso: string, zone: string): number {
  const start = DateTime.fromISO(startIso, { zone: 'utc' }).setZone(zone).startOf('day')
  const today = DateTime.fromISO(todayIso, { zone }).startOf('day')
  return Math.round(start.diff(today, 'days').days)
}

/** How a distance reads out loud. Null when the moment is already past. */
export function countdownLabel(days: number): string | null {
  if (days < 0) return null
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days < 14) return `in ${days} days`
  if (days < 60) return `in ${Math.round(days / 7)} weeks`
  if (days < 365) return `in ${Math.round(days / 30)} months`
  return `in ${Math.round(days / 365)} years`
}

/**
 * Whether a countdown is close enough to show. `leadDays` null means always
 * show it; the settings offer "always", three months and one month, which is
 * what keeps a countdown from sitting on the wall for a year.
 */
export function countdownVisible(days: number, leadDays: number | null): boolean {
  if (days < 0) return false
  return leadDays === null || days <= leadDays
}
