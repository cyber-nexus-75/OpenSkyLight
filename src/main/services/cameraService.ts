import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { app, safeStorage } from 'electron'
import { WebSocketServer, WebSocket } from 'ws'
import ffmpegStatic from 'ffmpeg-static'
import { uuidv7 } from '@shared/uuid'
import type { CameraDto } from '@shared/types'
import type { SettingsService } from './settingsService'
import { AppError, invalid, notFound } from './errors'
import {
  buildFfmpegArgs,
  buildTranscodeArgs,
  isValidRtspUrl,
  needsTranscode,
  parseVideoCodec,
  tlsArgs,
  tlsVerifyRejected
} from './cameraArgs'

const KEY_CAMERAS = 'cameras.v1'
const MAX_CLIENT_BUFFER = 8 * 1024 * 1024 // drop clients that fall this far behind
/** A stream with no connected viewers dies after this grace period — covers
 * renderer reloads/crashes where effect cleanups (and camera:stop) never run. */
const NO_CLIENTS_GRACE_MS = 30_000
const URL_LOST_MSG =
  "This camera's saved address could not be read (keyring changed or profile moved). Remove the camera and add it again."

/**
 * RTSP camera streaming. ffmpeg pulls the camera feed and REMUXES it (H.264
 * copy, no transcode) into MPEG-TS on stdout; we relay those bytes to tile
 * clients over a token-gated WebSocket bound to 127.0.0.1. Camera URLs hold
 * credentials, so they are encrypted at rest and never leave the main process.
 *
 * Lifecycle protocol: camera:start returns a per-viewer SESSION id bound to a
 * specific stream generation; camera:stop presents that session. A stop from a
 * dead generation can therefore never kill a newer stream (the crash/retry
 * ping-pong class of bug). As a backstop, a stream with zero WebSocket clients
 * for 30s is killed regardless of session bookkeeping.
 */

export function resolveFfmpegPath(): string | null {
  const p = ffmpegStatic as unknown as string | null
  if (!p) return null
  return app.isPackaged ? p.replace('app.asar', 'app.asar.unpacked') : p
}

function encryptUrl(plain: string): string {
  const buf = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(plain)
    : Buffer.from(`plain:${plain}`, 'utf8')
  return buf.toString('base64')
}

function decryptUrl(b64: string): string {
  const buf = Buffer.from(b64, 'base64')
  const asString = buf.toString('utf8')
  if (asString.startsWith('plain:')) return asString.slice(6)
  return safeStorage.decryptString(buf)
}

interface StoredCamera {
  id: string
  name: string
  urlEnc: string
}

interface ActiveStream {
  cameraId: string
  proc: ChildProcess
  clients: Set<WebSocket>
  sessions: Set<string>
  stderrTail: string
  graceTimer: NodeJS.Timeout | null
}

export function createCameraService(
  settings: SettingsService,
  opts: { noServer?: boolean; pathPrefix?: string } = {}
) {
  const pathPrefix = opts.pathPrefix ?? ''
  const streams = new Map<string, ActiveStream>()
  const sessions = new Map<string, ActiveStream>()
  const token = randomBytes(16).toString('hex')
  let wss: WebSocketServer | null = null
  let wssPort: Promise<number> | null = null

  function loadCameras(): StoredCamera[] {
    try {
      const raw = settings.getRaw(KEY_CAMERAS)
      const parsed = raw ? (JSON.parse(raw) as StoredCamera[]) : []
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  function saveCameras(cameras: StoredCamera[]): void {
    settings.setRaw(KEY_CAMERAS, JSON.stringify(cameras))
  }

  /**
   * Has this ffmpeg refused `-tls_verify`?
   *
   * The flag is passed optimistically and dropped the first time ffmpeg answers
   * "Option tls_verify not found". That costs one immediate exit and buys the
   * truth: the bundled 7.0.2 build *advertises* the option in `-h protocol=tls`
   * and then rejects it on an `rtsps://` input, so a help-text probe answered
   * "yes" and every stream afterwards could not start.
   */
  let tlsVerifyRefused = false

  function tlsVerifyAllowed(): boolean {
    return !tlsVerifyRefused
  }

  /** Codec per camera, so a stream is probed once and not on every retry. */
  const codecs = new Map<string, string | null>()
  const PROBE_TIMEOUT_MS = 8_000

  /**
   * Ask ffmpeg what the camera is sending, without keeping the stream open: the
   * stream banner appears as soon as the SDP is read, so the first line that
   * names a codec ends the probe.
   */
  function probeOnce(
    ffmpeg: string,
    url: string
  ): Promise<{ codec: string | null; stderr: string }> {
    return new Promise((resolve) => {
      const args = [
        ...tlsArgs(url, tlsVerifyAllowed()),
        '-hide_banner',
        '-rtsp_transport', 'tcp',
        '-i', url,
        '-t', '0.1',
        '-f', 'null',
        '-'
      ]
      const proc = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
      let seen = ''
      let settled = false
      const finish = (codec: string | null): void => {
        if (settled) return
        settled = true
        try {
          proc.kill()
        } catch {
          // already gone
        }
        resolve({ codec, stderr: seen })
      }
      proc.stderr!.on('data', (chunk: Buffer) => {
        seen += chunk.toString()
        const codec = parseVideoCodec(seen)
        if (codec) finish(codec)
      })
      proc.on('error', () => finish(null))
      proc.on('exit', () => finish(parseVideoCodec(seen)))
      setTimeout(() => finish(parseVideoCodec(seen)), PROBE_TIMEOUT_MS)
    })
  }

  /**
   * Ask ffmpeg what the camera is sending, and again without the TLS flag if it
   * refused that flag. A codec that came back first time needs no second run.
   */
  async function probeCodec(ffmpeg: string, url: string): Promise<string | null> {
    const first = await probeOnce(ffmpeg, url)
    if (first.codec || tlsVerifyRefused || !tlsVerifyRejected(first.stderr)) return first.codec
    tlsVerifyRefused = true
    console.error('[camera] this ffmpeg rejects -tls_verify; asking again without it')
    return (await probeOnce(ffmpeg, url)).codec
  }

  async function shouldTranscode(cameraId: string, url: string): Promise<boolean> {
    if (codecs.has(cameraId)) return needsTranscode(codecs.get(cameraId) ?? null)
    const ffmpeg = resolveFfmpegPath()
    if (!ffmpeg) return false
    const codec = await probeCodec(ffmpeg, url)
    codecs.set(cameraId, codec)
    console.error(`[camera] ${cameraId} sends ${codec ?? 'an unknown codec'} — ${needsTranscode(codec) ? 'transcoding to h264' : 'copying'}`)
    return needsTranscode(codec)
  }

  /** Why a camera last failed, so a wall can say it instead of "unavailable". */
  const lastErrors = new Map<string, { message: string; at: string }>()

  function noteError(cameraId: string, message: string): void {
    const trimmed = message.replace(/\s+/g, ' ').trim()
    lastErrors.set(cameraId, {
      // the tail is where ffmpeg puts the reason; keep enough of it to name a
      // certificate, a refusal or a missing stream
      message: trimmed.slice(-240),
      at: new Date().toISOString()
    })
  }

  function status(): { cameraId: string; message: string; at: string }[] {
    return [...lastErrors.entries()].map(([cameraId, e]) => ({ cameraId, ...e }))
  }

  /** Point an existing camera at a new stream URL — a console can hand out a new
   * alias for the same camera, and the old one fails at the RTSP handshake. */
  function setUrl(cameraId: string, url: string): void {
    if (!isValidRtspUrl(url)) throw invalid('Must be an rtsp:// or rtsps:// URL')
    const cameras = loadCameras()
    const target = cameras.find((c) => c.id === cameraId)
    if (!target) throw notFound('Camera')
    const next = encryptUrl(url.trim())
    if (target.urlEnc === next) return
    target.urlEnc = next
    codecs.delete(cameraId)
    saveCameras(cameras)
    const stream = streams.get(cameraId)
    if (stream) killStream(stream) // the running stream is on the old URL
  }

  /**
   * The camera's URL, or null when it can no longer be decrypted (keyring
   * changed, profile moved). Unreadable URLs are cleared so the UI asks for
   * re-entry instead of retrying a dead stream forever.
   */
  function readableUrl(camera: StoredCamera): string | null {
    if (!camera.urlEnc) return null
    try {
      return decryptUrl(camera.urlEnc)
    } catch (err) {
      console.warn(`[camera] URL for "${camera.name}" could not be decrypted; clearing it:`, (err as Error).message)
      saveCameras(loadCameras().map((c) => (c.id === camera.id ? { ...c, urlEnc: '' } : c)))
      return null
    }
  }

  function list(): CameraDto[] {
    return loadCameras().map((c) => ({ id: c.id, name: c.name, needsUrl: readableUrl(c) === null }))
  }

  function add(name: string, url: string): CameraDto {
    if (!isValidRtspUrl(url)) throw invalid('Must be an rtsp:// or rtsps:// URL')
    const cameras = loadCameras()
    const camera: StoredCamera = { id: uuidv7(), name, urlEnc: encryptUrl(url.trim()) }
    cameras.push(camera)
    saveCameras(cameras)
    return { id: camera.id, name: camera.name }
  }

  function remove(cameraId: string): void {
    const cameras = loadCameras()
    if (!cameras.some((c) => c.id === cameraId)) throw notFound('Camera')
    const stream = streams.get(cameraId)
    if (stream) killStream(stream)
    codecs.delete(cameraId)
    lastErrors.delete(cameraId)
    saveCameras(cameras.filter((c) => c.id !== cameraId))
  }

  /** Lazy localhost-only WebSocket relay; resets itself on failure so one bad
   * bind doesn't brick cameras for the rest of the session. */
  function ensureServer(): Promise<number> {
    if (wssPort) return wssPort
    wssPort = new Promise((resolve, reject) => {
      // server mode: no listening socket of its own — the main HTTP server
      // upgrades /camera-ws connections onto this WSS via handleUpgrade
      const server = opts.noServer
        ? new WebSocketServer({ noServer: true })
        : new WebSocketServer({ host: '127.0.0.1', port: 0 })
      wss = server
      if (opts.noServer) {
        resolve(0)
      } else {
        server.on('listening', () => {
          const address = server.address()
          resolve(typeof address === 'object' && address ? address.port : 0)
        })
      }
      server.on('error', (err) => {
        console.error('[camera] ws server error:', err.message)
        // forget the broken server so the next camera:start can try again
        if (wss === server) {
          wss = null
          wssPort = null
        }
        server.close()
        reject(err)
      })
      server.on('close', () => {
        if (wss === server) {
          wss = null
          wssPort = null
        }
      })
      server.on('connection', (ws, req) => {
        const url = new URL(req.url ?? '/', 'ws://127.0.0.1')
        let pathname = url.pathname
        if (pathPrefix && pathname.startsWith(pathPrefix)) pathname = pathname.slice(pathPrefix.length)
        const cameraId = pathname.replace(/^\//, '')
        const stream = streams.get(cameraId)
        if (url.searchParams.get('token') !== token || !stream) {
          ws.close(4001, 'unauthorized')
          return
        }
        stream.clients.add(ws)
        clearGrace(stream)
        ws.on('close', () => {
          stream.clients.delete(ws)
          if (stream.clients.size === 0) armGrace(stream)
        })
      })
    })
    return wssPort
  }

  function clearGrace(stream: ActiveStream): void {
    if (stream.graceTimer) {
      clearTimeout(stream.graceTimer)
      stream.graceTimer = null
    }
  }

  /** Kill the stream if nobody (re)connects within the grace window. */
  function armGrace(stream: ActiveStream): void {
    clearGrace(stream)
    stream.graceTimer = setTimeout(() => {
      if (streams.get(stream.cameraId) === stream && stream.clients.size === 0) {
        killStream(stream)
      }
    }, NO_CLIENTS_GRACE_MS)
  }

  function purgeSessions(stream: ActiveStream): void {
    for (const sessionId of stream.sessions) sessions.delete(sessionId)
    stream.sessions.clear()
  }

  function killStream(stream: ActiveStream): void {
    clearGrace(stream)
    if (streams.get(stream.cameraId) === stream) streams.delete(stream.cameraId)
    purgeSessions(stream)
    for (const client of stream.clients) client.close(4002, 'stream stopped')
    stream.clients.clear()
    try {
      stream.proc.kill()
    } catch {
      // already dead
    }
  }

  function spawnStream(cameraId: string, args: string[]): ActiveStream {
    const ffmpeg = resolveFfmpegPath()
    if (!ffmpeg) throw new AppError('FFMPEG_MISSING', 'ffmpeg binary not found — reinstall the app')
    lastErrors.delete(cameraId)
    const proc = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const stream: ActiveStream = { cameraId, proc, clients: new Set(), sessions: new Set(), stderrTail: '', graceTimer: null }

    proc.stdout!.on('data', (chunk: Buffer) => {
      for (const client of stream.clients) {
        if (client.readyState !== WebSocket.OPEN) continue
        if (client.bufferedAmount > MAX_CLIENT_BUFFER) {
          client.close(4003, 'client too slow')
          continue
        }
        client.send(chunk)
      }
    })
    proc.stderr!.on('data', (chunk: Buffer) => {
      stream.stderrTail = (stream.stderrTail + chunk.toString()).slice(-2000)
    })
    const onGone = (reason: string): void => {
      if (streams.get(cameraId) === stream) {
        if (!tlsVerifyRefused && tlsVerifyRejected(stream.stderrTail)) {
          tlsVerifyRefused = true
          console.error('[camera] this ffmpeg rejects -tls_verify; the next attempt omits it')
        }
        console.error(`[camera] ffmpeg ${reason} for ${cameraId}:`, stream.stderrTail.slice(-500))
        const tail = stream.stderrTail.trim().split('\n').filter(Boolean).slice(-2).join(' — ')
        noteError(cameraId, tail || `ffmpeg ${reason}`)
      }
      killStream(stream) // idempotent; also purges this generation's sessions
    }
    proc.on('exit', (code) => onGone(`exited (${code})`))
    proc.on('error', (err) => onGone(`failed to start (${err.message})`))

    streams.set(cameraId, stream)
    // if no tile ever connects (renderer died mid-start), don't run forever
    armGrace(stream)
    return stream
  }

  /** Start (or join) a camera stream. Returns a per-viewer session id that
   * camera:stop must present. */
  async function start(cameraId: string): Promise<{ wsUrl: string; sessionId: string }> {
    const camera = loadCameras().find((c) => c.id === cameraId)
    if (!camera) throw notFound('Camera')
    const port = await ensureServer()
    let stream = streams.get(cameraId)
    if (!stream) {
      const url = readableUrl(camera)
      if (url === null) throw new AppError('CAMERA_URL_UNREADABLE', URL_LOST_MSG)
      const ffmpeg = resolveFfmpegPath()
      if (!ffmpeg) throw new AppError('FFMPEG_MISSING', 'ffmpeg binary not found — reinstall the app')
      const transcode = await shouldTranscode(cameraId, url)
      const tls = tlsVerifyAllowed()
      stream = spawnStream(
        cameraId,
        transcode ? buildTranscodeArgs(url, tls) : buildFfmpegArgs(url, tls)
      )
    }
    const sessionId = uuidv7()
    stream.sessions.add(sessionId)
    sessions.set(sessionId, stream)
    return { wsUrl: `ws://127.0.0.1:${port}${pathPrefix}/${cameraId}?token=${token}`, sessionId }
  }

  function stop(sessionId: string): void {
    const stream = sessions.get(sessionId)
    if (!stream) return // session's generation already died — never touch newer streams
    sessions.delete(sessionId)
    stream.sessions.delete(sessionId)
    if (stream.sessions.size === 0) killStream(stream)
  }

  /** Server mode: hand an HTTP upgrade to the (noServer) WSS. Desktop mode: no-op. */
  function handleUpgrade(req: import('node:http').IncomingMessage, socket: import('node:stream').Duplex, head: Buffer): void {
    if (!wss) return
    wss.handleUpgrade(req, socket, head, (ws) => wss!.emit('connection', ws, req))
  }

  /** Kill every ffmpeg on app quit. */
  function shutdown(): void {
    for (const stream of [...streams.values()]) killStream(stream)
    wss?.close()
  }

  return { list, add, remove, setUrl, start, stop, status, shutdown, handleUpgrade }
}

export type CameraService = ReturnType<typeof createCameraService>
