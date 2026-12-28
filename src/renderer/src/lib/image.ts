/**
 * Canvas image helpers shared by the renderer's capture paths. The
 * video-frame → JPEG and blob → JPEG conversions were hand-copied in
 * CameraCaptureDialog and GroceriesView's CameraModal (ADR-0008); the avatar
 * square-crop in SettingsSheet is deliberately NOT here — PNG 256×256
 * center-crop is a different operation, not a parameter of these.
 */

/**
 * Draw the current video frame to a canvas and return JPEG base64 (no data:
 * prefix). `mirror` matches a CSS-mirrored preview so the saved photo is what
 * the user saw. Returns null when the element has no frame yet or canvas 2D is
 * unavailable.
 */
export function videoFrameToJpeg(
  video: HTMLVideoElement,
  opts: { maxDim?: number; mirror?: boolean } = {}
): string | null {
  const maxDim = opts.maxDim ?? 1800
  if (!video.videoWidth) return null
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  if (opts.mirror) {
    ctx.translate(canvas.width, 0)
    ctx.scale(-1, 1)
  }
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
}

/** Downscale any image blob to a JPEG base64 payload (no data: prefix) for IPC/upload. */
export async function imageBlobToJpeg(blob: Blob, maxDim = 1800): Promise<string> {
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]
  } finally {
    bitmap.close()
  }
}
