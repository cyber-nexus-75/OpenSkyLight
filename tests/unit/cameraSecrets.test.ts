import { beforeEach, describe, expect, it, vi } from 'vitest'

const electronMock = vi.hoisted(() => ({
  app: { isPackaged: false },
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    encryptString: vi.fn((s: string) => Buffer.from(`enc:${s}`, 'utf8')),
    decryptString: vi.fn((buf: Buffer) => {
      const s = buf.toString('utf8')
      if (!s.startsWith('enc:')) throw new Error('decrypt failed')
      return s.slice(4)
    })
  }
}))
vi.mock('electron', () => electronMock)
vi.mock('ws', () => ({ WebSocketServer: class {}, WebSocket: class {} }))
vi.mock('ffmpeg-static', () => ({ default: '/usr/bin/ffmpeg' }))

import { createCameraService } from '../../src/main/services/cameraService'
import type { SettingsService } from '../../src/main/services/settingsService'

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

/** Replace a stored camera's encrypted URL with bytes the keyring can't read. */
function corruptUrl(settings: SettingsService & { store: Map<string, string> }, cameraId: string): void {
  const cameras = JSON.parse(settings.store.get('cameras.v1') ?? '[]') as { id: string; urlEnc: string }[]
  const target = cameras.find((c) => c.id === cameraId)!
  target.urlEnc = Buffer.from('not-encrypted', 'utf8').toString('base64')
  settings.store.set('cameras.v1', JSON.stringify(cameras))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('camera URL decrypt recovery', () => {
  it('lists a healthy camera without needsUrl', () => {
    const settings = settingsStub()
    const service = createCameraService(settings)
    service.add('Front', 'rtsp://cam/1')
    expect(service.list()).toEqual([{ id: expect.any(String), name: 'Front', needsUrl: false }])
  })

  it('flags a camera whose saved URL no longer decrypts, and clears it so the UI asks for re-entry', () => {
    const settings = settingsStub()
    const service = createCameraService(settings)
    const { id } = service.add('Front', 'rtsp://cam/1')
    corruptUrl(settings, id)

    expect(service.list()).toEqual([{ id, name: 'Front', needsUrl: true }])
    // the unreadable URL is cleared, not retried forever
    const stored = JSON.parse(settings.store.get('cameras.v1') ?? '[]') as { urlEnc: string }[]
    expect(stored[0].urlEnc).toBe('')
    expect(service.list()[0].needsUrl).toBe(true)
  })

  it('recovers when the camera is repointed at a new URL', () => {
    const settings = settingsStub()
    const service = createCameraService(settings)
    const { id } = service.add('Front', 'rtsp://cam/1')
    corruptUrl(settings, id)
    expect(service.list()[0].needsUrl).toBe(true)

    service.setUrl(id, 'rtsp://cam/2')
    expect(service.list()).toEqual([{ id, name: 'Front', needsUrl: false }])
  })
})
