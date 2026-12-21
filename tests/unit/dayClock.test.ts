import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DateTime } from 'luxon'
import { startDayClock } from '../../src/shared/dayClock'

const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

const localNow = (): DateTime => DateTime.now().setZone(ZONE)

// Park the mocked clock half a minute before the next local midnight, so
// crossing the day boundary is a small deterministic step on any host zone.
const MIDNIGHT_LEAD_MS = 30_000

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-06-10T12:00:00Z') })
  const midnight = localNow().plus({ days: 1 }).startOf('day')
  vi.setSystemTime(midnight.toUTC().toMillis() - MIDNIGHT_LEAD_MS)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the day clock', () => {
  it('reads today in the given zone', () => {
    const clock = startDayClock(1000, ZONE)
    expect(clock.get()).toBe(localNow().toISODate()!)
    clock.stop()
  })

  it('stays quiet through an ordinary evening of ticks', () => {
    const today = localNow().toISODate()!
    const clock = startDayClock(1000, ZONE)
    const seen: string[] = []
    clock.subscribe(() => seen.push(clock.get()))
    vi.advanceTimersByTime(29_000)
    expect(clock.get()).toBe(today)
    expect(seen).toEqual([])
    clock.stop()
  })

  it('rolls over at local midnight and tells subscribers exactly once', () => {
    const today = localNow().toISODate()!
    const tomorrow = localNow().plus({ days: 1 }).toISODate()!
    const clock = startDayClock(1000, ZONE)
    const seen: string[] = []
    clock.subscribe(() => seen.push(clock.get()))
    vi.advanceTimersByTime(31_000)
    expect(clock.get()).toBe(tomorrow)
    expect(clock.get()).not.toBe(today)
    expect(seen).toEqual([tomorrow])
    // the new day's own ticks are quiet again
    vi.advanceTimersByTime(60_000)
    expect(seen).toEqual([tomorrow])
    clock.stop()
  })

  it('stop() ends the ticking', () => {
    const clock = startDayClock(1000, ZONE)
    let calls = 0
    clock.subscribe(() => calls++)
    clock.stop()
    vi.advanceTimersByTime(120_000)
    expect(calls).toBe(0)
  })
})
