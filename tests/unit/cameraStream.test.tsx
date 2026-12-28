import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachCameraStream, type CameraPlayer, type CameraStreamStatus } from '../../src/renderer/src/lib/cameraStream'

/**
 * The camera-stream lifecycle is a plain injectable function now (ADR-0008) —
 * these tests drive it with a fake video element, a fake player and fake
 * timers. The divergence this module exists to kill: DoorbellOverlay's copy
 * had no retry, no watchdog and swallowed errors, so a dead stream stayed
 * frozen on the last frame forever.
 */

function fakeVideo() {
  const listeners = new Map<string, () => void>()
  const video = {
    addEventListener: (event: string, fn: () => void) => listeners.set(event, fn),
    removeEventListener: (event: string) => listeners.delete(event),
    fire: (event: string) => listeners.get(event)?.()
  }
  return { video: video as unknown as HTMLVideoElement, fire: video.fire }
}

function fakePlayer() {
  const handlers = new Map<string, () => void>()
  const player: CameraPlayer & { handlers: Map<string, () => void>; destroyed: boolean; loaded: boolean } = {
    handlers,
    destroyed: false,
    loaded: false,
    attachMediaElement: () => {},
    on: (event, fn) => void handlers.set(event, fn),
    load: () => {
      player.loaded = true
    },
    play: () => Promise.resolve(),
    destroy: () => {
      player.destroyed = true
    }
  }
  return player
}

function harness(overrides: { supported?: boolean; startFails?: boolean } = {}) {
  const statuses: CameraStreamStatus[] = []
  const player = fakePlayer()
  const start = vi.fn((_cameraId: string) =>
    overrides.startFails
      ? Promise.reject(new Error('ffmpeg down'))
      : Promise.resolve({ wsUrl: 'ws://127.0.0.1:9000/cam1?token=t', sessionId: 'sess-1' })
  )
  const stop = vi.fn((_sessionId: string) => Promise.resolve())
  const onRetry = vi.fn()
  const { video, fire } = fakeVideo()
  const handle = attachCameraStream({
    video,
    cameraId: 'cam1',
    start,
    stop,
    createPlayer: () => player,
    isSupported: () => overrides.supported ?? true,
    playerEvents: { error: 'error', mediaInfo: 'mediaInfo' },
    onStatus: (s) => statuses.push(s),
    onRetry,
    retryMs: 10_000,
    watchdogMs: 15_000
  })
  return { statuses, player, start, stop, onRetry, fire, handle }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('attachCameraStream', () => {
  it('reports error and never starts when the player is unsupported', () => {
    const { statuses, start } = harness({ supported: false })
    expect(statuses).toEqual(['error'])
    expect(start).not.toHaveBeenCalled()
  })

  it('goes connecting → live when the player emits media info', async () => {
    const { statuses, player, start } = harness()
    expect(statuses).toEqual(['connecting'])
    await vi.advanceTimersByTimeAsync(0)
    expect(start).toHaveBeenCalledWith('cam1')
    expect(player.loaded).toBe(true)
    player.handlers.get('mediaInfo')!()
    expect(statuses).toEqual(['connecting', 'live'])
  })

  it('goes live on the video playing event even without player media info (UniFi)', async () => {
    const { statuses, fire } = harness()
    await vi.advanceTimersByTimeAsync(0)
    fire('playing')
    expect(statuses).toEqual(['connecting', 'live'])
  })

  it('retries after the watchdog when no media ever arrives', async () => {
    const { statuses, onRetry } = harness()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(statuses).toEqual(['connecting', 'error'])
    expect(onRetry).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('does not retry a stream that went live', async () => {
    const { statuses, player, onRetry } = harness()
    await vi.advanceTimersByTimeAsync(0)
    player.handlers.get('mediaInfo')!()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(statuses).toEqual(['connecting', 'live'])
    expect(onRetry).not.toHaveBeenCalled()
  })

  it('fails and schedules a retry when start rejects', async () => {
    const { statuses, onRetry } = harness({ startFails: true })
    await vi.advanceTimersByTimeAsync(0)
    expect(statuses).toEqual(['connecting', 'error'])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('stops its own session when start resolves after destroy', async () => {
    const { handle, stop, start } = harness()
    handle.destroy()
    await vi.advanceTimersByTimeAsync(0)
    expect(start).toHaveBeenCalled()
    expect(stop).toHaveBeenCalledWith('sess-1')
  })

  it('destroy tears down the player, stops the session, and disarms the retry', async () => {
    const { handle, player, stop, onRetry, statuses } = harness()
    await vi.advanceTimersByTimeAsync(0)
    player.handlers.get('mediaInfo')!()
    handle.destroy()
    expect(player.destroyed).toBe(true)
    expect(stop).toHaveBeenCalledWith('sess-1')
    // a late player error after destroy must not schedule a retry
    player.handlers.get('error')!()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onRetry).not.toHaveBeenCalled()
    expect(statuses).toEqual(['connecting', 'live'])
  })
})
