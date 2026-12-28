import { describe, expect, it } from 'vitest'
import { createWallnoteService } from '../../src/main/services/wallnoteService'
import type { SettingsService } from '../../src/main/services/settingsService'

/** The wallnote module owns the blob and its fallbacks (ADR-0006). */
function harness() {
  const store = new Map<string, string>()
  const settings = {
    getRaw: (key: string) => store.get(key) ?? null,
    setRaw: (key: string, value: string) => void store.set(key, value),
    deleteRaw: (key: string) => void store.delete(key),
    getAll: () => ({}) as never,
    set: () => ({}) as never,
    apply: () => {},
    onApply: () => {}
  } as SettingsService
  const pushed: Array<{ text: string; updatedAt: string }> = []
  const svc = createWallnoteService({
    settings,
    broadcast: (channel, payload) => {
      if (channel === 'push:wallnoteChanged') pushed.push(payload as { text: string; updatedAt: string })
    }
  })
  return { store, svc, pushed }
}

describe('wallnote', () => {
  it('get() returns the empty note when unset or corrupt', () => {
    const { store, svc } = harness()
    expect(svc.get()).toEqual({ text: '', updatedAt: null })
    store.set('wallnote.v1', '{corrupt')
    expect(svc.get()).toEqual({ text: '', updatedAt: null })
  })

  it('set() writes the blob, broadcasts, and returns the note', () => {
    const { store, svc, pushed } = harness()
    const note = svc.set('Milk is in the fridge')
    expect(note.text).toBe('Milk is in the fridge')
    expect(typeof note.updatedAt).toBe('string')
    expect(JSON.parse(store.get('wallnote.v1')!)).toEqual(note)
    expect(pushed).toEqual([note])
    expect(svc.get()).toEqual(note)
  })
})
