import { app, dialog, net, powerMonitor, powerSaveBlocker, protocol } from 'electron'
import { createReadStream, rmSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Readable } from 'node:stream'
import type { ScreensaverItemDto } from '@shared/types'
import { DateTime } from 'luxon'
import type { SettingsService } from '../services/settingsService'
import type { AvatarService } from '../services/avatarService'
import { isInSleepWindow } from '@shared/sleepWindow'
import { captionPathFor, isVideoName, resolveMediaInDir } from './photoGuard'
import { albumsIn, listMediaInDir } from './mediaList'

const IDLE_POLL_MS = 5_000
const SLEEP_POLL_MS = 5_000

const VIDEO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm'
}

/**
 * Serves a video file with byte-range support. A plain whole-file body works for
 * a still image and fails for a <video>: Chromium needs to seek, and a clip it
 * cannot seek stops looping.
 */
function streamFileWithRanges(full: string, rangeHeader: string | null): Response {
  const mime = VIDEO_MIME[extname(full).toLowerCase()] ?? 'application/octet-stream'
  let size: number
  try {
    size = statSync(full).size
  } catch {
    return new Response('not found', { status: 404 })
  }
  const match = rangeHeader ? /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim()) : null
  if (!match) {
    const stream = Readable.toWeb(createReadStream(full)) as ReadableStream<Uint8Array>
    return new Response(stream, {
      status: 200,
      headers: { 'Content-Type': mime, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' }
    })
  }
  const [, rawStart, rawEnd] = match
  const start = rawStart === '' ? Math.max(0, size - Number(rawEnd)) : Number(rawStart)
  const end = rawStart === '' || rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1)
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
    return new Response('range not satisfiable', { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  }
  const stream = Readable.toWeb(createReadStream(full, { start, end })) as ReadableStream<Uint8Array>
  return new Response(stream, {
    status: 206,
    headers: {
      'Content-Type': mime,
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes'
    }
  })
}

export function createKiosk(deps: {
  settings: SettingsService
  broadcast: (ch: string, p: unknown) => void
  avatars: Pick<AvatarService, 'get'>
  /** WebDAV pull cache dir, preferred over the local folder when it has photos */
  webdavCacheDir: string | null
  /** Immich pull cache dir; merged into the rotation next to the WebDAV cache.
   *  Optional so call sites that predate the Immich source still compile. */
  immichCacheDir?: string | null
}) {
  const { settings, broadcast, avatars, webdavCacheDir, immichCacheDir } = deps
  let idleTimer: NodeJS.Timeout | null = null
  let sleepTimer: NodeJS.Timeout | null = null
  let screensaverOn = false
  let sleeping = false
  let blockerId: number | null = null
  // last idle report from a web client (server mode has no OS idle API)
  let webIdleSeconds = 0
  let webIdleAtMs = 0

  /** Photos are served through osl-photo:// so the sandboxed renderer never touches the filesystem. */
  function registerPhotoProtocol(): void {
    protocol.handle('osl-photo', (request) => {
      const name = decodeURIComponent(new URL(request.url).pathname.replace(/^\//, ''))
      let full: string | null = null
      for (const cache of [webdavCacheDir, immichCacheDir]) {
        if (!cache) continue
        const cachedFull = resolveMediaInDir(cache, name)
        if (cachedFull && existsSync(cachedFull)) {
          full = cachedFull
          break
        }
      }
      if (!full) {
        const folder = settings.getAll().screensaver.folder
        if (!folder) return new Response('no folder', { status: 404 })
        full = resolveMediaInDir(folder, name)
      }
      if (!full) return new Response('forbidden', { status: 403 })
      // videos need byte ranges: a <video> element seeks, and Chromium will not
      // loop a clip it cannot seek, so serving the whole file would give a
      // screensaver that plays once and then sits on a frozen frame
      if (isVideoName(full)) return streamFileWithRanges(full, request.headers.get('range'))
      return net.fetch(pathToFileURL(full).toString())
    })
  }

  /** Avatars are served through osl-avatar:// so the sandboxed renderer never touches the filesystem. */
  function registerAvatarProtocol(): void {
    protocol.handle('osl-avatar', (request) => {
      const personId = new URL(request.url).hostname
      const bytes = avatars.get(personId)
      if (!bytes) return new Response('no avatar', { status: 404 })
      return new Response(new Uint8Array(bytes), {
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' }
      })
    })
  }

  /**
   * Bird photos are proxied through osl-bird:// so the sandboxed renderer never
   * makes a cross-origin request to the (parent-configured) BirdNET-Go host.
   * Only the fixed /media/image/ path is ever fetched.
   */
  function registerBirdImageProtocol(): void {
    protocol.handle('osl-bird', (request) => {
      const url = new URL(request.url)
      const base = url.searchParams.get('base') ?? ''
      const sci = url.searchParams.get('sci') ?? ''
      if (!/^https?:\/\//i.test(base) || sci === '') return new Response('bad request', { status: 400 })
      return net.fetch(`${base}/media/image/${encodeURIComponent(sci)}`)
    })
  }

  function listAlbums(): string[] {
    const fromCaches = [webdavCacheDir, immichCacheDir].flatMap((dir) => (dir ? albumsIn(dir) : []))
    if (fromCaches.length > 0) return [...new Set(fromCaches)].sort()
    const folder = settings.getAll().screensaver.folder
    return folder ? albumsIn(folder) : []
  }

  /**
   * Media for the screensaver: both pull caches (WebDAV and Immich) merged
   * when either has any, else the local folder. Reading a folder lives in
   * mediaList.ts, which has no Electron in it and is tested directly.
   */
  function listMedia(): ScreensaverItemDto[] {
    const enabled = settings.getAll().screensaver.albums
    const cached = [webdavCacheDir, immichCacheDir].flatMap((dir) => (dir ? listMediaInDir(dir, enabled) : []))
    if (cached.length > 0) return cached
    const folder = settings.getAll().screensaver.folder
    return folder ? listMediaInDir(folder, enabled) : []
  }

  /** Writes (or removes) the caption sidecar next to a media file. */
  function setCaption(input: { name: string; caption: string }): void {
    const folder =
      [webdavCacheDir, immichCacheDir].find((dir) => dir && resolveMediaInDir(dir, input.name)) ??
      settings.getAll().screensaver.folder
    if (!folder) return
    const full = resolveMediaInDir(folder, input.name)
    if (!full) return
    const sidecar = captionPathFor(full)
    const text = input.caption.trim().slice(0, 200)
    if (text.length === 0) {
      try {
        rmSync(sidecar, { force: true })
      } catch {
        // nothing to remove
      }
      return
    }
    writeFileSync(sidecar, text, 'utf8')
  }

  async function pickFolder(): Promise<{ folder: string | null }> {
    const result = await dialog.showOpenDialog({
      title: 'Choose a photo folder',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return { folder: settings.getAll().screensaver.folder }
    const folder = result.filePaths[0]
    settings.set({ screensaver: { ...settings.getAll().screensaver, folder } })
    return { folder }
  }

  function setScreensaver(on: boolean): void {
    if (screensaverOn === on) return
    screensaverOn = on
    broadcast('push:kioskIdle', { state: on ? 'screensaver' : 'active' })
  }

  function setSleeping(on: boolean): void {
    if (sleeping === on) return
    sleeping = on
    broadcast('push:sleepState', { sleeping: on })
    // while awake, keep the display alive; while asleep, let the OS power it down
    if (on) {
      if (blockerId !== null && powerSaveBlocker.isStarted(blockerId)) powerSaveBlocker.stop(blockerId)
      blockerId = null
    } else if (blockerId === null) {
      blockerId = powerSaveBlocker.start('prevent-display-sleep')
    }
  }

  /** Used by the settings "Preview" button. */
  function previewScreensaver(): void {
    broadcast('push:kioskIdle', { state: 'screensaver' })
  }

  function start(): void {
    registerPhotoProtocol()
    registerAvatarProtocol()
    registerBirdImageProtocol()
    blockerId = powerSaveBlocker.start('prevent-display-sleep')

    idleTimer = setInterval(() => {
      const s = settings.getAll().screensaver
      const reported = Date.now() - webIdleAtMs < IDLE_POLL_MS * 2 ? webIdleSeconds : 0
      const idleSeconds = Math.max(powerMonitor.getSystemIdleTime(), reported)
      setScreensaver(s.folder !== null && idleSeconds >= s.idleMinutes * 60)
    }, IDLE_POLL_MS)

    sleepTimer = setInterval(() => {
      const s = settings.getAll().sleep
      if (!s.enabled) {
        setSleeping(false)
        return
      }
      const now = DateTime.now()
      setSleeping(isInSleepWindow(now.hour * 60 + now.minute, s.start, s.end))
    }, SLEEP_POLL_MS)
  }

  function stop(): void {
    if (idleTimer) clearInterval(idleTimer)
    if (sleepTimer) clearInterval(sleepTimer)
  }

  function setLaunchOnStartup(enabled: boolean): void {
    if (!app.isPackaged) return // pointless (and confusing) for dev runs
    app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath })
  }

  /** Browser kiosks (server mode) report their own idle time; fresh reports win over the OS value. */
  function reportIdle(seconds: number): void {
    webIdleSeconds = seconds
    webIdleAtMs = Date.now()
  }

  return {
    start,
    stop,
    listMedia,
    listAlbums,
    setCaption,
    pickFolder,
    previewScreensaver,
    setLaunchOnStartup,
    reportIdle
  }
}

export type Kiosk = ReturnType<typeof createKiosk>
