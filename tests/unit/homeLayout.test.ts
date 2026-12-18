import { describe, expect, it } from 'vitest'
import {
  canPlace,
  DEFAULT_HOME_LAYOUT,
  findFreeSpot,
  HOME_COLS,
  HOME_ROWS,
  HOME_TILE_TYPES,
  inBounds,
  placeTile,
  rectsOverlap,
  resizeTile,
  sanitizeLayout,
  sizeFor,
  sizePresetOf,
  TILE_CATALOG,
  TILE_SIZE_PRESETS,
  TILE_SPECS
} from '../../src/shared/home'
import { settingsPatchSchema } from '../../src/shared/ipc/schemas'
import type { HomeTile } from '../../src/shared/types'

describe('rectsOverlap / inBounds', () => {
  it('edge-touching rects do not overlap', () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 2, h: 2 }, { x: 2, y: 0, w: 2, h: 2 })).toBe(false)
    expect(rectsOverlap({ x: 0, y: 0, w: 2, h: 2 }, { x: 0, y: 2, w: 2, h: 2 })).toBe(false)
  })
  it('intersecting rects overlap', () => {
    expect(rectsOverlap({ x: 0, y: 0, w: 3, h: 3 }, { x: 2, y: 2, w: 2, h: 2 })).toBe(true)
  })
  it('bounds check', () => {
    expect(inBounds({ x: 0, y: 0, w: HOME_COLS, h: HOME_ROWS })).toBe(true)
    expect(inBounds({ x: 11, y: 0, w: 2, h: 1 })).toBe(false)
    expect(inBounds({ x: -1, y: 0, w: 2, h: 1 })).toBe(false)
    expect(inBounds({ x: 0, y: 0, w: 0, h: 1 })).toBe(false)
  })
})

describe('canPlace', () => {
  const layout: HomeTile[] = [{ id: 'a', type: 'clock', x: 0, y: 0, w: 2, h: 2 }]
  it('rejects collisions and accepts adjacency', () => {
    expect(canPlace(layout, { x: 1, y: 1, w: 2, h: 2 })).toBe(false)
    expect(canPlace(layout, { x: 2, y: 0, w: 2, h: 2 })).toBe(true)
  })
  it('excludeId lets a tile drop onto its own footprint', () => {
    expect(canPlace(layout, { x: 0, y: 0, w: 2, h: 2 }, 'a')).toBe(true)
  })
})

describe('findFreeSpot', () => {
  it('scans row-major', () => {
    const layout: HomeTile[] = [{ id: 'a', type: 'clock', x: 0, y: 0, w: 2, h: 2 }]
    expect(findFreeSpot(layout, 2, 2)).toEqual({ x: 2, y: 0 })
  })
  it('returns null on the full default layout', () => {
    expect(findFreeSpot(DEFAULT_HOME_LAYOUT, 2, 2)).toBeNull()
  })
  it('finds the hole left by a removed tile', () => {
    const layout = DEFAULT_HOME_LAYOUT.filter((t) => t.type !== 'meals')
    expect(findFreeSpot(layout, 2, 2)).toEqual({ x: 9, y: 0 })
  })
})

describe('sanitizeLayout', () => {
  it('falls back to the default layout for non-arrays', () => {
    expect(sanitizeLayout(null)).toBe(DEFAULT_HOME_LAYOUT)
    expect(sanitizeLayout('garbage')).toBe(DEFAULT_HOME_LAYOUT)
    expect(sanitizeLayout(undefined)).toBe(DEFAULT_HOME_LAYOUT)
  })
  it('passes a valid layout through unchanged', () => {
    const result = sanitizeLayout(DEFAULT_HOME_LAYOUT)
    expect(result).toEqual(DEFAULT_HOME_LAYOUT)
  })
  it('drops junk entries and unknown types', () => {
    const result = sanitizeLayout([{}, 42, 'x', { id: 'z', type: 'nonsense', x: 0, y: 0, w: 2, h: 2 }])
    expect(result).toEqual([])
  })
  it('clamps fractional and out-of-range coords', () => {
    const [tile] = sanitizeLayout([{ id: 'c', type: 'clock', x: 11.7, y: -3, w: 2.2, h: 99 }])
    expect(tile).toMatchObject({ x: 10, y: 0, w: 2, h: 6 })
    expect(inBounds(tile)).toBe(true)
  })
  it('enforces per-type minimum sizes', () => {
    const [tile] = sanitizeLayout([{ id: 'w', type: 'weekAgenda', x: 0, y: 0, w: 1, h: 1 }])
    expect(tile.w).toBeGreaterThanOrEqual(TILE_SPECS.weekAgenda.minW)
    expect(tile.h).toBeGreaterThanOrEqual(TILE_SPECS.weekAgenda.minH)
  })
  it('relocates overlapping tiles deterministically', () => {
    const result = sanitizeLayout([
      { id: 'a', type: 'clock', x: 0, y: 0, w: 2, h: 2 },
      { id: 'b', type: 'weather', x: 0, y: 0, w: 2, h: 2 }
    ])
    expect(result).toHaveLength(2)
    expect(canPlace(result.slice(0, 1), result[1], result[1].id)).toBe(true)
    expect(result[1]).toMatchObject({ x: 2, y: 0 })
  })
  it('preserves tile config (listId and feedId) through sanitization', () => {
    const result = sanitizeLayout([
      { id: 'n', type: 'news', x: 0, y: 0, w: 4, h: 3, config: { feedId: 'npr' } },
      { id: 'l', type: 'list', x: 4, y: 0, w: 3, h: 4, config: { listId: 'abc', junk: 'dropped' } }
    ])
    expect(result[0].config).toEqual({ feedId: 'npr' })
    expect(result[1].config).toEqual({ listId: 'abc' })
  })

  it('strips config keys a tile type does not declare', () => {
    const result = sanitizeLayout([
      { id: 'c', type: 'clock', x: 0, y: 0, w: 2, h: 2, config: { listId: 'abc' } },
      { id: 'n', type: 'news', x: 2, y: 0, w: 4, h: 3, config: { feedId: 'npr', cameraId: 'smuggled' } }
    ])
    expect(result[0].config).toBeUndefined()
    expect(result[1].config).toEqual({ feedId: 'npr' })
  })

  it('drops config values and ids the save schema would reject', () => {
    const result = sanitizeLayout([
      { id: 'a'.repeat(81), type: 'clock', x: 0, y: 0, w: 2, h: 2 }, // id too long → tile dropped
      { id: 'n', type: 'news', x: 0, y: 0, w: 4, h: 3, config: { feedId: '' } }, // empty value → key dropped
      { id: 'l', type: 'list', x: 4, y: 0, w: 3, h: 4, config: { listId: 'x'.repeat(201) } } // too long → key dropped
    ])
    expect(result).toHaveLength(2)
    expect(result[0].config).toBeUndefined()
    expect(result[1].config).toBeUndefined()
  })

  it('every config key declared in TILE_SPECS round-trips sanitization', () => {
    // guards the recurring "forgot to wire a new config key" bug class
    for (const [type, spec] of Object.entries(TILE_SPECS)) {
      for (const key of spec.configKeys) {
        const [tile] = sanitizeLayout([
          { id: 't', type, x: 0, y: 0, w: spec.minW, h: spec.minH, config: { [key]: 'value-123' } }
        ])
        expect(tile.config?.[key], `${type}.${key}`).toBe('value-123')
      }
    }
  })

  it('dedupes ids', () => {
    const result = sanitizeLayout([
      { id: 'a', type: 'clock', x: 0, y: 0, w: 2, h: 2 },
      { id: 'a', type: 'weather', x: 4, y: 0, w: 2, h: 2 }
    ])
    expect(result).toHaveLength(1)
  })
})

describe('DEFAULT_HOME_LAYOUT invariants', () => {
  it('has no overlaps, stays in bounds, and respects min sizes', () => {
    for (let i = 0; i < DEFAULT_HOME_LAYOUT.length; i++) {
      const tile = DEFAULT_HOME_LAYOUT[i]
      expect(inBounds(tile)).toBe(true)
      const spec = TILE_SPECS[tile.type]
      expect(tile.w).toBeGreaterThanOrEqual(spec.minW)
      expect(tile.h).toBeGreaterThanOrEqual(spec.minH)
      for (let j = i + 1; j < DEFAULT_HOME_LAYOUT.length; j++) {
        expect(rectsOverlap(tile, DEFAULT_HOME_LAYOUT[j])).toBe(false)
      }
    }
  })
  it('covers the grid completely (72 cells)', () => {
    const area = DEFAULT_HOME_LAYOUT.reduce((acc, t) => acc + t.w * t.h, 0)
    expect(area).toBe(HOME_COLS * HOME_ROWS)
  })
})

describe('the tile catalogue', () => {
  it('names every type TILE_SPECS knows, and nothing else', () => {
    expect(Object.keys(TILE_CATALOG).sort()).toEqual(Object.keys(TILE_SPECS).sort())
    expect([...HOME_TILE_TYPES].sort()).toEqual(Object.keys(TILE_SPECS).sort())
  })
  it('gives every tile a label and a description', () => {
    for (const type of HOME_TILE_TYPES) {
      expect(TILE_CATALOG[type].label.length).toBeGreaterThan(0)
      expect(TILE_CATALOG[type].description.length).toBeGreaterThan(0)
    }
  })
  it('is the enum the save schema accepts, so a drawable tile is a saveable one', () => {
    for (const type of HOME_TILE_TYPES) {
      const parsed = settingsPatchSchema.safeParse({
        patch: { homeLayout: [{ id: 'x', type, x: 0, y: 0, w: 1, h: 1 }] }
      })
      expect(parsed.success, `${type} should be saveable`).toBe(true)
    }
  })
})

describe('sizeFor / sizePresetOf', () => {
  it('never goes under a type minimum, and fits the grid', () => {
    for (const type of HOME_TILE_TYPES) {
      const spec = TILE_SPECS[type]
      for (const { value } of TILE_SIZE_PRESETS) {
        const { w, h } = sizeFor(type, value)
        expect(w).toBeGreaterThanOrEqual(spec.minW)
        expect(h).toBeGreaterThanOrEqual(spec.minH)
        expect(inBounds({ x: 0, y: 0, w, h })).toBe(true)
      }
    }
  })
  it('reports a preset that sizes back to the same tile', () => {
    // a preset that cannot grow (a tile already at the grid's height) reports as
    // the preset it already is — the invariant is the size, not the name
    for (const type of HOME_TILE_TYPES) {
      for (const { value } of TILE_SIZE_PRESETS) {
        const { w, h } = sizeFor(type, value)
        const reported = sizePresetOf({ id: 'x', type, x: 0, y: 0, w, h })
        expect(reported).not.toBeNull()
        expect(sizeFor(type, reported!)).toEqual({ w, h })
      }
    }
  })
  it('reports null for a tile sized by hand', () => {
    expect(sizePresetOf({ id: 'x', type: 'clock', x: 0, y: 0, w: 5, h: 5 })).toBeNull()
  })
})

describe('placeTile', () => {
  it('lands at the default size where the grid has room', () => {
    const layout = DEFAULT_HOME_LAYOUT.filter((t) => t.type !== 'meals')
    const next = placeTile(layout, 'meals', 'new')
    expect(next).not.toBeNull()
    const added = next![next!.length - 1]
    expect(added).toMatchObject({ id: 'new', type: 'meals', x: 9, y: 0, w: 3, h: 2 })
  })
  it('shrinks to the minimum size when only a hole that small is left', () => {
    // a 3-wide hole on the left: rewards' default 4x3 does not fit, its 3x2 does
    const layout: HomeTile[] = [{ id: 'big', type: 'whiteboard', x: 3, y: 0, w: 9, h: 6 }]
    const next = placeTile(layout, 'rewards', 'r')
    expect(next).not.toBeNull()
    const added = next![next!.length - 1]
    expect({ x: added.x, y: added.y, w: added.w, h: added.h }).toEqual({
      x: 0,
      y: 0,
      w: TILE_SPECS.rewards.minW,
      h: TILE_SPECS.rewards.minH
    })
  })
  it('returns null when the grid is full', () => {
    expect(placeTile(DEFAULT_HOME_LAYOUT, 'clock', 'c')).toBeNull()
  })
  it('keeps the config it was handed', () => {
    // two tiles' worth of hole, enough for the list tile's 3x4 default
    const layout = DEFAULT_HOME_LAYOUT.filter((t) => t.type !== 'meals' && t.type !== 'choresProgress')
    const next = placeTile(layout, 'list', 'l', { listId: 'abc' })
    expect(next![next!.length - 1]).toMatchObject({ id: 'l', type: 'list', x: 9, y: 0, w: 3, h: 4 })
    expect(next![next!.length - 1].config).toEqual({ listId: 'abc' })
  })
})

describe('resizeTile', () => {
  it('keeps its corner when the new size still fits', () => {
    const layout = DEFAULT_HOME_LAYOUT.filter((t) => t.type === 'todayEvents')
    const next = resizeTile(layout, 'default-todayEvents', 'compact')
    expect(next[0]).toMatchObject({ x: 0, y: 0, w: TILE_SPECS.todayEvents.minW, h: TILE_SPECS.todayEvents.minH })
  })
  it('moves to a free spot when its own corner is blocked', () => {
    // a photo below the tile blocks growing in place; the same size fits further right
    const layout: HomeTile[] = [
      { id: 'a', type: 'photo', x: 0, y: 0, w: 2, h: 2 },
      { id: 'wall', type: 'whiteboard', x: 0, y: 2, w: 4, h: 2 }
    ]
    const next = resizeTile(layout, 'a', 'normal')
    const a = next.find((t) => t.id === 'a')!
    expect(a).toMatchObject({ id: 'a', type: 'photo', x: 4, y: 0, w: 3, h: 4 })
    expect(next.every((t) => t.id === 'a' || !rectsOverlap(t, a))).toBe(true)
  })
  it('returns the layout untouched when the bigger size has nowhere to go', () => {
    const layout: HomeTile[] = [{ id: 'a', type: 'clock', x: 0, y: 0, w: 2, h: 2 }]
    expect(resizeTile(layout, 'a', 'compact')).toBe(layout)
    // the default layout fills the grid, so nothing can grow
    expect(resizeTile(DEFAULT_HOME_LAYOUT, 'default-meals', 'wide')).toBe(DEFAULT_HOME_LAYOUT)
  })
  it('ignores an unknown id', () => {
    expect(resizeTile(DEFAULT_HOME_LAYOUT, 'nope', 'wide')).toBe(DEFAULT_HOME_LAYOUT)
  })
})
