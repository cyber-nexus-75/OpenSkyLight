import { DateTime } from 'luxon'

export interface DayClock {
  /** The date (YYYY-MM-DD) the clock currently reads as today. */
  get(): string
  /** Subscribe to day changes; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void
  /** Stop the ticking. */
  stop(): void
}

/**
 * The date, rolling over at midnight.
 *
 * Both front ends run for days at a time — the wall display never sleeps and a
 * phone tab is suspended rather than closed — and a date read once at render
 * time never moves on its own: a screen left up across midnight keeps showing
 * yesterday (the chores checklist never resets) until someone navigates away
 * and back. This ticks on an interval and speaks only when the date actually
 * changes, so subscribers re-render at the day boundary and nowhere else.
 */
export function startDayClock(intervalMs = 20_000, zone?: string): DayClock {
  const readToday = (): string => (zone ? DateTime.now().setZone(zone) : DateTime.now()).toISODate()!
  let current = readToday()
  const listeners = new Set<() => void>()
  const timer = setInterval(() => {
    const next = readToday()
    if (next === current) return
    current = next
    for (const listener of listeners) listener()
  }, intervalMs)
  return {
    get: () => current,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    stop: () => clearInterval(timer)
  }
}
