import { describe, expect, it } from 'vitest'
import {
  addStroke,
  clearBoard,
  EMPTY_WHITEBOARD,
  PEN_COLORS,
  PEN_SIZES,
  redo,
  simplifyPoints,
  undo,
  type WhiteboardStroke
} from '../../src/shared/whiteboard'

const stroke = (x: number, color = '#34302a'): WhiteboardStroke => ({
  tool: 'pen',
  color,
  size: PEN_SIZES[1],
  points: [{ x, y: 0.5 }]
})

describe('whiteboard strokes', () => {
  it('adds strokes in drawing order', () => {
    const state = addStroke(addStroke(EMPTY_WHITEBOARD, stroke(0.1)), stroke(0.2))
    expect(state.strokes.map((s) => s.points[0].x)).toEqual([0.1, 0.2])
    expect(state.undone).toEqual([])
  })

  it('ignores a stroke with no points', () => {
    const empty: WhiteboardStroke = { tool: 'pen', color: '#000', size: 0.01, points: [] }
    expect(addStroke(EMPTY_WHITEBOARD, empty).strokes).toEqual([])
  })

  it('undo then redo walks the same path back', () => {
    const drawn = addStroke(addStroke(EMPTY_WHITEBOARD, stroke(0.1)), stroke(0.2))
    const undone = undo(drawn)
    expect(undone.strokes).toHaveLength(1)
    expect(undone.undone).toHaveLength(1)
    expect(redo(undone).strokes).toHaveLength(2)
  })

  it('drawing after an undo forks the history rather than keeping a branch', () => {
    const drawn = addStroke(addStroke(EMPTY_WHITEBOARD, stroke(0.1)), stroke(0.2))
    const forked = addStroke(undo(drawn), stroke(0.3))
    expect(forked.strokes.map((s) => s.points[0].x)).toEqual([0.1, 0.3])
    expect(forked.undone).toEqual([])
  })

  it('undo and redo are no-ops at the ends', () => {
    expect(undo(EMPTY_WHITEBOARD)).toEqual(EMPTY_WHITEBOARD)
    expect(redo(EMPTY_WHITEBOARD)).toEqual(EMPTY_WHITEBOARD)
  })

  it('clearing forgets everything, including the redo stack', () => {
    const drawn = undo(addStroke(addStroke(EMPTY_WHITEBOARD, stroke(0.1)), stroke(0.2)))
    expect(clearBoard()).toEqual({ strokes: [], undone: [] })
    expect(drawn.strokes).toHaveLength(1) // the input is not mutated
  })

  it('keeps a palette and three pen sizes', () => {
    expect(PEN_COLORS.length).toBeGreaterThanOrEqual(5)
    expect(new Set(PEN_COLORS).size).toBe(PEN_COLORS.length)
    expect(PEN_SIZES).toHaveLength(3)
    expect([...PEN_SIZES].sort((a, b) => a - b)).toEqual([...PEN_SIZES])
  })
})

describe('simplifyPoints', () => {
  it('drops points the pen barely moved past', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 0.0005, y: 0 },
      { x: 0.01, y: 0 },
      { x: 0.0105, y: 0 },
      { x: 0.02, y: 0 }
    ]
    expect(simplifyPoints(points).map((p) => p.x)).toEqual([0, 0.01, 0.02])
  })

  it('keeps a single point, so a tap still draws a dot', () => {
    expect(simplifyPoints([{ x: 0.4, y: 0.6 }])).toHaveLength(1)
    expect(simplifyPoints([])).toEqual([])
  })
})
