import type { Decorations } from '@shared/decorations'

/**
 * The seasonal frame: the same motif repeated along all four edges of the
 * display, with a bigger one in each corner.
 *
 * It is drawn over the content and takes no taps. Counts are fixed rather than
 * measured — the strips overflow their edge and are clipped, so a wide display
 * gets more of the pattern and a narrow one gets less, and nothing has to be
 * re-measured when the window changes.
 */
export function HolidayBorder({ decorations }: { decorations: Decorations | null }) {
  if (!decorations) return null
  const { frame, corner, accent } = decorations
  const across = (count: number, key: string) =>
    Array.from({ length: count }, (_, i) => <span key={`${key}${i}`}>{frame}</span>)
  return (
    <div
      aria-hidden
      data-holiday-frame={decorations.id}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden select-none"
      style={{ color: accent }}
    >
      <div className="absolute inset-x-0 top-0 flex justify-around overflow-hidden text-lg leading-none opacity-45">
        {across(32, 't')}
      </div>
      <div className="absolute inset-x-0 bottom-0 flex justify-around overflow-hidden text-lg leading-none opacity-45">
        {across(32, 'b')}
      </div>
      <div className="absolute inset-y-0 left-0 flex flex-col justify-around overflow-hidden text-lg leading-none opacity-45">
        {across(16, 'l')}
      </div>
      <div className="absolute inset-y-0 right-0 flex flex-col justify-around overflow-hidden text-lg leading-none opacity-45">
        {across(16, 'r')}
      </div>
      <span className="absolute top-0 left-0 text-2xl leading-none opacity-70">{corner}</span>
      <span className="absolute top-0 right-0 text-2xl leading-none opacity-70">{corner}</span>
      <span className="absolute bottom-0 left-0 text-2xl leading-none opacity-70">{corner}</span>
      <span className="absolute right-0 bottom-0 text-2xl leading-none opacity-70">{corner}</span>
    </div>
  )
}
