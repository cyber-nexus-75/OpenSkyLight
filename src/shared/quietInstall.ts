/**
 * When an automatic update lands.
 *
 * The wall installs a downloaded release in the quiet hour (3:30am local), not
 * when the download finishes, because a calendar that restarts while someone is
 * reading it is worse than a calendar a day behind. This is the arithmetic for
 * that decision, kept pure so it can be checked without an Electron app: the
 * hour is always the *next* 3:30, never the one that just went past.
 */

export const QUIET_HOUR = 3
export const QUIET_MINUTE = 30

/** The next 3:30am after `from`, in the machine's own timezone. */
export function nextQuietInstall(from: Date, hour = QUIET_HOUR, minute = QUIET_MINUTE): Date {
  const target = new Date(from.getTime())
  target.setHours(hour, minute, 0, 0)
  // `<=` and not `<`: at exactly 3:30:00 the quiet hour has begun, and a kiosk
  // that started its check at 3:30:00.100 should still wait for tomorrow's
  // rather than restart the display at the same moment it woke up.
  if (target.getTime() <= from.getTime()) target.setDate(target.getDate() + 1)
  return target
}

/**
 * Whether a download that is waiting should be installed now.
 *
 * Read as a wall-clock question, not as a countdown: a kiosk that was asleep, or
 * that lost a long `setTimeout` to a suspend, still installs on the first tick
 * after 3:30 instead of missing the night entirely.
 */
export function isQuietInstallDue(now: Date, target: Date | null): boolean {
  return target !== null && now.getTime() >= target.getTime()
}
