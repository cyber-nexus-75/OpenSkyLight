import type { SettingsService } from './settingsService'
import type { BroadcastFn } from '../ipc/bus'

const KEY = 'wallnote.v1'

export interface Wallnote {
  text: string
  updatedAt: string | null
}

/**
 * The wall's shared note — one text blob every surface shows. The module owns
 * the `wallnote.v1` raw key and its parse/fallback semantics; the router
 * handlers used to carry them inline next to four other blob formats.
 */
export function createWallnoteService(deps: {
  settings: SettingsService
  broadcast: BroadcastFn
}) {
  const { settings, broadcast } = deps

  function get(): Wallnote {
    const raw = settings.getRaw(KEY)
    if (!raw) return { text: '', updatedAt: null }
    try {
      return JSON.parse(raw) as { text: string; updatedAt: string }
    } catch {
      return { text: '', updatedAt: null }
    }
  }

  function set(text: string): { text: string; updatedAt: string } {
    const updatedAt = new Date().toISOString()
    settings.setRaw(KEY, JSON.stringify({ text, updatedAt }))
    broadcast('push:wallnoteChanged', { text, updatedAt })
    return { text, updatedAt }
  }

  return { get, set }
}

export type WallnoteService = ReturnType<typeof createWallnoteService>
