import { readFileSync } from 'node:fs'
import { mkdirSync, readdirSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { safeStorage } from 'electron'
import { DateTime } from 'luxon'
import type { SettingsService } from './settingsService'
import { AppError, invalid } from './errors'
import { isoUtc } from '@shared/dates'

/**
 * Screensaver photos can also come from an Immich server. Main pulls
 * preview-size thumbnails of the newest photos into a local cache dir on the
 * same slow cadence as the WebDAV pull, so the screensaver never streams from
 * the network. The cache is a separate directory from the WebDAV one; the
 * kiosk merges both into the rotation.
 *
 * The API key lives in raw settings keys (never part of AppSettings, so it
 * never crosses to the renderer) and is safeStorage-encrypted, exactly like
 * the WebDAV password. Photos only: videos stay on Immich (a preview thumbnail
 * of a video is a still, and pulling originals would fill the wall's disk).
 */

const KEY_URL = 'screensaver.immich.url'
const KEY_API_KEY_ENC = 'screensaver.immich.apiKeyEnc'
const KEY_LAST_SYNC = 'screensaver.immich.lastSync'

/** How many of the newest photos one pull asks Immich for. */
const PULL_LIMIT = 200

/** Immich asset ids are UUIDs; anything else from a hostile server is refused. */
const ASSET_ID = /^[0-9a-fA-F-]{8,64}$/

export interface ImmichStatus {
  configured: boolean
  url: string | null
  lastSyncedAt: string | null
  /** photos currently in the local pull cache */
  cachedCount: number
  lastError: string | null
}

function encryptSecret(plain: string): string {
  const available = (() => {
    try {
      return safeStorage?.isEncryptionAvailable() ?? false
    } catch {
      return false
    }
  })()
  const buf = available ? safeStorage.encryptString(plain) : Buffer.from(`plain:${plain}`, 'utf8')
  return buf.toString('base64')
}

function decryptSecret(b64: string): string {
  const buf = Buffer.from(b64, 'base64')
  const asString = buf.toString('utf8')
  if (asString.startsWith('plain:')) return asString.slice(6)
  return safeStorage.decryptString(buf)
}

/**
 * Raw transport: full URL in, Response out. `fetch` in production, a stub in
 * tests. The service adds the API key header itself (around the transport), so
 * a stub can verify the key exactly like the server would.
 */
export type ImmichTransport = (url: string, init?: RequestInit) => Promise<Response>

/** Path-based fetch bound to one server; the API key header is added here. */
export type ImmichFetch = (path: string, init?: RequestInit) => Promise<Response>

function authed(transport: ImmichTransport, baseUrl: string, apiKey: string): ImmichFetch {
  return async (path, init) => {
    const headers = new Headers(init?.headers)
    headers.set('x-api-key', apiKey)
    return transport(`${baseUrl}${path}`, { ...init, headers })
  }
}

interface RemoteAsset {
  id: string
  /** changes when the asset changes; '' when the server does not say */
  etag: string
}

/**
 * The newest photos the key can see: POST /api/search/metadata, images only,
 * archived out. Defensive about the response shape — a proxy or an older
 * server may wrap it differently, and a malformed item is skipped, not fatal.
 */
export async function immichListPhotos(fn: ImmichFetch, limit: number = PULL_LIMIT): Promise<RemoteAsset[]> {
  const res = await fn('/api/search/metadata', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ page: 1, size: limit, order: 'desc' })
  })
  if (res.status === 401 || res.status === 403) throw new AppError('IMMICH_AUTH', 'Immich rejected the API key')
  if (!res.ok) throw new AppError('IMMICH_ERROR', `Immich returned HTTP ${res.status}`)
  const doc = (await res.json()) as { assets?: { items?: unknown } }
  const items = Array.isArray(doc.assets?.items) ? (doc.assets.items as unknown[]) : []
  const out: RemoteAsset[] = []
  for (const item of items) {
    const a = item as Record<string, unknown>
    if (typeof a?.id !== 'string' || !ASSET_ID.test(a.id)) continue
    if (a.type !== 'IMAGE') continue
    if (a.isArchived === true) continue
    const etag = typeof a.updatedAt === 'string' ? a.updatedAt : ''
    out.push({ id: a.id, etag })
  }
  return out
}

export function createImmichService(deps: {
  settings: SettingsService
  /** local pull cache; the screensaver serves from here */
  cacheDir: string
}) {
  const { settings, cacheDir } = deps
  mkdirSync(cacheDir, { recursive: true })
  let lastError: string | null = null

  function credentials(): { url: string; apiKey: string } | null {
    const url = settings.getRaw(KEY_URL)
    const apiKeyEnc = settings.getRaw(KEY_API_KEY_ENC)
    if (!url || !apiKeyEnc) return null
    return { url, apiKey: decryptSecret(apiKeyEnc) }
  }

  function getStatus(): ImmichStatus {
    const creds = credentials()
    return {
      configured: creds !== null,
      url: creds?.url ?? null,
      lastSyncedAt: settings.getRaw(KEY_LAST_SYNC),
      cachedCount: listCache().length,
      lastError
    }
  }

  /**
   * Verify + store credentials. Probes the server (ping, then the key against
   * /api/users/me) and throws on bad ones so the UI fails fast. The transport
   * is injectable so tests can probe a stub instead of a live server.
   */
  async function connect(input: { url: string; apiKey: string }, transport: ImmichTransport = fetch): Promise<void> {
    const url = input.url.trim().replace(/\/+$/, '')
    if (!/^https?:\/\//i.test(url)) throw invalid('Immich URL must be http(s)')
    const creds = { url, apiKey: input.apiKey.trim() }
    if (creds.apiKey.length === 0) throw invalid('Immich API key must not be empty')
    const fn = authed(transport, url, creds.apiKey)
    const ping = await fn('/api/server/ping')
    if (!ping.ok) throw new AppError('IMMICH_ERROR', `No Immich server answered at ${url} (HTTP ${ping.status})`)
    const me = await fn('/api/users/me')
    if (me.status === 401 || me.status === 403) throw new AppError('IMMICH_AUTH', 'Immich rejected the API key')
    if (!me.ok) throw new AppError('IMMICH_ERROR', `Immich returned HTTP ${me.status}`)
    settings.setRaw(KEY_URL, url)
    settings.setRaw(KEY_API_KEY_ENC, encryptSecret(creds.apiKey))
    lastError = null
  }

  function disconnect(): void {
    for (const key of [KEY_URL, KEY_API_KEY_ENC, KEY_LAST_SYNC]) settings.deleteRaw(key)
    clearCache()
  }

  /** Media files in the cache; dotfile sidecars are not media. */
  function listCache(): string[] {
    try {
      return readdirSync(cacheDir).filter((f) => !f.startsWith('.')).sort()
    } catch {
      return []
    }
  }

  function clearCache(): void {
    let entries: string[] = []
    try {
      entries = readdirSync(cacheDir)
    } catch {
      return
    }
    for (const f of entries) {
      try {
        unlinkSync(join(cacheDir, f))
      } catch {
        // best-effort
      }
    }
  }

  // one sidecar per asset id, so an etag compare never re-reads image bytes
  function sidecarPath(id: string): string {
    return join(cacheDir, `.immich-${id}.json`)
  }
  function readSidecar(id: string): { etag: string; file: string } | null {
    try {
      const raw = readFileSync(sidecarPath(id), 'utf8')
      const parsed = JSON.parse(raw) as { etag?: unknown; file?: unknown }
      if (typeof parsed.etag === 'string' && typeof parsed.file === 'string') {
        return { etag: parsed.etag, file: parsed.file }
      }
      return null
    } catch {
      return null
    }
  }
  function writeSidecar(id: string, etag: string, file: string): void {
    try {
      writeFileSync(sidecarPath(id), JSON.stringify({ etag, file }))
    } catch {
      // best-effort; a re-download later is harmless
    }
  }

  function extensionFor(contentType: string | null): string {
    const ct = (contentType ?? '').toLowerCase()
    if (ct.includes('webp')) return '.webp'
    if (ct.includes('png')) return '.png'
    return '.jpg'
  }

  /**
   * Pull: list the newest photos, download new/changed preview thumbnails
   * (etag compare via sidecars), remove local files whose asset vanished.
   * Returns how many files changed. Records lastError and rethrows so the
   * scheduler can log it without losing the status surface.
   */
  async function pull(transport: ImmichTransport = fetch): Promise<number> {
    const creds = credentials()
    if (!creds) return 0
    const fn = authed(transport, creds.url, creds.apiKey)
    try {
      const remote = await immichListPhotos(fn)
      const remoteIds = new Set(remote.map((a) => a.id))

      let changed = 0
      for (const asset of remote) {
        const sidecar = readSidecar(asset.id)
        if (sidecar && sidecar.etag === asset.etag && existsSync(join(cacheDir, sidecar.file))) continue
        const res = await fn(`/api/assets/${encodeURIComponent(asset.id)}/thumbnail?size=preview`)
        if (!res.ok) throw new AppError('IMMICH_ERROR', `Thumbnail download failed: HTTP ${res.status}`)
        const file = `${asset.id}${extensionFor(res.headers.get('content-type'))}`
        const bytes = Buffer.from(await res.arrayBuffer())
        writeFileSync(join(cacheDir, file), bytes)
        // the extension can change between pulls (jpeg vs webp); drop the old file
        if (sidecar && sidecar.file !== file) {
          try {
            unlinkSync(join(cacheDir, sidecar.file))
          } catch {
            // best-effort
          }
        }
        writeSidecar(asset.id, asset.etag, file)
        changed++
      }

      // assets that vanished remotely (or aged out of the limit) leave the cache
      let entries: string[] = []
      try {
        entries = readdirSync(cacheDir)
      } catch {
        entries = []
      }
      for (const entry of entries) {
        const match = /^\.immich-(.+)\.json$/.exec(entry)
        if (!match) continue
        const id = match[1]
        if (remoteIds.has(id)) continue
        const sidecar = readSidecar(id)
        try {
          if (sidecar) unlinkSync(join(cacheDir, sidecar.file))
          unlinkSync(join(cacheDir, entry))
        } catch {
          // best-effort
        }
        changed++
      }

      settings.setRaw(KEY_LAST_SYNC, isoUtc(DateTime.utc()))
      lastError = null
      return changed
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
      throw err
    }
  }

  return { getStatus, connect, disconnect, pull, listCache }
}

export type ImmichService = ReturnType<typeof createImmichService>
