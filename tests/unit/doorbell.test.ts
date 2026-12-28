import { describe, expect, it } from 'vitest'
import { createDoorbellService } from '../../src/main/services/doorbellService'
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

describe('doorbellService', () => {
  it('mints an unguessable token on rotate; only its sha256 is stored', () => {
    const settings = settingsStub()
    const svc = createDoorbellService({ settings, port: () => 8420 })
    const { webhookToken, webhookUrl } = svc.rotateToken()
    expect(webhookToken).toMatch(/^[a-f0-9]{32}$/)
    expect(webhookUrl).toMatch(new RegExp(`^http://[^/]+:8420/api/doorbell/${webhookToken}$`))
    // stored value is a hash, not the token
    const stored = settings.store.get('doorbell.tokenHash')!
    expect(stored).not.toBe(webhookToken)
    expect(stored).toHaveLength(64)
  })

  it('picking a camera never mints a token behind the user', () => {
    const settings = settingsStub()
    const svc = createDoorbellService({ settings, port: () => 8420 })
    expect(svc.setCamera('cam-1')).toEqual({ webhookToken: null, webhookUrl: null })
    expect(settings.store.get('doorbell.tokenHash')).toBeUndefined()
    expect(svc.getStatus().cameraId).toBe('cam-1')
  })

  it('changing the camera keeps the URL already pasted into Protect working', () => {
    const svc = createDoorbellService({ settings: settingsStub(), port: () => 8420 })
    const { webhookToken } = svc.rotateToken()
    // the user picks a different camera after wiring Protect's alarm
    const res = svc.setCamera('cam-2')
    expect(res.webhookToken).toBe(webhookToken)
    expect(res.webhookUrl).toContain(webhookToken)
    expect(svc.acceptRing(webhookToken)).toBe('ok')
  })

  it('after a restart the URL is not re-shown, but the pasted one still rings', () => {
    const settings = settingsStub()
    const first = createDoorbellService({ settings, port: () => 8420 })
    const { webhookToken } = first.rotateToken()
    const afterRestart = createDoorbellService({ settings, port: () => 8420 })
    // the token plaintext is gone — only its hash is on disk
    expect(afterRestart.getStatus()).toMatchObject({ webhookToken: null, webhookUrl: null })
    expect(afterRestart.acceptRing(webhookToken)).toBe('ok')
  })

  it('accepts a valid ring and debounces rapid duplicates', () => {
    const svc = createDoorbellService({ settings: settingsStub(), port: () => 8420 })
    const { webhookToken } = svc.rotateToken()
    expect(svc.acceptRing(webhookToken)).toBe('ok')
    // webhook retries / Protect re-fires within the debounce window are dropped
    expect(svc.acceptRing(webhookToken)).toBe('debounced')
    expect(svc.acceptRing(webhookToken)).toBe('debounced')
  })

  it('rejects wrong or missing tokens without revealing existence', () => {
    const settings = settingsStub()
    const svc = createDoorbellService({ settings, port: () => 8420 })
    const { webhookToken } = svc.rotateToken()
    expect(svc.acceptRing('deadbeef')).toBe('invalid')
    expect(svc.acceptRing('')).toBe('invalid')
    expect(svc.acceptRing(webhookToken.toUpperCase())).toBe('invalid')
    const fresh = createDoorbellService({ settings: settingsStub(), port: () => 8420 })
    expect(fresh.acceptRing(webhookToken)).toBe('invalid') // nothing configured
  })

  it('rotate invalidates the old token immediately', () => {
    const svc = createDoorbellService({ settings: settingsStub(), port: () => 8420 })
    const first = svc.rotateToken().webhookToken!
    const second = svc.rotateToken().webhookToken!
    expect(second).not.toBe(first)
    expect(svc.acceptRing(first)).toBe('invalid')
    expect(svc.acceptRing(second)).toBe('ok')
  })

  it('getStatus reflects camera binding and the token minted this session', () => {
    const svc = createDoorbellService({ settings: settingsStub(), port: () => 8420 })
    expect(svc.getStatus()).toEqual({ webhookToken: null, webhookUrl: null, cameraId: null })
    svc.setCamera('cam-9')
    expect(svc.getStatus().webhookUrl).toBeNull()
    svc.rotateToken()
    const st = svc.getStatus()
    expect(st.cameraId).toBe('cam-9')
    expect(st.webhookUrl).toContain('/api/doorbell/')
  })
})
