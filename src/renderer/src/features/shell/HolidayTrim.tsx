import type { CSSProperties } from 'react'
import { decorationsForDisplay, type DecorationSetting, type Decorations } from '@shared/decorations'
import { useNow } from '../../lib/useNow'

/** One hex per holiday, tinted per layer — an accent does not need a palette. */
function tint(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16)
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`
}

const HEM_HEIGHT_PX = 10

/**
 * The holiday trim: a scalloped garland above the header and a mirrored one under
 * the last row, with the holiday's motif hung at each end.
 *
 * Two strips in the column, not a frame over the content. That is the whole
 * design: the decoration reserves its own height, so nothing is drawn on top of a
 * calendar cell, no view has to know it is being dressed, and the pattern cannot
 * end up denser on a narrow display than on a wide one — the complaint about the
 * emoji frame this replaces, which repeated a fixed count of glyphs around all
 * four edges at 45% opacity, over the calendar.
 *
 * The strips are mirrored so the holiday reads as framing the screen rather than
 * as a bar across the top of it. Both disappear the day the window closes, and
 * each reads the clock itself so midnight is not a special case.
 */
export function HolidayTrim({ display }: { display: DecorationSetting | undefined }) {
  const now = useNow()
  const decorations = display
    ? decorationsForDisplay(display, now.toISODate() ?? '1970-01-01')
    : null
  if (!decorations) return null
  return (
    <>
      <TrimStrip decorations={decorations} edge="top" />
      <TrimStrip decorations={decorations} edge="bottom" />
    </>
  )
}

function TrimStrip({ decorations, edge }: { decorations: Decorations; edge: 'top' | 'bottom' }) {
  const { id, motif, accent } = decorations
  const top = edge === 'top'
  // The hem hangs off the inner edge of the strip: half-circles bulging away from
  // the screen edge, which is what makes it read as a garland rather than a rule.
  const hem: CSSProperties = {
    backgroundImage: `radial-gradient(circle at 50% ${top ? '0%' : '100%'}, ${tint(accent, 0.34)} 0 55%, transparent 56%)`,
    backgroundSize: `${HEM_HEIGHT_PX * 2}px ${HEM_HEIGHT_PX}px`,
    backgroundRepeat: 'repeat-x',
    ...(top ? { bottom: 0 } : { top: 0 })
  }
  return (
    <div
      aria-hidden
      data-holiday-trim={`${id}-${edge}`}
      className="pointer-events-none relative flex shrink-0 items-center justify-between px-4 select-none h-8 min-[1500px]:h-9"
      style={{
        background: `linear-gradient(to ${top ? 'bottom' : 'top'}, ${tint(accent, 0.15)}, transparent)`
      }}
    >
      <span className="text-base leading-none opacity-80">{motif}</span>
      <span className="text-base leading-none opacity-80">{motif}</span>
      <div className="absolute inset-x-0" style={{ height: HEM_HEIGHT_PX, ...hem }} />
    </div>
  )
}
