/**
 * Whiteboard: the doodle surface, as data.
 *
 * Points are stored in 0..1 space rather than pixels, so the same drawing looks
 * right on a 10" panel and a 27" one, and survives a window resize. Undo is a
 * stack of strokes with one redo slot-history beside it; nothing here knows
 * about canvases, which is what makes it testable.
 */

export type WhiteboardToolKind = 'pen' | 'eraser'

export interface WhiteboardPoint {
  /** 0..1 across the board */
  x: number
  /** 0..1 down the board */
  y: number
}

export interface WhiteboardStroke {
  tool: WhiteboardToolKind
  /** ignored for the eraser */
  color: string
  /** stroke width as a fraction of the board's short side */
  size: number
  points: WhiteboardPoint[]
}

export interface WhiteboardState {
  strokes: WhiteboardStroke[]
  /** strokes taken off the end by undo, newest last */
  undone: WhiteboardStroke[]
}

export const EMPTY_WHITEBOARD: WhiteboardState = { strokes: [], undone: [] }

/** Crayon-box palette: distinct on paper and on the dark palette. */
export const PEN_COLORS = ['#34302a', '#d95b3a', '#2f7ad1', '#3d9a5c', '#b8801f', '#8b5cf6'] as const

/** Three pen sizes, as fractions of the board's short side. */
export const PEN_SIZES = [0.004, 0.009, 0.018] as const

/** A stroke has to move to be drawable: a tap alone is a dot of one point. */
export function addStroke(state: WhiteboardState, stroke: WhiteboardStroke): WhiteboardState {
  if (stroke.points.length === 0) return state
  // drawing after an undo forks the history, as every editor does
  return { strokes: [...state.strokes, stroke], undone: [] }
}

export function undo(state: WhiteboardState): WhiteboardState {
  if (state.strokes.length === 0) return state
  const strokes = state.strokes.slice(0, -1)
  return { strokes, undone: [...state.undone, state.strokes[state.strokes.length - 1]] }
}

export function redo(state: WhiteboardState): WhiteboardState {
  if (state.undone.length === 0) return state
  const undone = state.undone.slice(0, -1)
  return { strokes: [...state.strokes, state.undone[state.undone.length - 1]], undone }
}

export function clearBoard(): WhiteboardState {
  return EMPTY_WHITEBOARD
}

/**
 * Drops points closer together than a hair's width: pointer moves arrive at
 * 60–120 Hz, and keeping every one makes a long doodle expensive to redraw and
 * to persist.
 */
export function simplifyPoints(points: WhiteboardPoint[], minDistance = 0.002): WhiteboardPoint[] {
  const out: WhiteboardPoint[] = []
  for (const point of points) {
    const last = out[out.length - 1]
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= minDistance) out.push(point)
  }
  return out
}
