import { useEffect, useState, type RefObject } from 'react'
import mpegts from 'mpegts.js'
import { ipcInvoke } from '../api/client'
import { attachCameraStream, type CameraPlayer, type CameraStreamStatus } from './cameraStream'

/**
 * Attach one camera's mpegts-over-WebSocket stream to a video element for as
 * long as the inputs hold. The lifecycle (start → session → player → watchdog
 * → retry → stop) lives in ./cameraStream; this hook only wires React state
 * and the real transports to it.
 *
 * - `enabled` false tears the stream down (kiosk covered, overlay dismissed).
 * - `nonce` re-attaches when it changes (a new doorbell ring while the overlay
 *   is up re-ran the old effect for the same reason).
 * - status is 'connecting' until frames flow, 'error' after a failure (the
 *   stream re-attaches itself after the retry delay).
 */
export function useCameraStream(
  videoRef: RefObject<HTMLVideoElement | null>,
  opts: { cameraId: string | null; enabled: boolean; nonce?: unknown }
): CameraStreamStatus {
  const [status, setStatus] = useState<CameraStreamStatus>('connecting')
  const [retryNonce, setRetryNonce] = useState(0)
  const { cameraId, enabled, nonce } = opts

  useEffect(() => {
    const video = videoRef.current
    if (!cameraId || !enabled || !video) return
    const handle = attachCameraStream({
      video,
      cameraId,
      start: (id) => ipcInvoke('camera:start', { cameraId: id }),
      stop: (sessionId) => ipcInvoke('camera:stop', { sessionId }),
      createPlayer: (wsUrl) =>
        mpegts.createPlayer(
          { type: 'mpegts', isLive: true, url: wsUrl },
          { enableStashBuffer: false, liveBufferLatencyChasing: true, autoCleanupSourceBuffer: true }
        ) as unknown as CameraPlayer,
      isSupported: () => mpegts.isSupported(),
      playerEvents: { error: mpegts.Events.ERROR, mediaInfo: mpegts.Events.MEDIA_INFO },
      onStatus: setStatus,
      onRetry: () => setRetryNonce((n) => n + 1)
    })
    return () => handle.destroy()
    // nonce and retryNonce deliberately re-attach; cameraId/enabled tear down
  }, [cameraId, enabled, nonce, retryNonce, videoRef])

  return status
}
