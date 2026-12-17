import { useEffect, useState } from 'react'
import { DateTime } from 'luxon'
import { ZONE } from '../stores/uiStore'

/**
 * The wall clock, re-read every twenty seconds.
 *
 * A hook each component subscribes to, rather than one value on the app tree:
 * `useTheme` already keeps colour and dimming off React state so a tick does not
 * re-render every screen, and a header that shows the time should not put the
 * calendar behind it on a timer either. The holiday trim reads it for the same
 * reason — it has to notice midnight, and nothing else does.
 */
export function useNow(): DateTime {
  const [now, setNow] = useState(() => DateTime.now().setZone(ZONE))
  useEffect(() => {
    const timer = setInterval(() => setNow(DateTime.now().setZone(ZONE)), 20_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
