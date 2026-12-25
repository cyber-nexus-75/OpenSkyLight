import { useEffect, useRef, useState } from 'react'
import { ipcInvoke } from '../../api/client'
import { BigButton, Dialog } from '../../components/ui'
import { CameraIcon, XIcon } from '../../components/icons'
import { useToasts } from '../../stores/toastStore'

/**
 * Capture a photo from the device camera (the Surface's built-in webcam) and
 * save it to the screensaver folder. The photo joins the screensaver rotation
 * immediately. Uses getUserMedia in the renderer — the same pattern as receipt
 * scanning — and sends base64 JPEG to the main process via screensaver:savePhoto.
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
  const [cameraError, setCameraError] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [caption, setCaption] = useState('')
  const toasts = useToasts()

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setCameraError(false)
    navigator.mediaDevices
      .getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) videoRef.current.srcObject = stream
      })
      .catch(() => setCameraError(true))
    return () => {
      cancelled = true
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [open])

  const capture = async (): Promise<void> => {
    const video = videoRef.current
    if (!video || !video.videoWidth || capturing) return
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
          <p className="text-base font-semibold text-ink-soft">
            No camera found on this device. Make sure the Surface camera is connected and not in use by another app.
          </p>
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
            <BigButton onClick={capture} disabled={capturing} className="flex-1">
              <span className="flex items-center justify-center gap-2">
                <CameraIcon size={22} /> {capturing ? 'Saving…' : 'Capture'}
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
