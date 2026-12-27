import { useEffect, useRef, useState } from 'react'
import { ipcInvoke } from '../../api/client'
import { BigButton, Dialog } from '../../components/ui'
import { CameraIcon, RepeatIcon, XIcon } from '../../components/icons'
import { useToasts } from '../../stores/toastStore'

/** How often the watchdog samples the presented-frame counter. */
const SAMPLE_MS = 1000
/** Consecutive samples with no new frame before the preview counts as frozen. */
const STALL_SAMPLES = 3
/** Consecutive re-acquire attempts before giving up and showing the error. */
const MAX_ATTEMPTS = 3
/** Pause before re-acquiring so the driver can release a just-stopped camera. */
const REACQUIRE_DELAY_MS = 1000

/**
 * Capture a photo from the device camera (the Surface's built-in webcam) and
 * save it to the screensaver folder. The photo joins the screensaver rotation
 * immediately. Uses getUserMedia in the renderer — the same pattern as receipt
 * scanning — and sends base64 JPEG to the main process via screensaver:savePhoto.
 *
 * The preview watchdogs itself: a watchdog samples the presented-frame counter
 * and re-acquires the stream when frames stop (driver suspend, another app
 * grabbing the camera, a track that ended). autoPlay alone is not trusted —
 * Chromium intermittently leaves the element paused on the last frame, so an
 * explicit play() follows every srcObject assignment.
 */
export function CameraCaptureDialog({
  open,
  onClose
}: {
  open: boolean
  onClose: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const liveRef = useRef(false)
  const [cameraError, setCameraError] = useState(false)
  const [live, setLive] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [caption, setCaption] = useState('')
  const [retryNonce, setRetryNonce] = useState(0)
  const toasts = useToasts()

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let stream: MediaStream | null = null
    let sampler: number | null = null
    let retryTimer: number | null = null
    let attempts = 0
    let lastFrames = -1
    let stalledSamples = 0

    setCameraError(false)
    liveRef.current = false
    setLive(false)

    const markLive = (): void => {
      attempts = 0 // frames are flowing — the retry budget resets
      stalledSamples = 0
      if (!liveRef.current) {
        liveRef.current = true
        setLive(true)
      }
    }

    const markDead = (): void => {
      if (liveRef.current) {
        liveRef.current = false
        setLive(false)
      }
    }

    const stopSampler = (): void => {
      if (sampler !== null) {
        clearInterval(sampler)
        sampler = null
      }
    }

    const stopStream = (): void => {
      stopSampler()
      stream?.getTracks().forEach((t) => t.stop())
      stream = null
      streamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
    }

    const scheduleAcquire = (delayMs: number): void => {
      if (retryTimer !== null) clearTimeout(retryTimer)
      retryTimer = window.setTimeout(() => {
        retryTimer = null
        acquire()
      }, delayMs)
    }

    /** Frames stopped arriving — drop the dead stream and get a fresh one. */
    const onStall = (): void => {
      if (cancelled) return
      markDead()
      stopStream()
      scheduleAcquire(REACQUIRE_DELAY_MS)
    }

    /** The track ended or the stream went inactive — same recovery as a stall. */
    const onStreamLost = (): void => {
      if (cancelled) return
      markDead()
      stopStream()
      scheduleAcquire(REACQUIRE_DELAY_MS)
    }

    const sample = (): void => {
      const video = videoRef.current
      if (cancelled || !video || !stream) return
      // Electron throttles frame production while the window is hidden or
      // occluded — that is not a frozen camera, so don't count those samples.
      if (document.visibilityState !== 'visible') {
        stalledSamples = 0
        return
      }
      if (typeof video.getVideoPlaybackQuality !== 'function') return
      const total = video.getVideoPlaybackQuality().totalVideoFrames
      if (total === lastFrames) {
        stalledSamples += 1
        if (stalledSamples >= STALL_SAMPLES) onStall()
      } else {
        lastFrames = total
        markLive()
      }
    }

    const attach = (s: MediaStream): void => {
      stream = s
      streamRef.current = s
      const video = videoRef.current
      if (video) {
        video.srcObject = s
        // autoPlay alone intermittently leaves the element paused on the last
        // frame in Chromium; an explicit play() is the reliable trigger.
        video.play().catch(() => {})
      }
      s.getTracks().forEach((t) => t.addEventListener('ended', onStreamLost))
      s.addEventListener('inactive', onStreamLost)
      lastFrames = -1
      stalledSamples = 0
      stopSampler()
      sampler = window.setInterval(sample, SAMPLE_MS)
    }

    const acquire = (): void => {
      if (cancelled) return
      attempts += 1
      if (attempts > MAX_ATTEMPTS) {
        setCameraError(true)
        return
      }
      navigator.mediaDevices
        .getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
        .then((s) => {
          if (cancelled) {
            s.getTracks().forEach((t) => t.stop())
            return
          }
          attach(s)
        })
        .catch(() => {
          if (cancelled) return
          // The driver may still be releasing the camera — back off and retry
          // within the budget before giving up.
          if (attempts < MAX_ATTEMPTS) scheduleAcquire(REACQUIRE_DELAY_MS)
          else setCameraError(true)
        })
    }

    acquire()

    return () => {
      cancelled = true
      if (retryTimer !== null) clearTimeout(retryTimer)
      stopStream()
      markDead()
    }
    // retryNonce re-runs the whole acquisition when the user taps Retry.
  }, [open, retryNonce])

  const retry = (): void => {
    setCameraError(false)
    setRetryNonce((n) => n + 1)
  }

  const capture = async (): Promise<void> => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !liveRef.current || capturing) return
    setCapturing(true)
    try {
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1800 / Math.max(video.videoWidth, video.videoHeight))
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      // Mirror the preview so the captured photo matches what the user saw.
      ctx.translate(canvas.width, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
      const result = await ipcInvoke('screensaver:savePhoto', {
        data,
        caption: caption.trim() || undefined
      })
      toasts.push(`Photo saved: ${result.name}`)
      setCaption('')
      onClose()
    } catch {
      toasts.push('Failed to save photo — is a screensaver folder set?')
    } finally {
      setCapturing(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Take a photo">
      <div className="flex flex-col gap-3">
        {cameraError ? (
          <>
            <p className="text-base font-semibold text-ink-soft">
              The camera stopped responding. Make sure the Surface camera is connected and not in use by another app.
            </p>
            <BigButton onClick={retry}>
              <span className="flex items-center justify-center gap-2">
                <RepeatIcon size={22} /> Retry camera
              </span>
            </BigButton>
          </>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="max-h-[50vh] w-full rounded-2xl bg-ink/80 object-contain"
            style={{ transform: 'scaleX(-1)' }}
          />
        )}
        {!cameraError && (
          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Caption (optional)"
            maxLength={200}
            className="min-h-12 w-full rounded-xl border border-line bg-paper px-4 text-base font-semibold outline-none placeholder:text-ink-faint focus:border-ember"
          />
        )}
        <div className="flex gap-3">
          {!cameraError && (
            <BigButton onClick={capture} disabled={capturing || !live} className="flex-1">
              <span className="flex items-center justify-center gap-2">
                <CameraIcon size={22} /> {capturing ? 'Saving…' : live ? 'Capture' : 'Connecting…'}
              </span>
            </BigButton>
          )}
          <BigButton variant="ghost" onClick={onClose}>
            <span className="flex items-center gap-2">
              <XIcon size={20} /> Cancel
            </span>
          </BigButton>
        </div>
        <p className="text-sm text-ink-faint">
          Photos are saved to the screensaver folder and appear in the rotation.
        </p>
      </div>
    </Dialog>
  )
}
