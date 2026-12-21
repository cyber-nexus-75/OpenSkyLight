import { useSyncExternalStore } from 'react'
import { DateTime } from 'luxon'
import { startDayClock, type DayClock } from '@shared/dayClock'

let clock: DayClock | null = null

/**
 * The phone's shared date source, created on first read. A tab left open
 * across midnight keeps whatever date it read at render time — the chores
 * checklist never resets until someone switches tabs — so screens that show
 * "today" read the date from here and re-render when the day rolls over.
 */
function theClock(): DayClock {
  if (!clock) clock = startDayClock(20_000)
  return clock
}

const subscribe = (listener: () => void): (() => void) => theClock().subscribe(listener)
const getSnapshot = (): string => theClock().get()
const getServerSnapshot = (): string => DateTime.now().toISODate()!

/** Today's date on the phone, re-read at every day boundary. */
export function useToday(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
