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

/**
 * Remux-only pipeline: copy the camera's H.264 video into MPEG-TS on stdout.
 * No transcode = near-zero CPU. SPS/PPS repeated on keyframes so a tile can
 * join an already-running stream.
 */
export function buildFfmpegArgs(url: string): string[] {
  const input = ffmpegInputUrl(url)
  // a Protect console's certificate is self-signed by design; ffmpeg 7 verifies
  // by default and would otherwise refuse the camera on the LAN it was given
  const tls = /^rtsps:\/\//i.test(input) ? ['-tls_verify', '0'] : []
  return [
    ...tls,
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
