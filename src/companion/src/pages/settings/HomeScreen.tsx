import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { HomeTile, HomeTileConfig, HomeTileType } from '@shared/types'
import {
  HOME_TILE_TYPES,
  placeTile,
  resizeTile,
  sanitizeLayout,
  sizeFor,
  sizePresetOf,
  TILE_CATALOG,
  TILE_SIZE_PRESETS,
  TILE_SPECS
} from '@shared/home'
import { PRESET_FEEDS } from '@shared/rss'
import { uuidv7 } from '@shared/uuid'
import { rpc } from '../../api/client'
import { useLists, useSettings, useSettingsPatch } from '../../api/hooks'
import { Card, ChipRow, EmptyNote, GhostButton, PrimaryButton, SectionLabel, TextInput } from '../../components/ui'

/**
 * The wall's front page, from the sofa.
 *
 * The display's own editor drags tiles around a 12×6 grid with a finger on the
 * glass. A phone has no such grid, so this one edits the same `homeLayout`
 * through the same shared math: tiles are listed in reading order, each one
 * offered the four size presets, and placement is `placeTile`/`resizeTile` —
 * the functions the wall's add sheet uses — so a layout saved here is always a
 * layout the wall can draw. Every change writes through `settings:set`.
 */
export function HomeScreenCard() {
  const { data: settings } = useSettings()
  const patch = useSettingsPatch()
  const [adding, setAdding] = useState(false)
  const [picking, setPicking] = useState<HomeTileType | null>(null)
  const [note, setNote] = useState<string | null>(null)
  if (!settings) return null

  const layout = sanitizeLayout(settings.homeLayout)
  const ordered = [...layout].sort((a, b) => a.y - b.y || a.x - b.x)

  const save = (next: HomeTile[]): void => {
    setNote(null)
    patch.mutate({ homeLayout: sanitizeLayout(next) })
  }

  const place = (type: HomeTileType, config?: HomeTileConfig): void => {
    const next = placeTile(layout, type, uuidv7(), config)
    setPicking(null)
    if (!next) {
      setNote('No room on the home screen — remove or shrink a tile first.')
      return
    }
    setAdding(false)
    save(next)
  }

  const remove = (tile: HomeTile): void => save(layout.filter((t) => t.id !== tile.id))

  const resize = (tile: HomeTile, preset: (typeof TILE_SIZE_PRESETS)[number]['value']): void => {
    const size = sizeFor(tile.type, preset)
    if (size.w === tile.w && size.h === tile.h) return // already this size
    const next = resizeTile(layout, tile.id, preset)
    if (next === layout) {
      const words = TILE_SIZE_PRESETS.find((p) => p.value === preset)?.label ?? preset
      setNote(`No room for a ${words.toLowerCase()} ${TILE_CATALOG[tile.type].label.toLowerCase()} — remove a tile first.`)
      return
    }
    save(next)
  }

  return (
    <Card>
      <SectionLabel>Home screen</SectionLabel>
      <p className="mb-3 text-sm font-semibold text-ink-faint">
        The tiles on the display's front page. Sizes and places are chosen for you — the wall keeps the
        drag-and-drop grid.
      </p>

      <div className="flex flex-col gap-2">
        {ordered.length === 0 && <EmptyNote>The home screen has no tiles — add one below.</EmptyNote>}
        {ordered.map((tile) => {
          const meta = TILE_CATALOG[tile.type]
          const preset = sizePresetOf(tile)
          return (
            <div key={tile.id} className="rounded-2xl bg-paper-deep/50 p-3">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-extrabold">{meta.label}</span>
                  <span className="block text-sm font-semibold text-ink-faint">
                    {preset ? TILE_SIZE_PRESETS.find((p) => p.value === preset)?.label : `${tile.w} × ${tile.h}`}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${meta.label} from the home screen`}
                  onClick={() => remove(tile)}
                  className="pressable flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-extrabold text-ink-faint"
                >
                  ×
                </button>
              </div>
              <div className="mt-2">
                <ChipRow value={preset} onChange={(next) => next && resize(tile, next)} options={TILE_SIZE_PRESETS} />
              </div>
            </div>
          )
        })}
      </div>

      {picking ? (
        <ConfigPicker type={picking} onPick={(config) => place(picking, config)} onCancel={() => setPicking(null)} />
      ) : adding ? (
        <div className="mt-3 flex flex-col gap-2">
          {HOME_TILE_TYPES.map((type) => {
            const spec = TILE_SPECS[type]
            const placed = !spec.allowMultiple && layout.some((t) => t.type === type)
            return (
              <button
                key={type}
                type="button"
                disabled={placed}
                onClick={() =>
                  spec.configKeys.length > 0 ? setPicking(type) : place(type)
                }
                className="pressable rounded-2xl bg-paper-deep/50 p-3 text-left disabled:opacity-40"
              >
                <span className="block text-base font-extrabold">{TILE_CATALOG[type].label}</span>
                <span className="block text-sm font-semibold text-ink-faint">
                  {placed ? 'Already on the home screen' : TILE_CATALOG[type].description}
                </span>
              </button>
            )
          })}
          <GhostButton onClick={() => setAdding(false)}>Close</GhostButton>
        </div>
      ) : (
        <div className="mt-3">
          <GhostButton
            onClick={() => {
              setNote(null)
              setAdding(true)
            }}
          >
            Add a tile
          </GhostButton>
        </div>
      )}

      {note && <p className="mt-2 text-sm font-bold text-ember-deep">{note}</p>}
    </Card>
  )
}

/** The one thing a tile needs before it can be placed: which list, which feed,
 * which camera, or the BirdNET-Go address. Nothing else carries config. */
function ConfigPicker({
  type,
  onPick,
  onCancel
}: {
  type: HomeTileType
  onPick: (config: HomeTileConfig) => void
  onCancel: () => void
}) {
  const key = TILE_SPECS[type].configKeys[0]
  const { data: lists = [] } = useLists()
  const { data: cameras = [] } = useQuery({
    queryKey: ['cameras'],
    queryFn: () => rpc('camera:list', undefined)
  })
  const [url, setUrl] = useState('')

  return (
    <div className="mt-3 flex flex-col gap-2">
      <SectionLabel>{keyLabel(key)}</SectionLabel>

      {key === 'listId' &&
        (lists.length === 0 ? (
          <EmptyNote>No lists yet — make one on the Lists tab first.</EmptyNote>
        ) : (
          lists.map((list) => (
            <button
              key={list.id}
              type="button"
              onClick={() => onPick({ listId: list.id })}
              className="pressable flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-3 text-left"
            >
              <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: list.color }} />
              <span className="text-base font-extrabold">{list.name}</span>
            </button>
          ))
        ))}

      {key === 'feedId' &&
        PRESET_FEEDS.map((feed) => (
          <button
            key={feed.id}
            type="button"
            onClick={() => onPick({ feedId: feed.id })}
            className="pressable rounded-2xl bg-paper-deep/50 p-3 text-left text-base font-extrabold"
          >
            {feed.label}
          </button>
        ))}

      {key === 'cameraId' &&
        (cameras.length === 0 ? (
          <EmptyNote>No cameras yet — add one on the wall, or under Cameras.</EmptyNote>
        ) : (
          cameras.map((camera) => (
            <button
              key={camera.id}
              type="button"
              onClick={() => onPick({ cameraId: camera.id })}
              className="pressable rounded-2xl bg-paper-deep/50 p-3 text-left text-base font-extrabold"
            >
              {camera.name}
            </button>
          ))
        ))}

      {key === 'birdnetUrl' && (
        <div className="flex flex-col gap-2">
          <TextInput value={url} onChange={setUrl} placeholder="http://192.168.0.208:8080" inputMode="text" />
          <PrimaryButton onClick={() => onPick({ birdnetUrl: url.trim() })} disabled={!/^https?:\/\/.+/i.test(url.trim())}>
            Add the Birds tile
          </PrimaryButton>
        </div>
      )}

      <GhostButton onClick={onCancel}>Cancel</GhostButton>
    </div>
  )
}

function keyLabel(key: keyof HomeTileConfig): string {
  switch (key) {
    case 'listId':
      return 'Which list?'
    case 'feedId':
      return 'Which news feed?'
    case 'cameraId':
      return 'Which camera?'
    default:
      return 'BirdNET-Go address'
  }
}
