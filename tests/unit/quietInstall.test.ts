import { describe, expect, it } from 'vitest'
import { isQuietInstallDue, nextQuietInstall } from '../../src/shared/quietInstall'

/** local-time constructor: the rule is about the machine's own clock */
const at = (y: number, mo: number, d: number, h: number, min = 0, s = 0): Date =>
  new Date(y, mo - 1, d, h, min, s)

describe('nextQuietInstall', () => {
  it('targets 3:30 the same morning when it is still before it', () => {
    expect(nextQuietInstall(at(2026, 12, 18, 1, 5))).toEqual(at(2026, 12, 18, 3, 30))
  })

  it('rolls to tomorrow once 3:30 has gone', () => {
    expect(nextQuietInstall(at(2026, 12, 18, 9, 58))).toEqual(at(2026, 12, 19, 3, 30))
  })

  it('rolls to tomorrow at exactly 3:30:00, so a download that lands then waits', () => {
    expect(nextQuietInstall(at(2026, 12, 18, 3, 30, 0))).toEqual(at(2026, 12, 19, 3, 30))
  })

  it('does not fire early for a download one second before the quiet hour', () => {
    const target = nextQuietInstall(at(2026, 12, 18, 3, 29, 59))
    expect(target).toEqual(at(2026, 12, 18, 3, 30))
    expect(isQuietInstallDue(at(2026, 12, 18, 3, 29, 59), target)).toBe(false)
  })

  it('crosses a month boundary', () => {
    expect(nextQuietInstall(at(2026, 12, 31, 22, 0))).toEqual(at(2027, 1, 1, 3, 30))
  })

  it('keeps the wall clock rule for a custom hour', () => {
    expect(nextQuietInstall(at(2026, 12, 18, 4, 0), 2, 15)).toEqual(at(2026, 12, 19, 2, 15))
  })
})

describe('isQuietInstallDue', () => {
  it('is due on the first tick after the quiet hour, however late that tick is', () => {
    // a kiosk that was asleep across 3:30 must install when it wakes, not miss the night
    const target = at(2026, 12, 18, 3, 30)
    expect(isQuietInstallDue(at(2026, 12, 18, 7, 12), target)).toBe(true)
  })

  it('is never due without a target', () => {
    expect(isQuietInstallDue(at(2026, 12, 18, 7, 12), null)).toBe(false)
  })
})
