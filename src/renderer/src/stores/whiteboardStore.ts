import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  addStroke,
  clearBoard,
  EMPTY_WHITEBOARD,
  redo,
  undo,
  type WhiteboardState,
  type WhiteboardStroke
} from '@shared/whiteboard'

/**
 * The board lives on the display, so a doodle outlives a reload — a kid who
 * draws a birthday sign at breakfast should still find it at dinner.
 */
interface WhiteboardStore extends WhiteboardState {
  draw(stroke: WhiteboardStroke): void
  undo(): void
  redo(): void
  clear(): void
}

export const useWhiteboard = create<WhiteboardStore>()(
  persist(
    (set) => ({
      ...EMPTY_WHITEBOARD,
      draw: (stroke) => set((s) => addStroke(s, stroke)),
      undo: () => set((s) => undo(s)),
      redo: () => set((s) => redo(s)),
      clear: () => set(() => clearBoard())
    }),
    { name: 'osl-whiteboard' }
  )
)
