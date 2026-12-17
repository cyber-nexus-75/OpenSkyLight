import { useState } from 'react'
import { PEN_COLORS, PEN_SIZES } from '@shared/whiteboard'
import { useWhiteboard } from '../../stores/whiteboardStore'
import { Dialog } from '../../components/ui'
import { WhiteboardCanvas } from './WhiteboardCanvas'

/**
 * The whiteboard, full screen: colours, three pen sizes, an eraser, undo and
 * clear. Deliberately dumb — there is nothing to save, nothing to share and
 * nothing to lose, which is what makes it usable by a five-year-old.
 */
export function WhiteboardSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { strokes, undone, undo, redo, clear } = useWhiteboard()
  const [color, setColor] = useState<string>(PEN_COLORS[0])
  const [size, setSize] = useState<number>(PEN_SIZES[1])
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen')

  if (!open) return null
  const pen = { tool, color, size: tool === 'eraser' ? PEN_SIZES[2] : size }

  return (
    <Dialog open onClose={onClose} title="Whiteboard">
      <div className="flex flex-col gap-4">
        <div className="relative h-[52vh] overflow-hidden rounded-card bg-card ring-1 ring-line">
          <WhiteboardCanvas interactive pen={pen} className="h-full w-full touch-none" />
          {strokes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xl font-bold text-ink-faint">
              Draw something
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {PEN_COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={`${swatch} pen`}
              onClick={() => {
                setColor(swatch)
                setTool('pen')
              }}
              className={`pressable h-11 w-11 rounded-full ring-offset-2 ring-offset-paper ${
                tool === 'pen' && color === swatch ? 'ring-4 ring-ink' : 'ring-1 ring-line'
              }`}
              style={{ backgroundColor: swatch }}
            />
          ))}
          <span className="mx-1 h-8 w-px bg-line" aria-hidden />
          {PEN_SIZES.map((width, i) => (
            <button
              key={width}
              type="button"
              aria-label={`Pen size ${i + 1}`}
              onClick={() => {
                setSize(width)
                setTool('pen')
              }}
              className={`pressable flex h-11 w-11 items-center justify-center rounded-full ${
                tool === 'pen' && size === width ? 'bg-ink' : 'bg-paper-deep'
              }`}
            >
              <span
                className="rounded-full"
                style={{
                  width: 6 + i * 6,
                  height: 6 + i * 6,
                  backgroundColor: tool === 'pen' && size === width ? 'var(--color-paper)' : 'var(--color-ink-soft)'
                }}
              />
            </button>
          ))}
          <span className="mx-1 h-8 w-px bg-line" aria-hidden />
          <button
            type="button"
            onClick={() => setTool(tool === 'eraser' ? 'pen' : 'eraser')}
            className={`pressable min-h-11 rounded-full px-4 text-base font-extrabold ${
              tool === 'eraser' ? 'bg-ink text-paper' : 'bg-paper-deep text-ink-soft'
            }`}
          >
            Eraser
          </button>
          <button
            type="button"
            onClick={undo}
            disabled={strokes.length === 0}
            className="pressable min-h-11 rounded-full bg-paper-deep px-4 text-base font-extrabold text-ink-soft disabled:opacity-40"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={undone.length === 0}
            className="pressable min-h-11 rounded-full bg-paper-deep px-4 text-base font-extrabold text-ink-soft disabled:opacity-40"
          >
            Redo
          </button>
          <button
            type="button"
            onClick={clear}
            disabled={strokes.length === 0}
            className="pressable min-h-11 rounded-full bg-ember/10 px-4 text-base font-extrabold text-ember-deep disabled:opacity-40"
          >
            Clear
          </button>
        </div>
      </div>
    </Dialog>
  )
}
