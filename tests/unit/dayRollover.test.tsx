import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DateTime } from 'luxon'
import { startDayClock } from '../../src/shared/dayClock'
import { wireDayRollover } from '../../src/renderer/src/lib/dayClock'
import { useUi, ZONE } from '../../src/renderer/src/stores/uiStore'

/**
 * The wall app runs for days at a time and the focused date is pinned when the
 * store is created. Left alone, a screen sitting on "today" keeps showing
 * yesterday after midnight — the chores checklist never resets until someone
 * navigates. These tests drive the real clock, the real wiring and the real
 * store across a local midnight.
 */

const localNow = (): DateTime => DateTime.now().setZone(ZONE)
const MIDNIGHT_LEAD_MS = 30_000

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-06-10T12:00:00Z') })
  const midnight = localNow().plus({ days: 1 }).startOf('day')
  vi.setSystemTime(midnight.toUTC().toMillis() - MIDNIGHT_LEAD_MS)
  // a boot earlier this evening: the store pinned the focused date at startup
  useUi.setState({ focusedDate: localNow().toISODate()!, view: 'home' })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('rollDay', () => {
  it('moves a focused date that still sits on the old today', () => {
    useUi.setState({ focusedDate: '2026-06-10' })
    useUi.getState().rollDay('2026-06-10', '2026-06-11')
    expect(useUi.getState().focusedDate).toBe('2026-06-11')
  })

  it('leaves a date the user browsed to on purpose alone', () => {
    useUi.setState({ focusedDate: '2026-06-15' })
    useUi.getState().rollDay('2026-06-10', '2026-06-11')
    expect(useUi.getState().focusedDate).toBe('2026-06-15')
  })
})

describe('the wall day clock wiring', () => {
  it('rolls the focused date into the new day at midnight', () => {
    const today = localNow().toISODate()!
    const tomorrow = localNow().plus({ days: 1 }).toISODate()!
    const clock = startDayClock(1000, ZONE)
    const unwire = wireDayRollover(clock)
    vi.advanceTimersByTime(31_000)
    expect(useUi.getState().focusedDate).toBe(tomorrow)
    expect(useUi.getState().focusedDate).not.toBe(today)
    unwire()
    clock.stop()
  })

  it('does not yank a date the user browsed to', () => {
    const browsed = localNow().plus({ days: 4 }).toISODate()!
    useUi.setState({ focusedDate: browsed })
    const clock = startDayClock(1000, ZONE)
    const unwire = wireDayRollover(clock)
    vi.advanceTimersByTime(31_000)
    expect(useUi.getState().focusedDate).toBe(browsed)
    unwire()
    clock.stop()
  })

  it('stops rolling once unwired', () => {
    const today = localNow().toISODate()!
    const clock = startDayClock(1000, ZONE)
    const unwire = wireDayRollover(clock)
    unwire()
    vi.advanceTimersByTime(31_000)
    expect(useUi.getState().focusedDate).toBe(today)
    clock.stop()
  })
})
