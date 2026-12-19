/** Pure helpers for the camera service — no Electron imports so tests can run anywhere. */

export function isValidRtspUrl(url: string): boolean {
  if (!/^rtsps?:\/\/.+/i.test(url)) return false
  try {
    const parsed = new URL(url)
    return parsed.hostname.length > 0
  } catch {
    return false
  }
}

/**
 * The URL ffmpeg can actually open.
 *
 * A UniFi Protect console hands out `rtsps://…/<alias>?enableSrtp`, asking for
 * SRTP-encrypted RTP. ffmpeg cannot negotiate SRTP, and the console answers a
 * request that asks for it by closing the session — which surfaces as
 * `Failed reading RTSP data` and a tile that just says "unavailable". Without
 * the flag the same stream is plain RTP inside the TLS session, which ffmpeg
 * does handle.
 */
export function ffmpegInputUrl(url: string): string {
  const trimmed = url.trim()
  if (!/^rtsps:\/\//i.test(trimmed)) return trimmed
  try {
    const parsed = new URL(trimmed)
    parsed.searchParams.delete('enableSrtp')
    const query = parsed.searchParams.toString()
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}${query ? `?${query}` : ''}`
  } catch {
    return trimmed
  }
}

/** ffmpeg 7 verifies TLS by default; a Protect console's cert is self-signed. */
export function tlsArgs(url: string): string[] {
  return /^rtsps:\/\//i.test(ffmpegInputUrl(url)) ? ['-tls_verify', '0'] : []
}

/** The codec ffmpeg names in its stream banner, e.g. "Video: hevc (Main)" → hevc. */
export function parseVideoCodec(stderr: string): string | null {
  const match = /Video:\s*([a-z0-9_]+)/i.exec(stderr)
  return match ? match[1].toLowerCase() : null
}

/** A browser can decode H.264; anything else has to be transcoded on the wall. */
export function needsTranscode(codec: string | null): boolean {
  return codec !== null && codec !== 'h264'
}

/**
 * Remux-only pipeline: copy the camera's H.264 video into MPEG-TS on stdout.
 * No transcode = near-zero CPU. SPS/PPS repeated on keyframes so a tile can
 * join an already-running stream.
 */
export function buildFfmpegArgs(url: string): string[] {
  const input = ffmpegInputUrl(url)
  return [
    ...tlsArgs(url),
    '-rtsp_transport', 'tcp',
    '-fflags', 'nobuffer',
    '-flags', 'low_delay',
    '-i', input,
    '-map', '0:v:0',
    '-c:v', 'copy',
    '-bsf:v', 'dump_extra=freq=keyframe',
    '-an',
    '-f', 'mpegts',
    '-mpegts_flags', 'resend_headers',
    'pipe:1'
  ]
}

/**
 * The same stream, re-encoded to H.264 because the display cannot decode what
 * the camera sends.
 *
 * UniFi Protect serves H.265 from cameras configured for it, and mpegts.js on
 * Chromium plays H.264 only — copying an HEVC stream produces a tile that never
 * shows a frame. `ultrafast`/`zerolatency` keeps the delay and the CPU low in a
 * low-resolution stream; the header is repeated on every keyframe so a tile that
 * joins late still starts.
 */
export function buildTranscodeArgs(url: string): string[] {
  return [
    ...tlsArgs(url),
    '-rtsp_transport', 'tcp',
    '-fflags', 'nobuffer',
    '-flags', 'low_delay',
    '-i', ffmpegInputUrl(url),
    '-map', '0:v:0',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-tune', 'zerolatency',
    '-profile:v', 'main',
    '-pix_fmt', 'yuv420p',
    '-g', '48',
    '-b:v', '2500k',
    '-maxrate', '2500k',
    '-bufsize', '4000k',
    '-bsf:v', 'dump_extra=freq=keyframe',
    '-an',
    '-f', 'mpegts',
    '-mpegts_flags', 'resend_headers',
    'pipe:1'
  ]
}
