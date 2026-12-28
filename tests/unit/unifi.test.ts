import { describe, expect, it } from 'vitest'
import {
  createUnifiService,
  parseConsoleHost,
  streamUrlFrom,
  type UnifiFetchJson
} from '../../src/main/services/unifiService'
import type { SettingsService } from '../../src/main/services/settingsService'
import { AppError } from '../../src/main/services/errors'

const CAMERAS = '/proxy/protect/integration/v1/cameras'

/**
 * The shapes below are what a real console answers, which is the point: the
 * camera list carries no stream URL (the integration API exposes it per camera
 * from /rtsps-stream), so a service that filters on `rtspsUrl` finds nothing on
 * a household full of working cameras.
 */
const cameraList = [
  { id: 'cam-front', name: 'Front Door', modelKey: 'G4Doorbell', state: 'CONNECTED' },
  { id: 'cam-yard', name: 'Backyard', modelKey: 'G5Bullet', state: 'DISCONNECTED' },
  { id: 'cam-rtsp-off', name: 'Garage', modelKey: 'G3Flex', state: 'CONNECTED' },
  { id: 'cam-direct', name: 'Shed', modelKey: 'G3Flex', state: 'CONNECTED', rtspsUrl: 'rtsps://10.0.0.9:7441/direct' }
]

const streams: Record<string, unknown> = {
  'cam-front': {
    high: 'rtsps://192.168.1.2:7441/front-high?enableSrtp',
    medium: 'rtsps://192.168.1.2:7441/front-medium?enableSrtp',
    low: 'rtsps://192.168.1.2:7441/front-low?enableSrtp'
  },
  // RTSP not switched on for this camera in Protect
  'cam-rtsp-off': {},
  'cam-yard': 'rtsps://192.168.1.3:7441/yard?enableSrtp'
}

function stubTransport(calls: string[] = []): UnifiFetchJson {
  return async (_host, apiKey, path) => {
    calls.push(path)
    if (apiKey !== 'test-api-key-123') throw new AppError('UNIFI_AUTH', 'Invalid UniFi API key')
    if (path === CAMERAS) return cameraList
    const id = /\/cameras\/([^/]+)\/rtsps-stream$/.exec(path)?.[1]
    if (id) return streams[decodeURIComponent(id)] ?? {}
    throw new AppError('UNIFI_ERROR', `unexpected path ${path}`)
  }
}

function settingsStub(): SettingsService & { store: Map<string, string> } {
  const store = new Map<string, string>()
  return {
    store,
    getRaw: (key: string) => store.get(key) ?? null,
    setRaw: (key: string, value: string) => void store.set(key, value),
    deleteRaw: (key: string) => void store.delete(key),
    getAll: () => ({}) as never,
    set: () => ({}) as never,
    apply: () => {},
    onApply: () => {},
  } as SettingsService & { store: Map<string, string> }
}

describe('parseConsoleHost', () => {
  it('splits a plain address, a port, and a bracketed IPv6 literal', () => {
    expect(parseConsoleHost('192.168.1.1')).toEqual({ hostname: '192.168.1.1', port: 443 })
    expect(parseConsoleHost('192.168.1.1:8443')).toEqual({ hostname: '192.168.1.1', port: 8443 })
    expect(parseConsoleHost('[fd00::1]')).toEqual({ hostname: 'fd00::1', port: 443 })
    expect(parseConsoleHost('[fd00::1]:8443')).toEqual({ hostname: 'fd00::1', port: 8443 })
    expect(parseConsoleHost('unifi.local')).toEqual({ hostname: 'unifi.local', port: 443 })
  })
})

describe('streamUrlFrom', () => {
  it('prefers the highest quality stream the console offers', () => {
    expect(streamUrlFrom({ high: 'rtsps://h', medium: 'rtsps://m', low: 'rtsps://l' })).toBe('rtsps://h')
  })

  it('accepts a bare URL and digs through nesting', () => {
    expect(streamUrlFrom('rtsps://only')).toBe('rtsps://only')
    expect(streamUrlFrom({ streams: [{ low: 'rtsps://nested' }] })).toBe('rtsps://nested')
  })

  it('reports nothing when the console has no stream to give', () => {
    expect(streamUrlFrom({})).toBeNull()
    expect(streamUrlFrom(null)).toBeNull()
    expect(streamUrlFrom({ high: 'not-a-url' })).toBeNull()
  })
})

describe('unifiService', () => {
  it('rejects an invalid API key and stores nothing', async () => {
    const settings = settingsStub()
    const unifi = createUnifiService({ settings, addCamera: () => 'x', fetchJson: stubTransport() })
    await expect(unifi.connect({ host: '192.168.1.1', apiKey: 'wrong-key' })).rejects.toThrow(
      /Invalid UniFi API key/
    )
    expect(unifi.getStatus().configured).toBe(false)
    expect(settings.getRaw('unifi.host')).toBeNull()
  })

  it('discovers every camera on the console, not only the ones already carrying a stream URL', async () => {
    const unifi = createUnifiService({ settings: settingsStub(), addCamera: () => 'x', fetchJson: stubTransport() })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })
    const list = await unifi.listCameras()
    expect(list.map((c) => c.id)).toEqual(['cam-front', 'cam-yard', 'cam-rtsp-off', 'cam-direct'])
  })

  it('reads connectivity from the state field rather than assuming online', async () => {
    const unifi = createUnifiService({ settings: settingsStub(), addCamera: () => 'x', fetchJson: stubTransport() })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })
    const list = await unifi.listCameras()
    expect(list.find((c) => c.id === 'cam-front')?.online).toBe(true)
    expect(list.find((c) => c.id === 'cam-yard')?.online).toBe(false)
    expect(list[0]).toMatchObject({ name: 'Front Door', model: 'G4Doorbell', imported: false })
  })

  it('resolves an imported camera stream from the console and stores it encrypted', async () => {
    const settings = settingsStub()
    const added: { name: string; url: string }[] = []
    const unifi = createUnifiService({
      settings,
      addCamera: (name, url) => {
        added.push({ name, url })
        return `local-${added.length}`
      },
      fetchJson: stubTransport()
    })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })

    const { cameraId } = await unifi.importCamera('cam-front')
    expect(cameraId).toBe('local-1')
    expect(added).toEqual([
      { name: 'Front Door', url: 'rtsps://192.168.1.2:7441/front-high?enableSrtp' }
    ])
    expect((await unifi.listCameras()).find((c) => c.id === 'cam-front')?.imported).toBe(true)
  })

  it('uses a stream URL the camera already carries, without a second request', async () => {
    const calls: string[] = []
    const added: { name: string; url: string }[] = []
    const unifi = createUnifiService({
      settings: settingsStub(),
      addCamera: (name, url) => {
        added.push({ name, url })
        return 'local-1'
      },
      fetchJson: stubTransport(calls)
    })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })
    calls.length = 0
    await unifi.importCamera('cam-direct')
    expect(added[0].url).toBe('rtsps://10.0.0.9:7441/direct')
    expect(calls).toEqual([CAMERAS]) // the list only — no stream lookup
  })

  it('refuses a camera with RTSP switched off, naming the fix', async () => {
    const unifi = createUnifiService({ settings: settingsStub(), addCamera: () => 'x', fetchJson: stubTransport() })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })
    await expect(unifi.importCamera('cam-rtsp-off')).rejects.toThrow(/turn on RTSP/i)
  })

  it('repoints an imported camera when the console hands out a new alias', async () => {
    const repointed: { cameraId: string; url: string }[] = []
    const added: string[] = []
    const unifi = createUnifiService({
      settings: settingsStub(),
      addCamera: () => {
        added.push('local-1')
        return 'local-1'
      },
      hasCamera: () => true,
      setCameraUrl: (cameraId, url) => repointed.push({ cameraId, url }),
      fetchJson: stubTransport()
    })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })

    await unifi.importCamera('cam-front')
    // a second import resolves the stream again, so a rotated alias is picked up
    expect((await unifi.importCamera('cam-front')).cameraId).toBe('local-1')
    expect(added).toHaveLength(1)
    // the first import creates the camera, the second repoints it: one repoint,
    // and no second camera added
    expect(repointed).toEqual([
      { cameraId: 'local-1', url: 'rtsps://192.168.1.2:7441/front-high?enableSrtp' }
    ])
  })

  it('re-imports a camera whose local copy was deleted instead of returning the dead id', async () => {
    const added: string[] = []
    // the camera store: addCamera creates a row, the user can delete it later
    const stored = new Set<string>()
    const unifi = createUnifiService({
      settings: settingsStub(),
      addCamera: (name) => {
        added.push(name)
        const id = `local-${added.length}`
        stored.add(id)
        return id
      },
      hasCamera: (id) => stored.has(id),
      fetchJson: stubTransport()
    })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })

    const first = await unifi.importCamera('cam-front')
    expect(first.cameraId).toBe('local-1')
    // a second tap is idempotent while the camera is still there
    expect((await unifi.importCamera('cam-front')).cameraId).toBe('local-1')
    expect(added).toHaveLength(1)

    // the user deleted the camera in the picker: the map must not hand back a ghost
    stored.delete('local-1')
    expect((await unifi.listCameras()).find((c) => c.id === 'cam-front')?.imported).toBe(false)
    const again = await unifi.importCamera('cam-front')
    expect(again.cameraId).toBe('local-2')
    expect(added).toHaveLength(2)
    expect((await unifi.importCamera('cam-front')).cameraId).toBe('local-2')
  })

  it('normalizes host input: strips scheme and path, keeps the port, rejects garbage', async () => {
    const unifi = createUnifiService({ settings: settingsStub(), addCamera: () => 'x', fetchJson: stubTransport() })
    expect((await unifi.connect({ host: 'https://192.168.1.1:8443/', apiKey: 'test-api-key-123' })).host).toBe(
      '192.168.1.1:8443'
    )
    expect((await unifi.connect({ host: '[fd00::1]:8443', apiKey: 'test-api-key-123' })).host).toBe('[fd00::1]:8443')
    await expect(unifi.connect({ host: 'not a host', apiKey: 'test-api-key-123' })).rejects.toThrow(/host/)
  })

  it('handles { cameras: [...] } wrapper responses', async () => {
    const unifi = createUnifiService({
      settings: settingsStub(),
      addCamera: () => 'x',
      fetchJson: async () => ({ cameras: cameraList })
    })
    expect((await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })).host).toBe('192.168.1.1')
    expect((await unifi.listCameras()).length).toBe(4)
  })

  it('disconnect wipes credentials and the import map', async () => {
    const settings = settingsStub()
    const unifi = createUnifiService({ settings, addCamera: () => 'local-1', fetchJson: stubTransport() })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })
    await unifi.importCamera('cam-front')
    expect(settings.getRaw('unifi.imports.v1')).not.toBeNull()

    unifi.disconnect()
    expect(unifi.getStatus().configured).toBe(false)
    expect(settings.getRaw('unifi.imports.v1')).toBeNull()
    await expect(unifi.listCameras()).rejects.toThrow(/not found/i)
  })

  it('reports an unknown camera rather than silently doing nothing', async () => {
    const unifi = createUnifiService({ settings: settingsStub(), addCamera: () => 'x', fetchJson: stubTransport() })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })
    await expect(unifi.importCamera('cam-ghost')).rejects.toThrow(/not found/i)
  })
})

describe('recentMotion', () => {
  const EVENTS = '/proxy/protect/integration/v1/events'

  function motionTransport(events: unknown, calls: string[] = []): UnifiFetchJson {
    return async (_host, apiKey, path) => {
      calls.push(path)
      if (apiKey !== 'test-api-key-123') throw new AppError('UNIFI_AUTH', 'Invalid UniFi API key')
      if (path === CAMERAS) return cameraList
      const id = /\/cameras\/([^/]+)\/rtsps-stream$/.exec(path)?.[1]
      if (id) return streams[decodeURIComponent(id)] ?? {}
      if (path.startsWith(EVENTS)) return events
      throw new AppError('UNIFI_ERROR', `unexpected path ${path}`)
    }
  }

  async function connectedUnifi(events: unknown) {
    const calls: string[] = []
    const stored = new Set<string>()
    const unifi = createUnifiService({
      settings: settingsStub(),
      addCamera: () => {
        const id = `local-${stored.size + 1}`
        stored.add(id)
        return id
      },
      hasCamera: (id) => stored.has(id),
      fetchJson: motionTransport(events, calls)
    })
    await unifi.connect({ host: '192.168.1.1', apiKey: 'test-api-key-123' })
    return { unifi, calls, stored }
  }

  it('reports not configured without touching the console', async () => {
    const unifi = createUnifiService({
      settings: settingsStub(),
      addCamera: () => 'x',
      fetchJson: () => Promise.reject(new Error('must not fetch'))
    })
    await expect(unifi.recentMotion({})).resolves.toEqual({ configured: false, events: [] })
  })

  it('maps Protect events to the local cameras they were imported as, newest first', async () => {
    const now = Date.now()
    const { unifi } = await connectedUnifi([
      { id: 'e1', type: 'motion', camera: 'cam-front', start: now - 60_000 },
      { id: 'e2', type: 'smart', camera: 'cam-yard', start: now - 30_000 },
      { id: 'e3', type: 'motion', camera: 'cam-front', start: now - 10_000 }
    ])
    await unifi.importCamera('cam-front') // local-1
    await unifi.importCamera('cam-yard') // local-2

    const res = await unifi.recentMotion({ withinMinutes: 30 })
    expect(res.configured).toBe(true)
    expect(res.events.map((e) => [e.cameraId, e.type])).toEqual([
      ['local-1', 'motion'],
      ['local-2', 'smart'],
      ['local-1', 'motion']
    ])
    expect(res.events[0].at).toBe(new Date(now - 10_000).toISOString())
  })

  it('drops events for cameras never imported or whose local copy was deleted', async () => {
    const now = Date.now()
    const { unifi, stored } = await connectedUnifi([
      { id: 'e1', type: 'motion', camera: 'cam-front', start: now - 10_000 },
      { id: 'e2', type: 'motion', camera: 'cam-ghost', start: now - 5_000 },
      { id: 'e3', type: 'ring', camera: 'cam-yard', start: now - 1_000 }
    ])
    await unifi.importCamera('cam-front') // local-1
    await unifi.importCamera('cam-yard') // local-2
    stored.delete('local-1') // the user deleted the front camera from the picker

    const res = await unifi.recentMotion({})
    expect(res.events.map((e) => e.cameraId)).toEqual(['local-2'])
    expect(res.events[0].type).toBe('ring')
  })

  it('accepts the { events: [...] } wrapper and a nested camera id, skipping malformed entries', async () => {
    const now = Date.now()
    const { unifi } = await connectedUnifi({
      events: [
        { id: 'e1', type: 'motion', camera: { id: 'cam-front' }, start: now - 5_000 },
        { id: 'e2', type: 'motion', start: now - 4_000 }, // no camera
        { id: 'e3', type: 'motion', camera: 'cam-front' } // no start
      ]
    })
    await unifi.importCamera('cam-front')

    const res = await unifi.recentMotion({})
    expect(res.events).toHaveLength(1)
    expect(res.events[0]).toMatchObject({ cameraId: 'local-1', unifiCameraId: 'cam-front' })
  })

  it('asks the console for exactly the lookback window it was given', async () => {
    const { unifi, calls } = await connectedUnifi([])
    await unifi.importCamera('cam-front')
    calls.length = 0

    await unifi.recentMotion({ withinMinutes: 45 })
    const path = calls.find((p) => p.startsWith(EVENTS))!
    const start = Number(/[?&]start=(\d+)/.exec(path)![1])
    const end = Number(/[?&]end=(\d+)/.exec(path)![1])
    expect(end - start).toBe(45 * 60_000)
  })
})

describe('nativeIdFor', () => {
  it('reverse-looks-up the UniFi-native id for a locally imported camera', () => {
    const settings = settingsStub()
    settings.store.set('unifi.imports.v1', JSON.stringify({ 'unifi-cam-1': 'local-cam-1', 'unifi-cam-2': 'local-cam-2' }))
    const unifi = createUnifiService({ settings, addCamera: () => 'x', fetchJson: stubTransport() })
    expect(unifi.nativeIdFor('local-cam-2')).toBe('unifi-cam-2')
    expect(unifi.nativeIdFor('local-cam-1')).toBe('unifi-cam-1')
  })

  it('returns null for a camera that was not imported, and for a corrupt map', () => {
    const settings = settingsStub()
    const unifi = createUnifiService({ settings, addCamera: () => 'x', fetchJson: stubTransport() })
    expect(unifi.nativeIdFor('nope')).toBeNull()
    settings.store.set('unifi.imports.v1', '{corrupt')
    expect(unifi.nativeIdFor('local-cam-1')).toBeNull()
  })
})
