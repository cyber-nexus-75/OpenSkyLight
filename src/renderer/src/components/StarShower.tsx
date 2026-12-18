import type { CSSProperties } from 'react'
import { create } from 'zustand'

/**
 * Stars that fall from the thing you just tapped.
 *
 * A chore is checked off by a child who cannot read the toast that says so, so
 * the reward is drawn where the finger is: a handful of stars that scatter and
 * fall, then clean themselves up. The store holds the particles and the overlay
 * draws them, which means any surface can fire one without owning an animation
 * of its own.
 */

interface Star {
  id: number
  /** where it starts, in page coordinates */
  x: number
  y: number
  /** how far it drifts while falling */
  dx: number
  dy: number
  rot: number
  size: number
  delay: number
  color: string
}

interface StarShowerState {
  stars: Star[]
  burst: (x: number, y: number, count?: number) => void
}

/** Must outlast the CSS animation plus the longest delay. */
const LIFETIME_MS = 1800

const COLORS = ['#FFB224', '#F76B15', '#E5484D', '#FFC53D', '#F5A623']

let nextId = 1

export const useStarShower = create<StarShowerState>((set) => ({
  stars: [],
  burst: (x, y, count = 10) => {
    const stars: Star[] = Array.from({ length: count }, () => ({
      id: nextId++,
      x,
      y,
      dx: Math.round((Math.random() - 0.5) * 190),
      dy: Math.round(90 + Math.random() * 190),
      rot: Math.round((Math.random() - 0.5) * 720),
      size: 14 + Math.round(Math.random() * 16),
      delay: Math.round(Math.random() * 140),
      color: COLORS[Math.floor(Math.random() * COLORS.length)]
    }))
    set((state) => ({ stars: [...state.stars, ...stars] }))
    const gone = new Set(stars.map((star) => star.id))
    setTimeout(() => {
      set((state) => ({ stars: state.stars.filter((star) => !gone.has(star.id)) }))
    }, LIFETIME_MS)
  }
}))

/** Stars from the middle of an element — one line at every call site. */
export function burstFromElement(element: Element, count?: number): void {
  const rect = element.getBoundingClientRect()
  useStarShower.getState().burst(rect.left + rect.width / 2, rect.top + rect.height / 2, count)
}

/** How many stars a chore is worth: its own value, plus a floor so a one-star
 * chore still feels like something happened. */
export function starsForChore(starsValue: number): number {
  return Math.min(18, 6 + Math.max(0, starsValue) * 3)
}

export function StarShower() {
  // subscribing to the array is enough; each burst replaces it
  const stars = useStarShower((state) => state.stars)
  if (stars.length === 0) return null
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[70] overflow-hidden">
      {stars.map((star) => (
        <span
          key={star.id}
          className="animate-star-fall absolute leading-none font-extrabold"
          style={
            {
              left: star.x,
              top: star.y,
              fontSize: star.size,
              color: star.color,
              animationDelay: `${star.delay}ms`,
              '--dx': `${star.dx}px`,
              '--dy': `${star.dy}px`,
              '--rot': `${star.rot}deg`
            } as CSSProperties
          }
        >
          ★
        </span>
      ))}
    </div>
  )
}
