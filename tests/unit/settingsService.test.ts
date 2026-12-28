import { describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/client'
import { createSettingsService } from '../../src/main/services/settingsService'

/**
 * The settings module owns the commit path (ADR-0004): set() writes and then
 * notifies the registered appliers, and apply() notifies without writing — for
 * writers that commit inside their own transaction (backup restore) and apply
 * after it commits. The side effects themselves (autostart, Companion restart)
 * are registered at the composition roots, not here.
 */
describe('settings commit path', () => {
  it('set() writes the patch and notifies every applier', () => {
    const handle = openDatabase(':memory:')
    const settings = createSettingsService(handle.db)
    const seen: Array<Record<string, unknown>> = []
    settings.onApply((patch) => seen.push({ ...patch }))
    settings.onApply((patch) => seen.push({ ...(patch as Record<string, unknown>) }))
    settings.set({ weekStartsOn: 1, timeFormat: '24h' })
    expect(seen).toHaveLength(2)
    expect(seen[0]).toEqual({ weekStartsOn: 1, timeFormat: '24h' })
    expect(settings.getAll().weekStartsOn).toBe(1)
    expect(settings.getAll().timeFormat).toBe('24h')
  })

  it('apply() notifies appliers without writing', () => {
    const handle = openDatabase(':memory:')
    const settings = createSettingsService(handle.db)
    const seen: Array<Record<string, unknown>> = []
    settings.onApply((patch) => seen.push({ ...patch }))
    settings.apply({ weekStartsOn: 1 })
    expect(seen).toEqual([{ weekStartsOn: 1 }])
    // nothing was written: the default still wins
    expect(settings.getAll().weekStartsOn).toBe(0)
    expect(settings.getRaw('weekStartsOn')).toBeNull()
  })

  it('set() with no registered appliers behaves as before', () => {
    const handle = openDatabase(':memory:')
    const settings = createSettingsService(handle.db)
    settings.set({ theme: 'dark' })
    expect(settings.getAll().theme).toBe('dark')
  })
})
