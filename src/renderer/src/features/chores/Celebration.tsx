import { useEffect, useRef, useState } from 'react'
import { celebrationsFor, type Celebration, type ChoreProgressItem } from '@shared/choresProgress'
import { useStarShower } from '../../components/StarShower'

/** How long one cheer stays on screen before the next (if any) takes over. */
const CELEBRATION_MS = 3600

const COPY: Record<string, { title: string; line: string }> = {
  morning: { title: 'Morning chores done!', line: '☀️' },
  afternoon: { title: 'Afternoon chores done!', line: '🌤️' },
  evening: { title: 'Evening chores done!', line: '🌙' },
  day: { title: 'All chores done today!', line: '🎉' }
}

/**
 * Watches a day's chores for the moment a part of the day — or the whole day —
 * becomes finished, and hands back one cheer at a time.
 *
 * The check happens against the list the surface rendered a moment ago, so it
 * works the same from the Chores screen, the all-tasks screen and the home
 * screen's chores tile: they all refetch the same list after a completion, and
 * the difference between the two lists is the news. A list arriving for the
 * first time (a page load, a tab switch) never cheers, because there is nothing
 * to compare it to.
 */
export function useChoreCelebrations(
  items: ChoreProgressItem[],
  enabled: boolean
): Celebration | null {
  const signature = items.map((item) => `${item.choreId}${item.completed ? '✓' : '·'}`).join('|')
  const previous = useRef<{ signature: string; items: ChoreProgressItem[] } | null>(null)
  const [queue, setQueue] = useState<Celebration[]>([])

  useEffect(() => {
    const before = previous.current
    previous.current = { signature, items }
    if (!before || !enabled || before.signature === signature) return
    const earned = celebrationsFor(before.items, items)
    if (earned.length > 0) setQueue((rest) => [...rest, ...earned])
  }, [signature, enabled, items])

  useEffect(() => {
    if (queue.length === 0) return
    const timer = setTimeout(() => setQueue((rest) => rest.slice(1)), CELEBRATION_MS)
    return () => clearTimeout(timer)
  }, [queue])

  return queue[0] ?? null
}

/** The cheer itself: the words, and stars raining down behind them. */
export function ChoreCelebration({ celebration }: { celebration: Celebration | null }) {
  useEffect(() => {
    if (!celebration) return
    const width = window.innerWidth
    const height = window.innerHeight
    // a shower across the screen rather than one burst, so it reads as weather
    for (let i = 0; i < 6; i++) {
      useStarShower.getState().burst(width * (0.1 + i * 0.16), height * 0.22, celebration.kind === 'day' ? 10 : 7)
    }
  }, [celebration])

  if (!celebration) return null
  const copy = COPY[celebration.part ?? 'day']
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-0 z-[65] flex items-center justify-center">
      <div className="animate-pop rounded-[2rem] bg-card/95 px-10 py-8 text-center shadow-float backdrop-blur-sm">
        <div className="text-6xl leading-none">{copy.line}</div>
        <div className="font-display mt-3 text-4xl">{copy.title}</div>
        <div className="mt-2 text-lg font-bold text-ink-soft">
          {celebration.kind === 'day' ? 'Every chore for today is checked off.' : 'That part of the day is finished.'}
        </div>
      </div>
    </div>
  )
}
