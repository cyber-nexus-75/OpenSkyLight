import { request, type RequestOptions } from 'node:https'
import { safeStorage } from 'electron'
// eslint-disable-next-line @typescript-eslint/no-explicit-any
import type { SettingsService } from './settingsService'
import { AppError, invalid, notFound } from './errors'

const KEY_HOST = 'unifi.host'
const KEY_API_KEY_ENC = 'unifi.apiKeyEnc'
const KEY_IMPORTS = 'unifi.imports.v1' // unifi camera id -> local camera id

const CAMERAS_PATH = '/proxy/protect/integration/v1/cameras'
const EVENTS_PATH = '/proxy/protect/integration/v1/events'
const streamPath = (id: string): string =>
  `${CAMERAS_PATH}/${encodeURIComponent(id)}/rtsps-stream`

export interface UnifiDiscoveredCamera {
  id: string
  name: string
  model: string
  online: boolean
  /** already imported into the kiosk camera store */
  imported: boolean
}

export type UnifiFetchJson = (host: string, apiKey: string, path: string) => Promise<unknown>

/**
 * Split a stored console address into the pair `https.request` actually wants.
 * The address may carry a port and may be a bracketed IPv6 literal, so it can
 * never be passed as `hostname` whole — `192.168.1.1:8443` fails DNS and
 * `[fd00::1]` is not a hostname.
 */
export function parseConsoleHost(host: string): { hostname: string; port: number } {
  const trimmed = host.trim()
  const bracket = /^\[([0-9A-Fa-f:]+)\](?::(\d+))?$/.exec(trimmed)
  if (bracket) return { hostname: bracket[1], port: bracket[2] ? Number(bracket[2]) : 443 }
  const parts = trimmed.split(':')
  if (parts.length === 2) return { hostname: parts[0], port: Number(parts[1]) }
  return { hostname: trimmed, port: 443 }
}

/** UniFi OS consoles ship self-signed certificates; pin nothing, trust nothing, but connect. */
export function httpsGetJson(
  host: string,
  apiKey: string,
  path: string
): Promise<unknown> {
  const { hostname, port } = parseConsoleHost(host)
  return new Promise((resolve, reject) => {
    const opts: RequestOptions = {
      hostname,
      port,
      path,
      method: 'GET',
      headers: { Accept: 'application/json', 'X-API-Key': apiKey },
      rejectUnauthorized: false, // self-signed console cert
      timeout: 10_000
    }
    const req = request(opts, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8')
        if (res.statusCode === 401 || res.statusCode === 403) {
          reject(new AppError('UNIFI_AUTH', 'Invalid UniFi API key'))
          return
        }
        if (res.statusCode !== 200) {
          reject(new AppError('UNIFI_ERROR', `UniFi console returned HTTP ${res.statusCode}`))
          return
        }
        try {
          resolve(JSON.parse(body))
        } catch {
          reject(new AppError('UNIFI_ERROR', 'UniFi console returned invalid JSON'))
        }
      })
    })
    req.on('timeout', () => {
      req.destroy(new AppError('UNIFI_ERROR', 'UniFi console timed out — check the host address'))
    })
    req.on('error', (err) => {
      if (err instanceof AppError) reject(err)
      else reject(new AppError('UNIFI_ERROR', `Cannot reach the UniFi console: ${err.message}`))
    })
    req.end()
  })
}

function encryptSecret(plain: string): string {
  const available = (() => {
    try {
      return safeStorage?.isEncryptionAvailable() ?? false
    } catch {
      return false // outside Electron (unit tests): plain fallback, same as camera service in dev
    }
  })()
  const buf = available ? safeStorage.encryptString(plain) : Buffer.from(`plain:${plain}`, 'utf8')
  return buf.toString('base64')
}

export function decryptSecret(b64: string): string {
  const buf = Buffer.from(b64, 'base64')
  const asString = buf.toString('utf8')
  if (asString.startsWith('plain:')) return asString.slice(6)
  try {
    return safeStorage.decryptString(buf)
  } catch {
    // written by another machine's key ring (or by server mode)
    throw new AppError('UNIFI_AUTH', 'The saved UniFi key cannot be read here — reconnect the console')
  }
}

interface RawProtectCamera {
  id?: string
  name?: string
  modelKey?: string
  type?: string
  isOnline?: boolean
  /** integration API reports connectivity as a state, not a boolean */
  state?: string
  rtspUrl?: string
  rtspsUrl?: string
}

/**
 * The integration API hands back `{ high, medium, low }` (or an alias of it)
 * rather than a `rtspsUrl` on the camera itself, and older consoles answer with
 * a bare string. Take the best stream offered.
 */
export function streamUrlFrom(payload: unknown): string | null {
  if (typeof payload === 'string') {
    const url = payload.trim()
    return /^rtsps?:\/\//i.test(url) ? url : null
  }
  if (Array.isArray(payload)) {
    for (const entry of payload) {
      const url = streamUrlFrom(entry)
      if (url) return url
    }
    return null
  }
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>
    for (const quality of ['high', 'medium', 'low']) {
      const url = streamUrlFrom(obj[quality])
      if (url) return url
    }
    for (const value of Object.values(obj)) {
      const url = streamUrlFrom(value)
      if (url) return url
    }
  }
  return null
}

function isOnline(camera: RawProtectCamera): boolean {
  if (typeof camera.state === 'string') return camera.state.toUpperCase() === 'CONNECTED'
  return camera.isOnline ?? true
}

/** One Protect event as the integration API answers it. */
interface RawProtectEvent {
  id?: string
  type?: string
  /** the camera id; some console versions nest it as an object */
  camera?: string | { id?: string }
  /** epoch milliseconds */
  start?: number
  end?: number
  score?: number
}

export interface UnifiMotionEvent {
  /** the local camera id — what a tile can actually play */
  cameraId: string
  unifiCameraId: string
  /** Protect's event type: motion, smart, ring, … */
  type: string
  /** ISO timestamp of the event start */
  at: string
}

export interface UnifiMotionResponse {
  /** false when no console is connected — the tile says so instead of waiting */
  configured: boolean
  /** newest first */
  events: UnifiMotionEvent[]
}

/** The lookback window is caller-bounded: 1 minute to 24 hours, default 30. */
function clampWithinMinutes(withinMinutes: number | undefined): number {
  const n = Math.round(Number(withinMinutes) || 30)
  return Math.min(Math.max(n, 1), 1440)
}

/** Fetch the camera's current snapshot as JPEG bytes (integration API). */
export async function fetchSnapshot(
  host: string,
  apiKey: string,
  unifiCameraId: string
): Promise<Buffer> {
  const { hostname, port } = parseConsoleHost(host)
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname,
        port,
        path: `${CAMERAS_PATH}/${encodeURIComponent(unifiCameraId)}/snapshot`,
        method: 'GET',
        headers: { Accept: 'image/jpeg', 'X-API-Key': apiKey },
        rejectUnauthorized: false,
        timeout: 10_000
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new AppError('UNIFI_ERROR', `Snapshot failed: HTTP ${res.statusCode}`))
            return
          }
          resolve(Buffer.concat(chunks))
        })
      }
    )
    req.on('timeout', () => req.destroy(new AppError('UNIFI_ERROR', 'Snapshot timed out')))
    req.on('error', (err) => reject(err instanceof AppError ? err : new AppError('UNIFI_ERROR', err.message)))
    req.end()
  })
}

export function createUnifiService(deps: {
  settings: SettingsService
  /** add a camera to the shared store; returns the local camera id */
  addCamera: (name: string, rtspUrl: string) => string
  /** is this local camera id still in the store? Imports outlive deletions otherwise. */
  hasCamera?: (cameraId: string) => boolean
  /** repoint an imported camera at the URL the console hands out now */
  setCameraUrl?: (cameraId: string, url: string) => void
  /** transport override for tests; defaults to the console HTTPS client */
  fetchJson?: UnifiFetchJson
}) {
  const { settings, addCamera, hasCamera, setCameraUrl } = deps
  const fetchJson = deps.fetchJson ?? httpsGetJson

  function getStatus(): { configured: boolean; host: string | null } {
    const host = settings.getRaw(KEY_HOST)
    const key = settings.getRaw(KEY_API_KEY_ENC)
    return { configured: host !== null && key !== null, host }
  }

  /** Verify the key by listing cameras; store credentials only if it works. */
  async function connect(input: { host: string; apiKey: string }): Promise<{ host: string }> {
    const host = input.host.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    // hostname, hostname:port, [IPv6 literal], or [IPv6]:port
    if (!/^([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(:\d+)?$/.test(host)) {
      throw invalid('Enter the console host (e.g. 192.168.1.1 or [fd00::1])')
    }
    const list = await listCamerasOn(host, input.apiKey.trim())
    if (!Array.isArray(list)) throw invalid('Unexpected response from the UniFi console')
    settings.setRaw(KEY_HOST, host)
    settings.setRaw(KEY_API_KEY_ENC, encryptSecret(input.apiKey.trim()))
    return { host }
  }

  function disconnect(): void {
    settings.deleteRaw(KEY_HOST)
    settings.deleteRaw(KEY_API_KEY_ENC)
    settings.deleteRaw(KEY_IMPORTS)
  }

  /**
   * Every camera on the console. Stream URLs are NOT required here: the
   * integration API only exposes them per camera, from `/rtsps-stream`, so
   * filtering on a `rtspsUrl` field the list does not carry would report an
   * empty console to a household full of working cameras.
   */
  async function listCamerasOn(host: string, apiKey: string): Promise<RawProtectCamera[]> {
    const data = (await fetchJson(host, apiKey, CAMERAS_PATH)) as
      | RawProtectCamera[]
      | { cameras?: RawProtectCamera[] }
    const list = Array.isArray(data) ? data : (data.cameras ?? [])
    return list.filter((c) => typeof c.id === 'string')
  }

  /** Discover cameras; imported flag reflects the local import map. */
  async function listCameras(): Promise<UnifiDiscoveredCamera[]> {
    const host = settings.getRaw(KEY_HOST)
    const key = settings.getRaw(KEY_API_KEY_ENC)
    if (!host || !key) throw notFound('UniFi Protect account')
    const imports = loadImports()
    const raw = await listCamerasOn(host, decryptSecret(key))
    return raw.map((c) => ({
      id: c.id!,
      name: c.name || 'Unnamed camera',
      model: c.modelKey || c.type || 'camera',
      online: isOnline(c),
      imported: isImported(imports, c.id!)
    }))
  }

  /** An import only counts while the local camera it points at still exists. */
  function isImported(imports: Map<string, string>, unifiCameraId: string): boolean {
    const localId = imports.get(unifiCameraId)
    if (!localId) return false
    return hasCamera ? hasCamera(localId) : true
  }

  function loadImports(): Map<string, string> {
    try {
      const raw = settings.getRaw(KEY_IMPORTS)
      const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {}
      return new Map(Object.entries(parsed))
    } catch {
      return new Map()
    }
  }

  function saveImports(imports: Map<string, string>): void {
    settings.setRaw(KEY_IMPORTS, JSON.stringify(Object.fromEntries(imports)))
  }

  /** The stream URL the console offers for this camera, whatever shape it answers in. */
  async function resolveStreamUrl(
    host: string,
    apiKey: string,
    camera: RawProtectCamera
  ): Promise<string> {
    const direct = (camera.rtspsUrl || camera.rtspUrl || '').trim()
    if (direct) return direct
    const payload = await fetchJson(host, apiKey, streamPath(camera.id!))
    const url = streamUrlFrom(payload)
    if (!url) {
      throw invalid(
        `No RTSP stream for "${camera.name || 'this camera'}" — turn on RTSP under the camera's settings in Protect`
      )
    }
    return url
  }

  /**
   * Import one discovered camera: resolves its stream URL in main and stores it
   * through the normal encrypted camera store. Returns the local camera id.
   */
  async function importCamera(unifiCameraId: string): Promise<{ cameraId: string }> {
    const host = settings.getRaw(KEY_HOST)
    const key = settings.getRaw(KEY_API_KEY_ENC)
    if (!host || !key) throw notFound('UniFi Protect account')
    const apiKey = decryptSecret(key)
    const raw = await listCamerasOn(host, apiKey)
    const camera = raw.find((c) => c.id === unifiCameraId)
    if (!camera) throw notFound('UniFi camera')

    const imports = loadImports()
    const existing = imports.get(unifiCameraId)
    // the map is only a cache of an earlier import — verify before trusting it
    const live = existing && (!hasCamera || hasCamera(existing)) ? existing : null

    // resolve every time even when the camera is already imported: Protect hands
    // out the alias again, and a stale one closes the RTSP session — the tile
    // then says "unavailable" with no way to tell why
    const url = await resolveStreamUrl(host, apiKey, camera)
    if (live) {
      setCameraUrl?.(live, url)
      return { cameraId: live }
    }
    const cameraId = addCamera(camera.name || 'UniFi camera', url)
    imports.set(unifiCameraId, cameraId)
    saveImports(imports)
    return { cameraId }
  }

  /**
   * Recent Protect events (motion, smart detections, rings) mapped to the local
   * cameras they were imported as, newest first. Events for cameras that were
   * never imported — or whose local copy was deleted — are dropped: a tile can
   * only play a camera that exists in the local store. Fetch failures throw, so
   * a polling tile keeps its last good data instead of blanks.
   */
  async function recentMotion(input: { withinMinutes?: number }): Promise<UnifiMotionResponse> {
    const host = settings.getRaw(KEY_HOST)
    const key = settings.getRaw(KEY_API_KEY_ENC)
    if (!host || !key) return { configured: false, events: [] }
    const end = Date.now()
    const start = end - clampWithinMinutes(input.withinMinutes) * 60_000
    const data = await fetchJson(host, decryptSecret(key), `${EVENTS_PATH}?start=${start}&end=${end}`)
    const list = Array.isArray(data)
      ? data
      : ((data as { events?: RawProtectEvent[] } | null)?.events ?? [])
    const imports = loadImports()
    const events: UnifiMotionEvent[] = []
    for (const raw of list) {
      const unifiCameraId = typeof raw.camera === 'string' ? raw.camera : raw.camera?.id
      const startedAt = typeof raw.start === 'number' ? raw.start : NaN
      if (typeof unifiCameraId !== 'string' || !Number.isFinite(startedAt)) continue
      const cameraId = imports.get(unifiCameraId)
      // an import only counts while the local camera it points at still exists
      if (!cameraId || (hasCamera && !hasCamera(cameraId))) continue
      events.push({
        cameraId,
        unifiCameraId,
        type: typeof raw.type === 'string' ? raw.type : 'motion',
        at: new Date(startedAt).toISOString()
      })
    }
    events.sort((a, b) => b.at.localeCompare(a.at))
    return { configured: true, events: events.slice(0, 100) }
  }

  /**
   * The UniFi-native id for a locally imported camera, or null when the camera
   * was not imported from UniFi (or the map is corrupt). The module owns the
   * `unifi.imports.v1` map, so the doorbell handler stops reverse-looking it
   * inline — the lookup and the map now have one home.
   */
  function nativeIdFor(localCameraId: string): string | null {
    const raw = settings.getRaw(KEY_IMPORTS)
    try {
      const map = raw ? (JSON.parse(raw) as Record<string, string>) : {}
      return Object.entries(map).find(([, localId]) => localId === localCameraId)?.[0] ?? null
    } catch {
      return null
    }
  }

  return { getStatus, connect, disconnect, listCameras, importCamera, recentMotion, nativeIdFor }
}

export type UnifiService = ReturnType<typeof createUnifiService>
