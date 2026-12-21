import { useSyncExternalStore } from 'react'
import { DateTime } from 'luxon'
import { startDayClock, type DayClock } from '@shared/dayClock'
import { useUi, ZONE } from '../stores/uiStore'

let clock: DayClock | null = null

/**
 * Connect a day clock to the UI store: when the day changes, the focused date
 * rolls into the new day — but only while it still sits on the old today. A
 * date the user deliberately browsed to is left alone, so reading next week's
 * calendar when midnight passes is not yanked back to today.
 */
export function wireDayRollover(dayClock: DayClock): () => void {
  let previous = dayClock.get()
  return dayClock.subscribe(() => {
    const next = dayClock.get()
    useUi.getState().rollDay(previous, next)
    previous = next
  })
}

/**
 * The wall's shared date source, created on first read and at boot. The
 * focused date is pinned when the store is created and nothing else ever moves
 * it, so without this clock a screen left on "today" keeps showing yesterday
 * after midnight.
 */
function theClock(): DayClock {
  if (!clock) {
    clock = startDayClock(20_000, ZONE)
    wireDayRollover(clock)
  }
  return clock
}

/** Start the wall's day clock — called once at boot. */
export function startWallDayClock(): void {
  theClock()
}

const subscribe = (listener: () => void): (() => void) => theClock().subscribe(listener)
const getSnapshot = (): string => theClock().get()
const getServerSnapshot = (): string => DateTime.now().setZone(ZONE).toISODate()!

/**
 * Today's date, re-read at every day boundary. Screens that show "today"
 * subscribe to this instead of reading the clock at render time, so a screen
 * that stays mounted across midnight re-renders into the new day.
 */
export function useToday(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
