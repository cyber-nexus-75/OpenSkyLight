import { describe, expect, it, vi } from 'vitest'

/**
 * The wall's clipboard, end to end through the real channel table: a tap on a
 * Copy button and a Paste on the on-screen keyboard are the only ways text gets
 * in and out of a display with no keyboard, so the two channels are checked
 * against the pipeline the app actually uses rather than around it.
 */

let last = ''

vi.mock('electron', () => ({
  clipboard: {
    writeText: (text: string) => {
      last = text
    },
    readText: () => last
  },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  shell: { openExternal: vi.fn(async () => undefined) },
  ipcMain: { handle: vi.fn() },
  app: { getVersion: () => '9.9.9' }
}))

const { buildChannelTable, dispatch } = await import('../../src/main/ipc/router')
const { companionChannelAllowed } = await import('../../src/shared/ipc/companionChannels')

const services = {} as never
const table = buildChannelTable(services, '9.9.9')

const run = (channel: 'app:copyText' | 'app:readClipboard', payload: unknown) =>
  dispatch(services, table, channel, payload, { gate: 'none' })

describe('the wall clipboard', () => {
  it('puts what was copied on the clipboard main owns', async () => {
    const res = await run('app:copyText', { text: 'https://wall.lan/hook?token=abc' })
    expect(res.ok).toBe(true)
    expect(last).toBe('https://wall.lan/hook?token=abc')
  })

  it('reads back what was copied, which is what a paste is', async () => {
    await run('app:copyText', { text: 'sk_live_abc' })
    const res = await run('app:readClipboard', null)
    expect(res).toEqual({ ok: true, data: { text: 'sk_live_abc' } })
  })

  it('refuses a body that is not text at all', async () => {
    const res = await run('app:copyText', { text: 42 })
    expect(res.ok).toBe(false)
    expect(res.ok === false && res.error.code).toBe('INVALID')
  })

  it('refuses an unbounded paste', async () => {
    const res = await run('app:copyText', { text: 'x'.repeat(20_000_001) })
    expect(res.ok).toBe(false)
    expect(res.ok === false && res.error.code).toBe('INVALID')
  })

  it('is not reachable from a paired phone', () => {
    expect(companionChannelAllowed('app:copyText')).toBe(false)
    expect(companionChannelAllowed('app:readClipboard')).toBe(false)
  })
})
