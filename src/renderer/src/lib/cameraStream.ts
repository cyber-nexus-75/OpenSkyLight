/**
 * The camera-stream lifecycle as a plain, injectable function — the hook in
 * ./useCameraStream is a thin React wrapper around it. Lifecycle knowledge used
 * to be hand-copied in CameraTile (tiles.tsx) and DoorbellOverlay
 * (KioskOverlays.tsx), and the copies diverged: the overlay had no retry, no
 * watchdog, no liveness listeners and swallowed errors. One implementation
 * now owns start → session → player → watchdog → retry → stop for both.
 *
 * Everything external is injected (start/stop/createPlayer/isSupported/events),
 * so the state machine is a plain unit test with a fake player and fake timers
 * — no mpegts.js, no IPC, no DOM beyond the video element's addEventListener.
 */

export type CameraStreamStatus = 'connecting' | 'live' | 'error'

export interface CameraPlayer {
  attachMediaElement(el: HTMLVideoElement): void
  on(event: string, fn: () => void): void
  load(): void
  play(): Promise<void> | undefined
  destroy(): void
}

export interface CameraStreamHandle {
  destroy(): void
}

const DEFAULT_RETRY_MS = 10_000
const DEFAULT_WATCHDOG_MS = 15_000

export function attachCameraStream(opts: {
  video: HTMLVideoElement
  cameraId: string
  /** start (or join) the stream; resolves with the playable URL + session id */
  start: (cameraId: string) => Promise<{ wsUrl: string; sessionId: string }>
  /** stop must present the session id from start — stale stops can't kill newer streams */
  stop: (sessionId: string) => Promise<unknown>
  createPlayer: (wsUrl: string) => CameraPlayer
  isSupported: () => boolean
  /** the player's event names for failure and first-media */
  playerEvents: { error: string; mediaInfo: string }
  onStatus: (status: CameraStreamStatus) => void
  /** called when the stream should be re-attached (the caller re-invokes) */
  onRetry: () => void
  retryMs?: number
  watchdogMs?: number
}): CameraStreamHandle {
  const { video, cameraId, start, stop, createPlayer, isSupported, playerEvents, onStatus, onRetry } = opts
  const retryMs = opts.retryMs ?? DEFAULT_RETRY_MS
  const watchdogMs = opts.watchdogMs ?? DEFAULT_WATCHDOG_MS
  let player: CameraPlayer | null = null
  let stopped = false
  let sessionId: string | null = null
  let wentLive = false
  let retryTimer: ReturnType<typeof setTimeout> | undefined

  if (!isSupported()) {
    onStatus('error')
    return {
      destroy: () => {
        stopped = true
      }
    }
  }
  onStatus('connecting')

  const fail = (): void => {
    if (stopped || retryTimer !== undefined) return
    onStatus('error')
    retryTimer = setTimeout(() => onRetry(), retryMs)
  }
  // a stream that never produces media within the watchdog window is dead — retry
  const watchdog = setTimeout(() => {
    if (!wentLive) fail()
  }, watchdogMs)
  // the <video> element rendering frames is the ground truth for liveness:
  // some streams (e.g. UniFi Protect) play fine without the player ever
  // emitting media-info, and the watchdog must not kill those
  const goLive = (): void => {
    if (stopped) return
    wentLive = true
    onStatus('live')
  }
  video.addEventListener('playing', goLive)

  start(cameraId)
    .then((res) => {
      if (stopped) {
        // the view went away while start was in flight — stop our own session
        void stop(res.sessionId)
        return
      }
      sessionId = res.sessionId
      player = createPlayer(res.wsUrl)
      player.attachMediaElement(video)
      player.on(playerEvents.error, fail)
      player.on(playerEvents.mediaInfo, goLive)
      player.load()
      void player.play()?.catch(() => undefined)
    })
    .catch(fail)

  return {
    destroy: () => {
      stopped = true
      video.removeEventListener('playing', goLive)
      clearTimeout(watchdog)
      if (retryTimer !== undefined) clearTimeout(retryTimer)
      try {
        player?.destroy()
      } catch {
        // already torn down
      }
      if (sessionId) void stop(sessionId)
    }
  }
}
