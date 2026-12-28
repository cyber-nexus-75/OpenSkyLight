import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { promises as fs } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import type { IpcChannel, IpcResult } from '@shared/ipc/contract'
import { companionChannelAllowed } from '@shared/ipc/companionChannels'
import type { ReceiptScanResultDto } from '@shared/types'
import type { SettingsService } from '../services/settingsService'
import type { CompanionTokens } from './companionTokens'
import type { AmbientDto } from '@shared/types'
import { createPairCodes } from './pairCodes'
import { pickLanAddresses } from './lanAddress'
import { AppError } from '../services/errors'

const MAX_BODY_BYTES = 64 * 1024
const MAX_PHOTO_BYTES = 20 * 1024 * 1024 // photo uploads go to Nextcloud, not the RPC pipeline
const MAX_AVATAR_UPLOAD_BYTES = 3 * 1024 * 1024 // avatar route, matching the 2 MB decoded limit + base64 slack
const AUTH_FAIL_LIMIT = 30 // failures per IP per minute → 429
const AUTH_FAIL_WINDOW_MS = 60_000

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
}

const IMAGE_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif'
}

export interface CompanionServerDeps {
  settings: Pick<SettingsService, 'getAll'>
  tokens: CompanionTokens
  /** The shared IPC pipeline with gate:'none' — the bearer token is the credential. */
  dispatch: (channel: IpcChannel, payload: unknown) => Promise<IpcResult<unknown>>
  version: string
  /** Directory holding the built companion web app (out/companion). */
  staticRoot: string
  /** Serves stored person avatar bytes (only reachable with a valid token). */
  avatarBytes: (personId: string) => Buffer | null
  /** Serves stored recipe photo bytes (only reachable with a valid token). */
  recipeImageBytes?: (recipeId: string) => { bytes: Buffer; mime: string } | null
  /** Uploads a screensaver photo to the configured WebDAV folder. */
  uploadPhoto: (fileName: string, bytes: Buffer) => Promise<void>
  /** OCRs a receipt photo upload and records the scan (no pantry changes yet). */
  scanReceipt: (bytes: Buffer) => Promise<ReceiptScanResultDto>
  /** Runs the people:setAvatar pipeline on raw image bytes (large-body route). */
  setAvatar: (personId: string, bytes: Buffer) => Promise<void>
  /** Verdict for a doorbell webhook POST: ok / debounced / invalid. */
  acceptDoorbellRing: (token: string) => 'ok' | 'debounced' | 'invalid'
  /** Token-only check for GET probes — must not consume the ring. */
  verifyDoorbellToken: (token: string) => boolean
  /** Broadcast the ring to the kiosk renderer. */
  onDoorbellRing: () => void
  /** The ambient feed for non-interactive screens (TV screensavers). */
  ambient: () => Promise<AmbientDto>
  /** Bytes of one cached screensaver photo, for the ambient photo route. */
  ambientPhotoBytes: (source: 'webdav' | 'immich', name: string) => Buffer | null
}

/**
 * LAN-facing HTTP server for the companion web app: serves the static mobile
 * UI and exposes an allowlisted slice of the IPC contract as POST /api/rpc/*.
 * Auth is a bearer token minted from the (PIN-gated) kiosk settings QR.
 */
export function createCompanionServer(deps: CompanionServerDeps) {
  let server: Server | null = null
  let boundPortValue: number | null = null
  let lastError: string | null = null
  const authFails = new Map<string, { count: number; windowStart: number }>()
  // the code store lives with the routes that spend it; a restart forgets it,
  // which is the right lifetime for something good for five minutes
  const pairCodes = createPairCodes()

  function rateLimited(ip: string): boolean {
    const now = Date.now()
    const entry = authFails.get(ip)
    if (!entry || now - entry.windowStart > AUTH_FAIL_WINDOW_MS) return false
    return entry.count >= AUTH_FAIL_LIMIT
  }

  function recordAuthFail(ip: string): void {
    const now = Date.now()
    const entry = authFails.get(ip)
    if (!entry || now - entry.windowStart > AUTH_FAIL_WINDOW_MS) {
      authFails.set(ip, { count: 1, windowStart: now })
    } else {
      entry.count += 1
    }
    // keep the map from growing unboundedly on a hostile network — evict
    // expired and oldest windows; never clear live counters wholesale
    if (authFails.size > 1000) {
      for (const [k, v] of authFails) {
        if (now - v.windowStart > AUTH_FAIL_WINDOW_MS) authFails.delete(k)
      }
      while (authFails.size > 1000) {
        const oldest = [...authFails.entries()].sort((a, b) => a[1].windowStart - b[1].windowStart)[0]
        if (!oldest) break
        authFails.delete(oldest[0])
      }
    }
  }

  function sendJson(res: ServerResponse, status: number, body: unknown): void {
    const payload = JSON.stringify(body)
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(payload)
  }

  function readBodyBytes(req: IncomingMessage, limit = MAX_BODY_BYTES): Promise<Buffer | null> {
    return new Promise((resolve) => {
      let size = 0
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > limit) {
          resolve(null)
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => resolve(Buffer.concat(chunks)))
      req.on('error', () => resolve(null))
    })
  }

  function readBody(req: IncomingMessage): Promise<string | null> {
    return new Promise((resolve) => {
      let size = 0
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_BODY_BYTES) {
          resolve(null)
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      req.on('error', () => resolve(null))
    })
  }

  /**
   * Trade six digits from the wall's screen for a bearer token.
   *
   * The one route that takes a credential in the body rather than a header,
   * because the caller has no token yet. Failures count against the same per-IP
   * limiter as a wrong bearer token, so guessing is bounded by the code's life
   * rather than by patience.
   */
  async function handlePair(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const ip = req.socket.remoteAddress ?? 'unknown'
    if (rateLimited(ip)) {
      sendJson(res, 429, { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts — wait a minute' } })
      return
    }
    const body = await readBody(req)
    if (body === null) {
      sendJson(res, 413, { ok: false, error: { code: 'TOO_LARGE', message: 'Request too large' } })
      return
    }
    let code: unknown
    try {
      const parsed = JSON.parse(body || '{}') as { code?: unknown }
      code = parsed.code
    } catch {
      sendJson(res, 400, { ok: false, error: { code: 'INVALID', message: 'Body must be JSON' } })
      return
    }
    const verdict = pairCodes.take(code)
    if (verdict !== 'paired') {
      if (verdict === 'wrong') recordAuthFail(ip)
      sendJson(res, 401, {
        ok: false,
        error: { code: 'BAD_CODE', message: 'That code is wrong or has expired — ask the display for a new one' }
      })
      return
    }
    sendJson(res, 200, { token: deps.tokens.issue() })
  }

  async function handleRpc(req: IncomingMessage, res: ServerResponse, channelRaw: string): Promise<void> {
    const ip = req.socket.remoteAddress ?? 'unknown'
    if (rateLimited(ip)) {
      sendJson(res, 429, { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts — wait a minute' } })
      return
    }
    const auth = req.headers.authorization ?? ''
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
    if (!deps.tokens.verify(token)) {
      recordAuthFail(ip)
      sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not paired — scan the QR code on the kiosk' } })
      return
    }
    const channel = decodeURIComponent(channelRaw) as IpcChannel
    if (!companionChannelAllowed(channel)) {
      sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'Unknown channel' } })
      return
    }
    const body = await readBody(req)
    if (body === null) {
      sendJson(res, 413, { ok: false, error: { code: 'TOO_LARGE', message: 'Request too large' } })
      return
    }
    let payload: unknown
    try {
      payload = body.trim() === '' ? undefined : JSON.parse(body)
    } catch {
      sendJson(res, 400, { ok: false, error: { code: 'INVALID', message: 'Body must be JSON' } })
      return
    }
    const result = await deps.dispatch(channel, payload)
    sendJson(res, 200, result)
  }

  async function serveStatic(res: ServerResponse, urlPath: string): Promise<void> {
    // strip query, normalize, and refuse anything that escapes the root
    const clean = normalize(decodeURIComponent(urlPath.split('?')[0])).replace(/^(\.\.[/\\])+/, '')
    let filePath = join(deps.staticRoot, clean)
    if (!filePath.startsWith(deps.staticRoot + sep) && filePath !== deps.staticRoot) {
      res.writeHead(403).end()
      return
    }
    if (urlPath === '/' || urlPath === '') filePath = join(deps.staticRoot, 'index.html')
    let data: Buffer
    try {
      data = await fs.readFile(filePath)
    } catch {
      // SPA fallback: unknown non-asset paths get the shell
      if (extname(filePath) === '') {
        try {
          data = await fs.readFile(join(deps.staticRoot, 'index.html'))
          filePath = 'index.html'
        } catch {
          res.writeHead(404).end('Not found')
          return
        }
      } else {
        res.writeHead(404).end('Not found')
        return
      }
    }
    const ext = extname(filePath) || '.html'
    const headers: Record<string, string> = { 'Content-Type': MIME[ext] ?? 'application/octet-stream' }
    if (ext === '.html') {
      headers['Cache-Control'] = 'no-store'
      headers['Content-Security-Policy'] =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'"
    } else if (clean.includes('assets')) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable' // vite hashes asset names
    } else {
      headers['Cache-Control'] = 'no-cache'
    }
    res.writeHead(200, headers)
    res.end(data)
  }

  async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = req.url ?? '/'
    if (url === '/api/health' && req.method === 'GET') {
      sendJson(res, 200, { app: 'openskylight', version: deps.version })
      return
    }
    if (url.split('?')[0] === '/api/pair') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: { code: 'METHOD', message: 'POST only' } })
        return
      }
      void handlePair(req, res)
      return
    }
    const rpcMatch = url.match(/^\/api\/rpc\/([^/?]+)$/)
    if (rpcMatch) {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: { code: 'METHOD', message: 'POST only' } })
        return
      }
      void handleRpc(req, res, rpcMatch[1])
      return
    }
    const doorbellMatch = url.split('?')[0].match(/^\/api\/doorbell\/([A-Za-z0-9_-]+)$/)
    if (doorbellMatch) {
      // UniFi Protect webhooks POST with no auth they can sign; the unguessable
      // token in the path IS the credential. GET is allowed so the Protect URL
      // validator (which may probe with GET) and simple test tools work.
      if (req.method !== 'POST' && req.method !== 'GET') {
        res.writeHead(405).end()
        return
      }
      if (req.method === 'GET') {
        // URL-validator probe: verify the token without consuming the ring
        if (!deps.verifyDoorbellToken(doorbellMatch[1])) {
          res.writeHead(404).end()
          return
        }
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ring')
        return
      }
      const verdict = deps.acceptDoorbellRing(doorbellMatch[1])
      if (verdict === 'invalid') {
        res.writeHead(404).end() // wrong token looks like a nonexistent path
        return
      }
      // 'debounced' still acks with 200 so Protect doesn't retry-storm
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ring')
      if (verdict === 'ok') deps.onDoorbellRing()
      return
    }
    const avatarMatch = url.split('?')[0].match(/^\/api\/avatar\/([A-Za-z0-9_-]+)$/) // token as query param: <img> tags cannot send headers
    if (avatarMatch) {
      if (req.method !== 'GET') {
        res.writeHead(405).end()
        return
      }
      const t = new URL(url, 'http://companion').searchParams.get('t') ?? ''
      if (!deps.tokens.verify(t)) {
        sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not paired' } })
        return
      }
      const bytes = deps.avatarBytes(avatarMatch[1])
      if (!bytes) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' })
      res.end(bytes)
      return
    }
    const recipeImageMatch = url.split('?')[0].match(/^\/api\/recipe-image\/([A-Za-z0-9_-]+)$/) // query token, like the avatar route
    if (recipeImageMatch) {
      if (req.method !== 'GET') {
        res.writeHead(405).end()
        return
      }
      const t = new URL(url, 'http://companion').searchParams.get('t') ?? ''
      if (!deps.tokens.verify(t)) {
        sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not paired' } })
        return
      }
      const image = deps.recipeImageBytes?.(recipeImageMatch[1])
      if (!image) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, { 'Content-Type': image.mime, 'Cache-Control': 'no-cache' })
      res.end(image.bytes)
      return
    }
    // The ambient feed for non-interactive screens (TV screensavers): one GET
    // returns the whole family day, with photos as ready-to-use URLs. The token
    // rides in the query like the avatar route — a Roku screensaver and an
    // Android dream send no custom headers.
    if (url.split('?')[0] === '/api/ambient') {
      if (req.method !== 'GET') {
        res.writeHead(405).end()
        return
      }
      const ip = req.socket.remoteAddress ?? 'unknown'
      if (rateLimited(ip)) {
        sendJson(res, 429, { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts — wait a minute' } })
        return
      }
      const t = new URL(url, 'http://companion').searchParams.get('t') ?? ''
      if (!deps.tokens.verify(t)) {
        recordAuthFail(ip)
        sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not paired' } })
        return
      }
      const dto = await deps.ambient()
      sendJson(res, 200, {
        ...dto,
        photos: dto.photos.map(
          (p) => `/api/ambient-photo/${p.source}/${encodeURIComponent(p.name)}?t=${encodeURIComponent(t)}`
        )
      })
      return
    }
    const ambientPhotoMatch = url.split('?')[0].match(/^\/api\/ambient-photo\/([a-z]+)\/([^/?]+)$/)
    if (ambientPhotoMatch) {
      if (req.method !== 'GET') {
        res.writeHead(405).end()
        return
      }
      const ip = req.socket.remoteAddress ?? 'unknown'
      if (rateLimited(ip)) {
        sendJson(res, 429, { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts — wait a minute' } })
        return
      }
      const t = new URL(url, 'http://companion').searchParams.get('t') ?? ''
      if (!deps.tokens.verify(t)) {
        recordAuthFail(ip)
        sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not paired' } })
        return
      }
      const source = ambientPhotoMatch[1]
      if (source !== 'webdav' && source !== 'immich') {
        res.writeHead(404).end()
        return
      }
      let name: string
      try {
        name = decodeURIComponent(ambientPhotoMatch[2])
      } catch {
        res.writeHead(400).end()
        return
      }
      const bytes = deps.ambientPhotoBytes(source, name)
      if (!bytes) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, {
        'Content-Type': IMAGE_MIME[extname(name).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'private, max-age=3600'
      })
      res.end(bytes)
      return
    }
    const avatarUploadMatch = url.split('?')[0].match(/^\/api\/avatar-upload\/?$/)
    if (avatarUploadMatch) {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: { code: 'METHOD', message: 'POST only' } })
        return
      }
      const ip = req.socket.remoteAddress ?? 'unknown'
      if (rateLimited(ip)) {
        sendJson(res, 429, { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts — wait a minute' } })
        return
      }
      const auth = req.headers.authorization ?? ''
      if (!deps.tokens.verify(auth.startsWith('Bearer ') ? auth.slice(7) : '')) {
        recordAuthFail(ip)
        sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not paired' } })
        return
      }
      const personId = new URL(url, 'http://companion').searchParams.get('personId') ?? ''
      if (!/^[A-Za-z0-9_-]+$/.test(personId)) {
        sendJson(res, 400, { ok: false, error: { code: 'INVALID', message: 'Missing personId' } })
        return
      }
      const body = await readBodyBytes(req, MAX_AVATAR_UPLOAD_BYTES)
      if (body === null || body.length === 0) {
        sendJson(res, 413, { ok: false, error: { code: 'TOO_LARGE', message: 'Avatar too large' } })
        return
      }
      try {
        deps.setAvatar(personId, body)
        sendJson(res, 200, { ok: true, data: null })
      } catch (err) {
        sendJson(res, 200, {
          ok: false,
          error: { code: err instanceof AppError ? err.code : 'UPLOAD_FAILED', message: err instanceof Error ? err.message : 'Upload failed' }
        })
      }
      return
    }
    const photoMatch = url.split('?')[0].match(/^\/api\/photo$/)
    if (photoMatch) {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: { code: 'METHOD', message: 'POST only' } })
        return
      }
      const ip = req.socket.remoteAddress ?? 'unknown'
      if (rateLimited(ip)) {
        sendJson(res, 429, { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts — wait a minute' } })
        return
      }
      const auth = req.headers.authorization ?? ''
      if (!deps.tokens.verify(auth.startsWith('Bearer ') ? auth.slice(7) : '')) {
        recordAuthFail(ip)
        sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not paired' } })
        return
      }
      const name = new URL(url, 'http://companion').searchParams.get('name') ?? ''
      if (!name || name.length > 200) {
        sendJson(res, 400, { ok: false, error: { code: 'INVALID', message: 'Missing name' } })
        return
      }
      const body = await readBodyBytes(req, MAX_PHOTO_BYTES)
      if (body === null || body.length === 0) {
        sendJson(res, 413, { ok: false, error: { code: 'TOO_LARGE', message: 'Photo too large' } })
        return
      }
      try {
        await deps.uploadPhoto(name, body)
        sendJson(res, 200, { ok: true, data: null })
      } catch (err) {
        sendJson(res, 200, {
          ok: false,
          error: { code: 'UPLOAD_FAILED', message: err instanceof Error ? err.message : 'Upload failed' }
        })
      }
      return
    }
    const receiptMatch = url.split('?')[0].match(/^\/api\/receipt$/)
    if (receiptMatch) {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: { code: 'METHOD', message: 'POST only' } })
        return
      }
      const ip = req.socket.remoteAddress ?? 'unknown'
      if (rateLimited(ip)) {
        sendJson(res, 429, { ok: false, error: { code: 'RATE_LIMITED', message: 'Too many attempts — wait a minute' } })
        return
      }
      const auth = req.headers.authorization ?? ''
      if (!deps.tokens.verify(auth.startsWith('Bearer ') ? auth.slice(7) : '')) {
        recordAuthFail(ip)
        sendJson(res, 401, { ok: false, error: { code: 'UNAUTHORIZED', message: 'Not paired — scan the QR code on the kiosk' } })
        return
      }
      const body = await readBodyBytes(req, MAX_PHOTO_BYTES)
      if (body === null || body.length === 0) {
        sendJson(res, 413, { ok: false, error: { code: 'TOO_LARGE', message: 'Receipt image too large' } })
        return
      }
      try {
        const result = await deps.scanReceipt(body)
        sendJson(res, 200, { ok: true, data: result })
      } catch (err) {
        sendJson(res, 200, {
          ok: false,
          error: { code: 'SCAN_FAILED', message: err instanceof Error ? err.message : 'Scan failed' }
        })
      }
      return
    }
    if (url.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'Unknown endpoint' } })
      return
    }
    if (req.method !== 'GET') {
      res.writeHead(405).end()
      return
    }
    void serveStatic(res, url)
  }

  function start(port: number): void {
    if (server) return
    lastError = null
    const srv = createServer(onRequest)
    srv.on('error', (err: NodeJS.ErrnoException) => {
      lastError =
        err.code === 'EADDRINUSE' ? `Port ${port} is already in use — pick another port` : (err.message ?? 'Server error')
      console.error('[companion] server error:', err)
      srv.close()
      if (server === srv) {
        server = null
        boundPortValue = null
      }
    })
    srv.listen(port, '0.0.0.0', () => {
      const addr = srv.address()
      boundPortValue = typeof addr === 'object' && addr ? addr.port : port
      console.log(`[companion] serving on 0.0.0.0:${boundPortValue}`)
    })
    server = srv
  }

  function stop(): void {
    server?.close()
    server = null
    boundPortValue = null
  }

  /** Reconcile the server with settings — called at boot and on every settings:set. */
  function applySettings(): void {
    const { enabled, port } = deps.settings.getAll().companion
    if (!enabled) {
      stop()
      return
    }
    if (server && boundPortValue === port) return
    stop()
    start(port)
  }

  function boundPort(): number | null {
    return boundPortValue
  }

  function getStatus(): { running: boolean; port: number; urls: string[]; pairedCount: number; lastError: string | null } {
    const { port } = deps.settings.getAll().companion
    const running = server !== null && boundPortValue !== null
    return {
      running,
      port,
      urls: running ? pickLanAddresses().map((ip) => `http://${ip}:${boundPortValue}/`) : [],
      pairedCount: deps.tokens.count(),
      lastError
    }
  }

  /** Mint a pairing URL — token rides in the fragment so it never reaches server logs. */
  function issueToken(): { url: string } {
    const { port } = deps.settings.getAll().companion
    const token = deps.tokens.issue()
    const [best] = pickLanAddresses()
    return { url: `http://${best ?? 'localhost'}:${boundPortValue ?? port}/#t=${token}` }
  }

  /** Mint a code for a computer to type; the URL is what it types it into. */
  function issuePairCode(): { code: string; expiresAt: string; urls: string[] } {
    const { port } = deps.settings.getAll().companion
    const { code, expiresAt } = pairCodes.issue()
    const base = boundPortValue ?? port
    return { code, expiresAt, urls: pickLanAddresses().map((ip) => `http://${ip}:${base}/`) }
  }

  function unpairAll(): void {
    deps.tokens.revokeAll()
  }

  return { applySettings, getStatus, boundPort, issueToken, issuePairCode, unpairAll, stop, shutdown: stop }
}

export type CompanionServer = ReturnType<typeof createCompanionServer>
