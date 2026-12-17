import { useEffect, useState } from 'react'
import { useCountdowns } from '../../api/hooks'
import { Dialog } from '../../components/ui'

const ROTATE_MS = 8000

/**
 * The countdown strip: "🎄 in 9 days — Christmas at Grandma's", sitting under
 * the header in every view.
 *
 * Two slots rather than a scrolling row: a countdown is meant to be read from
 * across the kitchen, so showing four of them smaller would defeat the point.
 * The rest rotate through, and tapping opens the full list.
 */
export function CountdownBar() {
  const { data: countdowns = [] } = useCountdowns()
  const [offset, setOffset] = useState(0)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    if (countdowns.length <= 2) {
      setOffset(0)
      return
    }
    const t = setInterval(() => setOffset((n) => (n + 1) % countdowns.length), ROTATE_MS)
    return () => clearInterval(t)
  }, [countdowns.length])

  if (countdowns.length === 0) return null
  const shown = countdowns.length <= 2
    ? countdowns
    : [countdowns[offset % countdowns.length], countdowns[(offset + 1) % countdowns.length]]

  return (
    <>
      <button
        type="button"
        onClick={() => setShowAll(true)}
        className="flex w-full flex-wrap items-center justify-center gap-x-6 gap-y-1 bg-paper-deep/60 px-6 py-2 text-center"
        aria-label="Show all countdowns"
      >
        {shown.map((c) => (
          <span key={c.masterId} className="flex items-baseline gap-2">
            <span aria-hidden className="text-xl">{c.emoji}</span>
            <span className="text-base font-extrabold text-ink-soft">{c.label}</span>
            <span className="max-w-[38ch] truncate text-base font-bold text-ink">{c.title}</span>
          </span>
        ))}
        {countdowns.length > 2 && (
          <span className="text-sm font-bold text-ink-faint">+{countdowns.length - 2} more</span>
        )}
      </button>
      {showAll && (
        <Dialog open onClose={() => setShowAll(false)} title="Counting down">
          <div className="flex flex-col gap-3">
            {countdowns.map((c) => (
              <div key={c.masterId} className="flex items-center gap-4 rounded-2xl bg-paper-deep/50 p-4">
                <span className="text-4xl" aria-hidden>{c.emoji}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xl font-extrabold text-ink">{c.title}</div>
                  <div className="text-base font-bold text-ink-soft">{c.label}</div>
                </div>
              </div>
            ))}
          </div>
        </Dialog>
      )}
    </>
  )
}
