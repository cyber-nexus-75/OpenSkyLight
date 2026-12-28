import { describe, expect, it } from 'vitest'
import { createAiScanService } from '../../src/main/services/aiScanService'
import type { SettingsService } from '../../src/main/services/settingsService'
import type { AiEventDraft } from '../../src/shared/types'

/**
 * The pending-draft queue lives in the aiScan module now (ADR-0006) — these
 * tests pin the semantics the router handlers and the composition roots used
 * to each carry a copy of: newest-20 retention, corrupt-blob healing, empty
 * batches dropping out on remove.
 */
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
  const notified: Array<{ count: number; source: string }> = []
  const svc = createAiScanService({
    settings,
    ai: {} as never,
    webdav: {} as never,
    onDrafts: (drafts, source) => notified.push({ count: drafts.length, source })
  })
  return { store, svc, notified }
}

const draft = (title: string): AiEventDraft =>
  ({ title }) as unknown as AiEventDraft

describe('aiScan pending queue', () => {
  it('pending() reads the queue, empty when unset or corrupt', () => {
    const { store, svc } = harness()
    expect(svc.pending()).toEqual([])
    store.set('aiScan.pending', '{corrupt')
    expect(svc.pending()).toEqual([])
  })

  it('enqueue() appends and keeps only the newest 20 batches', () => {
    const { svc } = harness()
    for (let i = 0; i < 25; i++) svc.enqueue([draft(`d${i}`)], `file-${i}.pdf`)
    const pending = svc.pending()
    expect(pending).toHaveLength(20)
    expect(pending[0].source).toBe('file-5.pdf')
    expect(pending[19].source).toBe('file-24.pdf')
  })

  it('enqueue() replaces a corrupt blob with the new batch', () => {
    const { store, svc } = harness()
    store.set('aiScan.pending', '{corrupt')
    svc.enqueue([draft('d')], 'flyer.pdf')
    expect(svc.pending()).toEqual([{ drafts: [draft('d')], source: 'flyer.pdf' }])
  })

  it('removeDraft() splices one draft and drops emptied batches', () => {
    const { svc } = harness()
    svc.enqueue([draft('a'), draft('b')], 'one.pdf')
    svc.enqueue([draft('c')], 'two.pdf')
    svc.removeDraft(0, 0)
    expect(svc.pending().map((b) => b.drafts.length)).toEqual([1, 1])
    svc.removeDraft(0, 0)
    expect(svc.pending().map((b) => b.source)).toEqual(['two.pdf'])
  })

  it('removeDraft() resets a corrupt blob to empty, as the handler always did', () => {
    const { store, svc } = harness()
    store.set('aiScan.pending', '{corrupt')
    svc.removeDraft(0, 0)
    expect(store.get('aiScan.pending')).toBe('[]')
  })

  it('removeDraft() ignores an out-of-range batch', () => {
    const { store, svc } = harness()
    svc.enqueue([draft('a')], 'one.pdf')
    const before = store.get('aiScan.pending')
    svc.removeDraft(99, 0)
    expect(store.get('aiScan.pending')).toBe(before)
  })

  it('clear() empties the queue', () => {
    const { store, svc } = harness()
    svc.enqueue([draft('a')], 'one.pdf')
    svc.clear()
    expect(store.get('aiScan.pending')).toBe('[]')
    expect(svc.pending()).toEqual([])
  })
})
