import type { HomeTile, HomeTileConfig, HomeTileType } from './types'

/**
 * Pure grid math for the customizable home screen. Shared by the renderer
 * (drag/resize validation) and the tests; no DOM, no Electron.
 */

export const HOME_COLS = 12
export const HOME_ROWS = 6

export interface TileSpec {
  minW: number
  minH: number
  defaultW: number
  defaultH: number
  allowMultiple: boolean
  /** The only config keys this tile type may carry — the single source of
   * truth that sanitizeLayout enforces (per-type, so a list tile can never
   * smuggle a cameraId, and forgetting a key here fails visibly in tests). */
  configKeys: (keyof HomeTileConfig)[]
}

export const TILE_SPECS: Record<HomeTileType, TileSpec> = {
  todayEvents: { minW: 3, minH: 3, defaultW: 4, defaultH: 6, allowMultiple: false, configKeys: [] },
  weekAgenda: { minW: 4, minH: 3, defaultW: 5, defaultH: 4, allowMultiple: false, configKeys: [] },
  weather: { minW: 2, minH: 2, defaultW: 3, defaultH: 2, allowMultiple: false, configKeys: [] },
  choresProgress: { minW: 3, minH: 2, defaultW: 4, defaultH: 4, allowMultiple: false, configKeys: [] },
  starBalances: { minW: 2, minH: 2, defaultW: 2, defaultH: 2, allowMultiple: false, configKeys: [] },
  list: { minW: 2, minH: 3, defaultW: 3, defaultH: 4, allowMultiple: true, configKeys: ['listId'] },
  meals: { minW: 2, minH: 2, defaultW: 3, defaultH: 2, allowMultiple: false, configKeys: [] },
  clock: { minW: 2, minH: 2, defaultW: 2, defaultH: 2, allowMultiple: false, configKeys: [] },
  photo: { minW: 2, minH: 2, defaultW: 3, defaultH: 4, allowMultiple: true, configKeys: [] },
  news: { minW: 3, minH: 2, defaultW: 4, defaultH: 3, allowMultiple: true, configKeys: ['feedId'] },
  camera: { minW: 3, minH: 2, defaultW: 4, defaultH: 3, allowMultiple: true, configKeys: ['cameraId', 'cameraMode'] },
  birdnet: { minW: 3, minH: 2, defaultW: 4, defaultH: 4, allowMultiple: true, configKeys: ['birdnetUrl'] },
  timer: { minW: 3, minH: 2, defaultW: 4, defaultH: 3, allowMultiple: false, configKeys: [] },
  birthdays: { minW: 2, minH: 2, defaultW: 3, defaultH: 2, allowMultiple: false, configKeys: [] },
  wallnote: { minW: 2, minH: 2, defaultW: 4, defaultH: 2, allowMultiple: false, configKeys: [] },
  whiteboard: { minW: 2, minH: 2, defaultW: 4, defaultH: 3, allowMultiple: false, configKeys: [] },
  reminders: { minW: 3, minH: 2, defaultW: 3, defaultH: 2, allowMultiple: false, configKeys: [] },
  rewards: { minW: 3, minH: 2, defaultW: 4, defaultH: 3, allowMultiple: false, configKeys: [] },
  groceries: { minW: 2, minH: 2, defaultW: 3, defaultH: 3, allowMultiple: false, configKeys: [] },
  tasks: { minW: 3, minH: 2, defaultW: 3, defaultH: 3, allowMultiple: false, configKeys: [] },
  assistant: { minW: 2, minH: 2, defaultW: 3, defaultH: 2, allowMultiple: false, configKeys: [] }
}

/** Every tile type in catalogue order. The save schema, the wall's add sheet and
 * the phone's editor all read this list, so a new tile cannot be added to
 * TILE_SPECS and then be impossible to save. */
export const HOME_TILE_TYPES = Object.keys(TILE_SPECS) as [HomeTileType, ...HomeTileType[]]

/** What a tile is called and what it shows — the identity both surfaces list.
 * The wall adds the component; the phone has nothing to draw but the words. */
export const TILE_CATALOG: Record<HomeTileType, { label: string; description: string }> = {
  todayEvents: { label: "Today's events", description: 'Everything on the calendar today' },
  weekAgenda: { label: 'This week', description: 'A compact 7-day agenda' },
  weather: { label: 'Weather', description: 'Current conditions and forecast' },
  choresProgress: { label: 'Chores progress', description: "Each person's chores for today" },
  starBalances: { label: 'Star balances', description: 'Stars earned by each child' },
  list: { label: 'List', description: 'Unchecked items from a list you pick' },
  meals: { label: 'Meals today', description: "Today's meal plan" },
  clock: { label: 'Clock', description: 'Time and date' },
  photo: { label: 'Photo', description: 'Cycling photos from your screensaver folder' },
  news: { label: 'News headlines', description: 'Top stories from a news feed you pick' },
  camera: { label: 'Camera', description: 'Live view from an IP camera (RTSP)' },
  birdnet: { label: 'Birds', description: 'Recent detections from your BirdNET-Go' },
  timer: { label: 'Timers', description: 'Countdown timers — set by tap or voice' },
  birthdays: { label: 'Birthdays', description: 'Upcoming birthdays with countdowns' },
  wallnote: { label: 'Note', description: 'A shared family whiteboard — editable here and from the phone' },
  whiteboard: { label: 'Whiteboard', description: 'A drawing surface — colours, three pen sizes, eraser, undo' },
  rewards: { label: 'Rewards', description: 'The rewards stars buy, cheapest first' },
  groceries: { label: 'Groceries', description: 'What is on the shopping list' },
  tasks: { label: 'Chores left today', description: 'Every chore still open today, across the family' },
  reminders: { label: 'Reminders', description: 'What is coming up — and a nudge when it is time' },
  assistant: { label: 'Ask the assistant', description: 'Ask the family assistant a question — tap to open the ask screen' }
}

/** Tiles the full 12x6 grid with no gaps. Clock/weather tiles are NOT placed by
 * default — the header already shows both — but stay in the Add Tile sheet.
 * The chores tile gets the large right-column slot (4x4, was 3x2): it is the
 * tile people read and tap, so it gets the room. Stars moves under Today and
 * This week narrows to pay for it. */
export const DEFAULT_HOME_LAYOUT: HomeTile[] = [
  { id: 'default-todayEvents', type: 'todayEvents', x: 0, y: 0, w: 4, h: 4 },
  { id: 'default-starBalances', type: 'starBalances', x: 0, y: 4, w: 4, h: 2 },
  { id: 'default-weekAgenda', type: 'weekAgenda', x: 4, y: 0, w: 4, h: 6 },
  { id: 'default-meals', type: 'meals', x: 8, y: 0, w: 4, h: 2 },
  { id: 'default-choresProgress', type: 'choresProgress', x: 8, y: 2, w: 4, h: 4 }
]

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

export function inBounds(r: Rect): boolean {
  return r.x >= 0 && r.y >= 0 && r.w >= 1 && r.h >= 1 && r.x + r.w <= HOME_COLS && r.y + r.h <= HOME_ROWS
}

/** Can `rect` be placed without leaving the grid or hitting another tile? */
export function canPlace(layout: HomeTile[], rect: Rect, excludeId?: string): boolean {
  if (!inBounds(rect)) return false
  return layout.every((t) => t.id === excludeId || !rectsOverlap(t, rect))
}

/** First free w×h spot scanning row-major, or null when the grid is full. */
export function findFreeSpot(layout: HomeTile[], w: number, h: number): { x: number; y: number } | null {
  for (let y = 0; y + h <= HOME_ROWS; y++) {
    for (let x = 0; x + w <= HOME_COLS; x++) {
      if (canPlace(layout, { x, y, w, h })) return { x, y }
    }
  }
  return null
}

/** The sizes the phone offers, where a finger cannot drag an edge. Each one is
 * derived from the type's spec, so a preset can never violate a minimum. */
export type TileSizePreset = 'compact' | 'normal' | 'wide' | 'tall'

export const TILE_SIZE_PRESETS: { value: TileSizePreset; label: string }[] = [
  { value: 'compact', label: 'Small' },
  { value: 'normal', label: 'Normal' },
  { value: 'wide', label: 'Wide' },
  { value: 'tall', label: 'Tall' }
]

export function sizeFor(type: HomeTileType, preset: TileSizePreset): { w: number; h: number } {
  const spec = TILE_SPECS[type]
  switch (preset) {
    case 'compact':
      return { w: spec.minW, h: spec.minH }
    case 'wide':
      return { w: Math.min(HOME_COLS, spec.defaultW + 3), h: spec.defaultH }
    case 'tall':
      return { w: spec.defaultW, h: Math.min(HOME_ROWS, spec.defaultH + 2) }
    default:
      return { w: spec.defaultW, h: spec.defaultH }
  }
}

/** Which preset a tile currently matches, or null for a hand-sized tile. */
export function sizePresetOf(tile: HomeTile): TileSizePreset | null {
  const match = TILE_SIZE_PRESETS.find((p) => {
    const { w, h } = sizeFor(tile.type, p.value)
    return w === tile.w && h === tile.h
  })
  return match ? match.value : null
}

/** Add a tile at the first spot it fits, shrinking to its minimum size if that
 * is all the grid has left. Null when the grid is full. */
export function placeTile(
  layout: HomeTile[],
  type: HomeTileType,
  id: string,
  config?: HomeTileConfig
): HomeTile[] | null {
  const spec = TILE_SPECS[type]
  const extras = config ? { config } : {}
  const roomy = findFreeSpot(layout, spec.defaultW, spec.defaultH)
  if (roomy) {
    return [...layout, { id, type, x: roomy.x, y: roomy.y, w: spec.defaultW, h: spec.defaultH, ...extras }]
  }
  const tight = findFreeSpot(layout, spec.minW, spec.minH)
  if (!tight) return null
  return [...layout, { id, type, x: tight.x, y: tight.y, w: spec.minW, h: spec.minH, ...extras }]
}

/** Resize a tile to a preset, keeping its corner when it still fits and moving
 * it to the first free spot when it does not. Returns the layout unchanged when
 * the bigger size has nowhere to go, so a tap can never lose a tile. */
export function resizeTile(layout: HomeTile[], id: string, preset: TileSizePreset): HomeTile[] {
  const tile = layout.find((t) => t.id === id)
  if (!tile) return layout
  const size = sizeFor(tile.type, preset)
  if (size.w === tile.w && size.h === tile.h) return layout
  const others = layout.filter((t) => t.id !== id)
  // its own corner while it still fits, else the first hole that does
  const spot = canPlace(others, { x: tile.x, y: tile.y, ...size })
    ? { x: tile.x, y: tile.y }
    : findFreeSpot(others, size.w, size.h)
  if (!spot) return layout
  return layout.map((t) => (t.id === id ? { ...t, ...spot, ...size } : t))
}

const TILE_TYPES = new Set<string>(Object.keys(TILE_SPECS))

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/**
 * Make any stored value safe to render: drop garbage, clamp coords, enforce
 * per-type minimum sizes, dedupe ids, and resolve overlaps deterministically.
 * Returns DEFAULT_HOME_LAYOUT when the value isn't an array at all.
 */
export function sanitizeLayout(raw: unknown): HomeTile[] {
  if (!Array.isArray(raw)) return DEFAULT_HOME_LAYOUT
  const out: HomeTile[] = []
  const seenIds = new Set<string>()

  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const t = entry as Partial<HomeTile>
    if (typeof t.type !== 'string' || !TILE_TYPES.has(t.type)) continue
    // id constraints mirror homeTileSchema — anything sanitize keeps must
    // also be SAVEABLE, or the user gets stuck unable to persist any edit
    if (typeof t.id !== 'string' || t.id.length === 0 || t.id.length > 80 || seenIds.has(t.id)) continue
    const spec = TILE_SPECS[t.type as HomeTileType]

    let w = clamp(Math.round(Number(t.w) || spec.defaultW), spec.minW, HOME_COLS)
    let h = clamp(Math.round(Number(t.h) || spec.defaultH), spec.minH, HOME_ROWS)
    let x = clamp(Math.round(Number(t.x) || 0), 0, HOME_COLS - 1)
    let y = clamp(Math.round(Number(t.y) || 0), 0, HOME_ROWS - 1)
    // shift left/up before shrinking
    x = Math.min(x, HOME_COLS - w)
    y = Math.min(y, HOME_ROWS - h)

    let rect: Rect = { x, y, w, h }
    if (!canPlace(out, rect)) {
      const spot = findFreeSpot(out, w, h) ?? findFreeSpot(out, spec.minW, spec.minH)
      if (!spot) continue // grid full — drop the tile
      const fitsDefault = canPlace(out, { ...spot, w, h })
      rect = fitsDefault ? { ...spot, w, h } : { ...spot, w: spec.minW, h: spec.minH }
    }

    seenIds.add(t.id)
    // copy only this type's declared config keys, with schema-compatible values
    let config: HomeTileConfig | undefined
    if (spec.configKeys.length > 0 && t.config && typeof t.config === 'object') {
      const rawConfig = t.config as Record<string, unknown>
      for (const key of spec.configKeys) {
        const value = rawConfig[key]
        // 200 (not 80) so a birdnet URL fits; MUST match homeTileSchema's max
        if (typeof value === 'string' && value.length >= 1 && value.length <= 200) {
          config = { ...config, [key]: value }
        }
      }
    }
    out.push({
      id: t.id,
      type: t.type as HomeTileType,
      ...rect,
      ...(config ? { config } : {})
    })
  }
  return out
}
