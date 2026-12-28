import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCompanionTokens } from '../../src/main/companion/companionTokens'
import { createCompanionServer, type CompanionServer } from '../../src/main/companion/companionServer'
import type { SettingsService } from '../../src/main/services/settingsService'
import type { AmbientDto } from '@shared/types'

/**
 * The ambient HTTP surface for non-interactive screens: the feed route, the
 * photo route, and the auth that guards both (token in the query, because a
 * Roku screensaver sends no headers).
 */

function settingsStub(companion = { enabled: true, port: 0 }): SettingsService {
  const store = new Map<string, string>()
  return {
    getRaw: (key: string) => store.get(key) ?? null,
    setRaw: (key: string, value: string) => void store.set(key, value),
    deleteRaw: (key: string) => void store.delete(key),
    getAll: () => ({ companion }) as never,
    set: () => ({}) as never,
    apply: () => {},
    onApply: () => {},
  } as SettingsService
}

const feed: AmbientDto = {
  generatedAt: '2026-06-10T15:00:00.000Z',
  zone: 'UTC',
  today: '2026-06-10',
  weather: null,
  people: [{ id: 'p1', name: 'Ada', color: '#0091FF' }],
  agenda: [{ date: '2026-06-10', items: [] }],
  chores: null,
  balances: [],
  countdowns: [],
  photos: [
    { source: 'webdav', name: 'family photo.jpg' },
    { source: 'immich', name: 'img_001.webp' }
  ]
}

async function makeServer() {
  const root = mkdtempSync(join(tmpdir(), 'osl-ambient-routes-'))
  writeFileSync(join(root, 'index.html'), '<!doctype html>')
  const settings = settingsStub()
  const tokens = createCompanionTokens(settings)
  const photoBytes = new Map<string, Buffer>([
    ['webdav/family photo.jpg', Buffer.from('JPEGBYTES')],
    ['immich/img_001.webp', Buffer.from('WEBPBYTES')]
  ])
  const srv: CompanionServer = createCompanionServer({
    settings,
    tokens,
    dispatch: async () => ({ ok: true, data: null }),
    version: '0.0.0-test',
    staticRoot: root,
    avatarBytes: () => null,
    uploadPhoto: async () => undefined,
    scanReceipt: async () => {
      throw new Error('not used in these tests')
    },
    setAvatar: async () => undefined,
    acceptDoorbellRing: () => 'invalid' as const,
    verifyDoorbellToken: () => false,
    onDoorbellRing: () => undefined,
    ambient: async () => feed,
    ambientPhotoBytes: (source, name) => photoBytes.get(`${source}/${name}`) ?? null
  })
  srv.applySettings()
  for (let i = 0; i < 100 && !srv.getStatus().running; i++) await new Promise((r) => setTimeout(r, 10))
  // issueToken mints a real token and hands back the pairing URL carrying it
  const url = srv.issueToken().url
  const token = new URL(url).hash.replace('#t=', '')
  const base = `http://127.0.0.1:${new URL(url).port}`
  return { srv, root, token, base }
}

describe('the ambient routes', () => {
  let ctx: Awaited<ReturnType<typeof makeServer>>
  afterEach(() => {
    ctx?.srv.stop()
    if (ctx?.root) rmSync(ctx.root, { recursive: true, force: true })
  })

  it('refuses the feed without a token, and serves it with one', async () => {
    ctx = await makeServer()
    const anon = await fetch(`${ctx.base}/api/ambient`)
    expect(anon.status).toBe(401)
    const wrong = await fetch(`${ctx.base}/api/ambient?t=nope`)
    expect(wrong.status).toBe(401)

    const res = await fetch(`${ctx.base}/api/ambient?t=${ctx.token}`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as AmbientDto & { photos: string[] }
    expect(body.today).toBe('2026-06-10')
    expect(body.people[0].name).toBe('Ada')
    // photos come back as ready-to-use URLs carrying the token, names encoded
    expect(body.photos).toEqual([
      `/api/ambient-photo/webdav/family%20photo.jpg?t=${ctx.token}`,
      `/api/ambient-photo/immich/img_001.webp?t=${ctx.token}`
    ])
  })

  it('serves photo bytes with an image content type, token guarded', async () => {
    ctx = await makeServer()
    const anon = await fetch(`${ctx.base}/api/ambient-photo/webdav/family%20photo.jpg`)
    expect(anon.status).toBe(401)

    const res = await fetch(`${ctx.base}/api/ambient-photo/webdav/family%20photo.jpg?t=${ctx.token}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('JPEGBYTES')

    const webp = await fetch(`${ctx.base}/api/ambient-photo/immich/img_001.webp?t=${ctx.token}`)
    expect(webp.headers.get('content-type')).toBe('image/webp')
  })

  it('refuses unknown sources, missing files and traversal', async () => {
    ctx = await makeServer()
    const t = `t=${ctx.token}`
    expect((await fetch(`${ctx.base}/api/ambient-photo/nas/a.jpg?${t}`)).status).toBe(404)
    expect((await fetch(`${ctx.base}/api/ambient-photo/webdav/missing.jpg?${t}`)).status).toBe(404)
    // encoded traversal decodes to ../.. — the service refuses it
    expect((await fetch(`${ctx.base}/api/ambient-photo/webdav/..%2F..%2Fsecret?${t}`)).status).toBe(404)
    expect((await fetch(`${ctx.base}/api/ambient-photo/webdav/.etag?${t}`)).status).toBe(404)
  })

  it('refuses non-GET methods on both routes', async () => {
    ctx = await makeServer()
    const t = `t=${ctx.token}`
    expect((await fetch(`${ctx.base}/api/ambient?${t}`, { method: 'POST' })).status).toBe(405)
    expect((await fetch(`${ctx.base}/api/ambient-photo/webdav/a.jpg?${t}`, { method: 'POST' })).status).toBe(405)
  })
})
