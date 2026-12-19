import { describe, expect, it } from 'vitest'
import {
  buildFfmpegArgs,
  buildTranscodeArgs,
  ffmpegInputUrl,
  isValidRtspUrl,
  needsTranscode,
  parseVideoCodec,
  tlsVerifyRejected
} from '../../src/main/services/cameraArgs'
import { sanitizeLayout, TILE_SPECS } from '../../src/shared/home'

describe('isValidRtspUrl', () => {
  it('accepts rtsp and rtsps URLs with hosts', () => {
    expect(isValidRtspUrl('rtsp://192.168.1.50:554/stream1')).toBe(true)
    expect(isValidRtspUrl('rtsps://user:pa%40ss@cam.local/live')).toBe(true)
    expect(isValidRtspUrl('RTSP://CAM/UPPER')).toBe(true)
  })
  it('rejects everything else', () => {
    expect(isValidRtspUrl('http://example.com/stream')).toBe(false)
    expect(isValidRtspUrl('rtsp://')).toBe(false)
    expect(isValidRtspUrl('file:///etc/passwd')).toBe(false)
    expect(isValidRtspUrl('not a url')).toBe(false)
  })
})

describe('buildFfmpegArgs', () => {
  const args = buildFfmpegArgs('rtsp://cam/stream')
  it('remuxes without transcoding and writes MPEG-TS to stdout', () => {
    expect(args).toContain('-c:v')
    expect(args[args.indexOf('-c:v') + 1]).toBe('copy')
    expect(args[args.indexOf('-f') + 1]).toBe('mpegts')
    expect(args[args.length - 1]).toBe('pipe:1')
  })
  it('uses TCP transport and drops audio', () => {
    expect(args[args.indexOf('-rtsp_transport') + 1]).toBe('tcp')
    expect(args).toContain('-an')
  })
  it('passes the URL as a discrete argv entry (no shell interpolation)', () => {
    const evil = 'rtsp://cam/$(rm -rf /)" && echo pwned'
    expect(buildFfmpegArgs(evil)).toContain(evil)
  })
})

describe('camera tile config', () => {
  it('has a spec and survives sanitizeLayout', () => {
    expect(TILE_SPECS.camera.allowMultiple).toBe(true)
    const [tile] = sanitizeLayout([
      { id: 'c1', type: 'camera', x: 0, y: 0, w: 4, h: 3, config: { cameraId: 'cam-123' } }
    ])
    expect(tile.type).toBe('camera')
    expect(tile.config).toEqual({ cameraId: 'cam-123' })
  })
})

describe('the URL ffmpeg is actually given', () => {
  it('drops Protect\'s enableSrtp, which ffmpeg cannot negotiate', () => {
    expect(ffmpegInputUrl('rtsps://192.168.1.1:7441/abc123?enableSrtp')).toBe(
      'rtsps://192.168.1.1:7441/abc123'
    )
    // other query parameters are the user's business, not ours
    expect(ffmpegInputUrl('rtsps://cam/x?foo=1&enableSrtp&bar=2')).toBe('rtsps://cam/x?foo=1&bar=2')
  })

  it('leaves plain rtsp alone', () => {
    expect(ffmpegInputUrl('rtsp://cam/stream?enableSrtp')).toBe('rtsp://cam/stream?enableSrtp')
    expect(ffmpegInputUrl('  rtsp://cam/stream  ')).toBe('rtsp://cam/stream')
  })

  it('turns certificate verification off only for rtsps', () => {
    // a Protect console's certificate is self-signed; ffmpeg 7 refuses it
    const secure = buildFfmpegArgs('rtsps://192.168.1.1:7441/abc?enableSrtp')
    expect(secure.slice(0, 2)).toEqual(['-tls_verify', '0'])
    expect(secure[secure.indexOf('-i') + 1]).toBe('rtsps://192.168.1.1:7441/abc')

    const plain = buildFfmpegArgs('rtsp://cam/stream')
    expect(plain).not.toContain('-tls_verify')
    expect(plain[plain.indexOf('-i') + 1]).toBe('rtsp://cam/stream')
  })
})

describe('what the camera is sending', () => {
  it('reads the codec out of the stream banner', () => {
    expect(parseVideoCodec('  Stream #0:2: Video: hevc (Main), yuvj420p(pc, bt709), 960x720')).toBe('hevc')
    expect(parseVideoCodec('  Stream #0:0: Video: h264 (High), yuv420p, 1920x1080')).toBe('h264')
    expect(parseVideoCodec('  Stream #0:1: Video: mjpeg, yuvj422p')).toBe('mjpeg')
    expect(parseVideoCodec('Error opening input file rtsp://nope')).toBeNull()
  })

  it('transcodes anything a browser cannot decode, and copies h264', () => {
    expect(needsTranscode('hevc')).toBe(true)
    expect(needsTranscode('mjpeg')).toBe(true)
    expect(needsTranscode('h264')).toBe(false)
    // an unreadable probe is not a reason to transcode every camera
    expect(needsTranscode(null)).toBe(false)
  })
})

describe('the transcode pipeline', () => {
  const args = buildTranscodeArgs('rtsps://192.168.1.1:7441/abc?enableSrtp')

  it('re-encodes to H.264 and keeps the stream browser-friendly', () => {
    expect(args[args.indexOf('-c:v') + 1]).toBe('libx264')
    expect(args[args.indexOf('-preset') + 1]).toBe('ultrafast')
    expect(args[args.indexOf('-pix_fmt') + 1]).toBe('yuv420p')
    expect(args[args.indexOf('-profile:v') + 1]).toBe('main')
    expect(args[args.indexOf('-map') + 1]).toBe('0:v:0')
  })

  it('still drops audio and writes MPEG-TS to stdout', () => {
    expect(args).toContain('-an')
    expect(args[args.indexOf('-f') + 1]).toBe('mpegts')
    expect(args[args.length - 1]).toBe('pipe:1')
  })

  it('opens the same URL shape the copy pipeline does', () => {
    expect(args[0]).toBe('-tls_verify')
    expect(args[args.indexOf('-i') + 1]).toBe('rtsps://192.168.1.1:7441/abc')
  })
})

describe('the TLS bypass ffmpeg may refuse', () => {
  it('is recognized by the refusal ffmpeg actually prints', () => {
    // what the wall's bundled 7.0.2 says, one parse error and no stream at all
    expect(
      tlsVerifyRejected(
        'Option tls_verify not found.\nError opening input file rtsps://192.168.1.1:7441/abc.\nError opening input files: Option not found'
      )
    ).toBe(true)
    expect(tlsVerifyRejected('Connection timed out')).toBe(false)
    expect(tlsVerifyRejected('')).toBe(false)
    // the help text is not evidence: the same build lists the option and still
    // refuses it as an input option, so a help-text probe answered "yes"
    expect(tlsVerifyRejected('  -tls_verify <int> ED... Verify the peer certificate')).toBe(false)
  })

  it('omits the flag when the binary refused it', () => {
    const permitted = buildFfmpegArgs('rtsps://cam/x', true)
    expect(permitted.slice(0, 2)).toEqual(['-tls_verify', '0'])
    const refused = buildFfmpegArgs('rtsps://cam/x', false)
    expect(refused).not.toContain('-tls_verify')
    expect(refused[refused.indexOf('-i') + 1]).toBe('rtsps://cam/x')
    // the transcode pipeline follows the same rule
    expect(buildTranscodeArgs('rtsps://cam/x', false)).not.toContain('-tls_verify')
  })
})
