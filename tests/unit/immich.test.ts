import { describe, expect, it, beforeEach } from 'vitest'
import { mkdtempSync, existsSync, readFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createImmichService,
  immichListPhotos,
  type ImmichTransport
} from '../../src/main/services/immichService'
import type { SettingsService } from '../../src/main/services/settingsService'

/**
 * Immich pull against a stub transport — no live Immich. The stub models the
 * four endpoints the service uses and checks the x-api-key header itself, so
 * key validation is tested the way the server would do it.
 */

interface StubAsset {
  id: string
  type: string
  isArchived?: boolean
  updatedAt: string
  bytes: Buffer
  contentType?: string
}

const GOOD_KEY = 'good-key'

function stubImmich(assets: Map<string, StubAsset>, opts: { apiKey?: string; pingStatus?: number } = {}): ImmichTransport {
  const apiKey = opts.apiKey ?? GOOD_KEY
  return async (url, init) => {
    const u = new URL(url)
    const path = u.pathname
    if (path === '/api/server/ping') {
      return new Response(JSON.stringify({ res: 'pong' }), { status: opts.pingStatus ?? 200 })
    }
    const key = new Headers(init?.headers).get('x-api-key')
    if (key !== apiKey) return new Response('unauthorized', { status: 401 })
    if (path === '/api/users/me') {
      return new Response(JSON.stringify({ id: 'u1', email: 'alice@example.com' }), { status: 200 })
    }
    if (path === '/api/search/metadata') {
      const items = [...assets.values()].map((a) => ({
        id: a.id,
        type: a.type,
        isArchived: a.isArchived ?? false,
        updatedAt: a.updatedAt
      }))
      return new Response(JSON.stringify({ assets: { items, total: items.length, count: items.length } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    }
    const thumb = /^\/api\/assets\/([^/]+)\/thumbnail$/.exec(path)
    if (thumb) {
      const asset = assets.get(decodeURIComponent(thumb[1]))
      if (!asset) return new Response('not found', { status: 404 })
      return new Response(new Uint8Array(asset.bytes), {
        status: 200,
        headers: { 'Content-Type': asset.contentType ?? 'image/jpeg' }
      })
    }
    return new Response('nope', { status: 404 })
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

/** Seed credentials directly, the way a completed connect() would have. */
function seedCredentials(settings: SettingsService & { store: Map<string, string> }): void {
  settings.setRaw('screensaver.immich.url', 'http://immich:2283')
  settings.setRaw('screensaver.immich.apiKeyEnc', Buffer.from(`plain:${GOOD_KEY}`).toString('base64'))
}

const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwA//9k=', 'base64')

const asset = (id: string, over: Partial<StubAsset> = {}): StubAsset => ({
  id,
  type: 'IMAGE',
  updatedAt: '2026-12-19T10:00:00.000Z',
  bytes: JPEG,
  ...over
})

describe('immichService', () => {
  let cacheDir: string
  beforeEach(() => {
    cacheDir = mkdtempSync(join(tmpdir(), 'osl-immich-'))
    return () => rmSync(cacheDir, { recursive: true, force: true })
  })

  it('connect probes the server and the key, and stores both on success', async () => {
    const settings = settingsStub()
    const svc = createImmichService({ settings, cacheDir })
    await svc.connect({ url: 'http://immich:2283/', apiKey: GOOD_KEY }, stubImmich(new Map()))
    expect(svc.getStatus().configured).toBe(true)
    expect(svc.getStatus().url).toBe('http://immich:2283') // trailing slash normalized away
    expect(settings.store.get('screensaver.immich.apiKeyEnc')).not.toContain(GOOD_KEY) // encrypted, not raw
  })

  it('connect rejects a bad key and stores nothing', async () => {
    const settings = settingsStub()
    const svc = createImmichService({ settings, cacheDir })
    await expect(svc.connect({ url: 'http://immich:2283', apiKey: 'wrong' }, stubImmich(new Map()))).rejects.toThrow(
      /rejected the API key/
    )
    expect(svc.getStatus().configured).toBe(false)
    expect(settings.store.size).toBe(0)
  })

  it('connect rejects a URL where no Immich answers', async () => {
    const settings = settingsStub()
    const svc = createImmichService({ settings, cacheDir })
    await expect(
      svc.connect({ url: 'http://immich:2283', apiKey: GOOD_KEY }, stubImmich(new Map(), { pingStatus: 404 }))
    ).rejects.toThrow(/No Immich server answered/)
    expect(settings.store.size).toBe(0)
  })

  it('connect refuses a non-http URL and an empty key', async () => {
    const svc = createImmichService({ settings: settingsStub(), cacheDir })
    await expect(svc.connect({ url: 'ftp://immich', apiKey: GOOD_KEY }, stubImmich(new Map()))).rejects.toThrow(/http\(s\)/)
    await expect(svc.connect({ url: 'http://immich:2283', apiKey: '  ' }, stubImmich(new Map()))).rejects.toThrow(/empty/)
  })

  it('pull downloads new photos, skips videos and archived, and removes vanished ones', async () => {
    const settings = settingsStub()
    seedCredentials(settings)
    const svc = createImmichService({ settings, cacheDir })
    const remote = new Map<string, StubAsset>([
      ['a1b2c3d4-0001-4000-8000-000000000001', asset('a1b2c3d4-0001-4000-8000-000000000001')],
      ['a1b2c3d4-0002-4000-8000-000000000002', asset('a1b2c3d4-0002-4000-8000-000000000002', { type: 'VIDEO' })],
      ['a1b2c3d4-0003-4000-8000-000000000003', asset('a1b2c3d4-0003-4000-8000-000000000003', { isArchived: true })]
    ])
    const transport = stubImmich(remote)

    const changed1 = await svc.pull(transport)
    expect(changed1).toBe(1) // only the plain IMAGE
    const file = 'a1b2c3d4-0001-4000-8000-000000000001.jpg'
    expect(existsSync(join(cacheDir, file))).toBe(true)
    expect(readFileSync(join(cacheDir, file)).equals(JPEG)).toBe(true)
    expect(svc.getStatus().cachedCount).toBe(1)
    expect(svc.getStatus().lastSyncedAt).not.toBeNull()

    // unchanged etag → no re-download
    const changed2 = await svc.pull(transport)
    expect(changed2).toBe(0)

    // etag change → re-download
    remote.get('a1b2c3d4-0001-4000-8000-000000000001')!.updatedAt = '2026-12-19T11:00:00.000Z'
    const changed3 = await svc.pull(transport)
    expect(changed3).toBe(1)

    // vanish remotely → removed locally, sidecar included
    remote.clear()
    const changed4 = await svc.pull(transport)
    expect(changed4).toBe(1)
    expect(existsSync(join(cacheDir, file))).toBe(false)
    expect(readdirSync(cacheDir).filter((f) => f.startsWith('.immich-'))).toEqual([])
    expect(svc.listCache()).toEqual([])
  })

  it('pull keeps the file extension the server actually sent', async () => {
    const settings = settingsStub()
    seedCredentials(settings)
    const svc = createImmichService({ settings, cacheDir })
    const id = 'a1b2c3d4-0004-4000-8000-000000000004'
    const remote = new Map<string, StubAsset>([[id, asset(id, { contentType: 'image/webp' })]])
    await svc.pull(stubImmich(remote))
    expect(existsSync(join(cacheDir, `${id}.webp`))).toBe(true)
  })

  it('pull skips hostile asset ids instead of writing them into the cache', async () => {
    const settings = settingsStub()
    seedCredentials(settings)
    const svc = createImmichService({ settings, cacheDir })
    const remote = new Map<string, StubAsset>([
      ['a1b2c3d4-0005-4000-8000-000000000005', asset('a1b2c3d4-0005-4000-8000-000000000005')],
      ['../../evil', asset('../../evil')]
    ])
    const changed = await svc.pull(stubImmich(remote))
    expect(changed).toBe(1)
    expect(readdirSync(cacheDir).some((f) => f.includes('evil'))).toBe(false)
  })

  it('pull records lastError and rethrows when the server fails', async () => {
    const settings = settingsStub()
    seedCredentials(settings)
    const svc = createImmichService({ settings, cacheDir })
    const failing: ImmichTransport = async () => new Response('boom', { status: 500 })
    await expect(svc.pull(failing)).rejects.toThrow(/HTTP 500/)
    expect(svc.getStatus().lastError).toMatch(/HTTP 500/)
  })

  it('pull is a no-op when Immich is not configured', async () => {
    const svc = createImmichService({ settings: settingsStub(), cacheDir })
    expect(await svc.pull(stubImmich(new Map()))).toBe(0)
  })

  it('disconnect clears the keys and the cache', async () => {
    const settings = settingsStub()
    seedCredentials(settings)
    const svc = createImmichService({ settings, cacheDir })
    const id = 'a1b2c3d4-0006-4000-8000-000000000006'
    await svc.pull(stubImmich(new Map([[id, asset(id)]])))
    expect(svc.getStatus().cachedCount).toBe(1)
    svc.disconnect()
    expect(svc.getStatus().configured).toBe(false)
    expect(settings.store.size).toBe(0)
    expect(readdirSync(cacheDir)).toEqual([])
  })
})

describe('immichListPhotos', () => {
  it('reads items defensively and skips malformed entries', async () => {
    const transport = stubImmich(new Map())
    const fn = async (path: string, init?: RequestInit): Promise<Response> => {
      if (path === '/api/search/metadata') {
        return new Response(
          JSON.stringify({
            assets: {
              items: [
                { id: 'a1b2c3d4-0007-4000-8000-000000000007', type: 'IMAGE', updatedAt: '2026-12-19T10:00:00.000Z' },
                { id: 42, type: 'IMAGE' }, // malformed id
                { type: 'IMAGE' }, // no id
                { id: 'a1b2c3d4-0008-4000-8000-000000000008', type: 'VIDEO' }
              ]
            }
          }),
          { status: 200 }
        )
      }
      return transport(`http://immich:2283${path}`, init)
    }
    const photos = await immichListPhotos(fn)
    expect(photos).toEqual([{ id: 'a1b2c3d4-0007-4000-8000-000000000007', etag: '2026-12-19T10:00:00.000Z' }])
  })
})
