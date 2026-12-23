import { describe, expect, it } from 'vitest'
import { buildChannelTable, type Services } from '../../src/main/ipc/router'
import { CHANNELS } from '../../src/shared/ipc/channels'

/**
 * The seam's guard: every declared channel has exactly one handler, and every
 * handler belongs to a declared channel. The compile-time half is
 * `Record<IpcChannel, ChannelMeta>` in channels.ts (a contract key without a
 * declaration — or vice versa — is a type error); this test is the runtime
 * half. buildChannelTable throws on a duplicate registration, so building the
 * table at all proves exactly-once; the key comparison proves completeness.
 *
 * Registration only captures closures — no handler runs — so an empty services
 * stub is enough.
 */
describe('channel table', () => {
  it('registers every declared channel exactly once', () => {
    const table = buildChannelTable({} as Services, 'test-version')
    expect([...table.keys()].sort()).toEqual(Object.keys(CHANNELS).sort())
  })
})
