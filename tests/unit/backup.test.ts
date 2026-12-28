import { describe, expect, it } from 'vitest'
import {
  createBackupService,
  validateBackupShape,
  BACKUP_TABLES,
  BACKUP_VERSION,
  EXCLUDED_TABLES,
  WIPE_ORDER,
  SETTING_PORTABILITY,
  type BackupStore
} from '../../src/main/services/backupService'
import { openDatabase } from '../../src/main/db/client'
import { createSettingsService } from '../../src/main/services/settingsService'
import { DEFAULT_SETTINGS } from '../../src/shared/types'
import * as schema from '../../src/main/db/schema'
import { is } from 'drizzle-orm'
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core'
import type Database from 'better-sqlite3'

/**
 * Round-trip paths run against in-memory SQLite; everything remote is a stub
 * BackupStore. No network and no Electron ABI are involved.
 */

const NOW = Date.parse('2026-12-23T22:49:38.123Z')

function makeStubService(
  opts: {
    lastAutoAt?: string
    fail?: boolean
    failPrune?: boolean
    wall?: string
    remoteNames?: string[]
  } = {}
) {
  const bookkeeping = new Map<string, string>()
  if (opts.lastAutoAt) bookkeeping.set('backup.lastAutoAt', String(Date.parse(opts.lastAutoAt)))
  const uploads: { name: string; bytes: Buffer }[] = []
  const removed: string[] = []
  // a stub sqlite good enough for exportBackup: every SELECT returns no rows
  const fakeSqlite = {
    prepare: () => ({ all: () => [] }),
    exec: () => undefined,
    transaction: (fn: () => void) => fn
  } as unknown as Database.Database
  const svc = createBackupService({
    sqlite: fakeSqlite,
    getAllSettings: () => ({}),
    getRaw: (k) => bookkeeping.get(k) ?? null,
    setRaw: (k, v) => void bookkeeping.set(k, v),
    wall: () => opts.wall ?? 'kitchen',
    applySettings: () => {}
  })
  const store: BackupStore = {
    upload: async (name, bytes) => {
      if (opts.fail) throw new Error('webdav down')
      uploads.push({ name, bytes })
    },
    list: async () => (opts.remoteNames ?? []).map((name) => ({ name })),
    remove: async (name) => {
      if (opts.failPrune) throw new Error('prune down')
      removed.push(name)
    }
  }
  return { svc, uploads, removed, bookkeeping, store }
}

function makeRealService(setRawOverride?: (key: string, value: string) => void) {
  const handle = openDatabase(':memory:')
  const settings = createSettingsService(handle.db)
  const svc = createBackupService({
    sqlite: handle.sqlite,
    getAllSettings: () => settings.getAll() as unknown as Record<string, unknown>,
    getRaw: (key) => settings.getRaw(key),
    setRaw: setRawOverride ?? ((key, value) => settings.setRaw(key, value)),
    wall: () => 'kitchen',
    applySettings: (patch) => settings.apply(patch)
  })
  return { handle, settings, svc }
}

function ownNames(count: number, wall = 'kitchen'): string[] {
  return Array.from(
    { length: count },
    (_, i) => `openskylight-backup-${wall}-2026-12-23T22-49-${String(i).padStart(2, '0')}.json`
  )
}

describe('backup validation', () => {
  it('accepts a well-formed backup of the current version', () => {
    const backup = {
      version: BACKUP_VERSION,
      exportedAt: '2026-01-01T00:00:00.000Z',
      tables: {
        people: [],
        calendars: [],
        events: [],
        event_people: [],
        event_reminder_acks: [],
        chores: [],
        chore_completions: [],
        star_ledger: [],
        rewards: [],
        reward_redemptions: [],
        reminders: [],
        reminder_acks: [],
        messages: [],
        lists: [],
        list_items: [],
        recipes: [],
        recipe_ingredients: [],
        meal_slots: [],
        meal_slot_people: [],
        chore_links: [],
        pantry_items: [],
        shopping_items: [],
        stores: [],
        aisles: [],
        ingredient_aisle_memory: []
      },
      settings: { weekStartsOn: 0 }
    }
    expect(() => validateBackupShape(backup)).not.toThrow()
  })

  it('restores an older backup that predates a table, with that table empty', () => {
    const older = {
      version: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      tables: {
        people: [{ id: 'kid1' }],
        calendars: [],
        events: [],
        event_people: [],
        chores: [],
        chore_completions: [],
        star_ledger: [],
        rewards: [],
        reward_redemptions: [],
        lists: [],
        list_items: [],
        recipes: [],
        meal_slots: []
      },
      settings: {}
    }
    const restored = validateBackupShape(older)
    expect(restored.tables.reminders).toEqual([])
    expect(restored.tables.reminder_acks).toEqual([])
    expect(restored.tables.people).toEqual([{ id: 'kid1' }])
  })

  it('refuses a backup from a newer build rather than dropping what it cannot read', () => {
    expect(() =>
      validateBackupShape({ version: BACKUP_VERSION + 1, exportedAt: 'x', tables: {}, settings: {} })
    ).toThrow(/version/i)
  })

  it('rejects wrong versions, non-objects, and missing tables', () => {
    expect(() => validateBackupShape(null)).toThrow(/Not a backup/)
    expect(() => validateBackupShape('string')).toThrow(/Not a backup/)
    expect(() => validateBackupShape({ version: 99, exportedAt: 'x', tables: {}, settings: {} })).toThrow(/version/i)
    const noPeople = {
      version: BACKUP_VERSION,
      exportedAt: '2026-01-01T00:00:00.000Z',
      tables: {},
      settings: {}
    }
    expect(() => validateBackupShape(noPeople)).toThrow(/missing the people table/)
  })
})

describe('backup filenames', () => {
  it('names the wall and a seconds-precision timestamp', () => {
    const { svc } = makeStubService()
    expect(svc.backupFileName(NOW)).toBe('openskylight-backup-kitchen-2026-12-23T22-49-38.json')
  })

  it('sanitizes the hostname into one safe path segment', () => {
    expect(makeStubService({ wall: 'Kitchen Wall' }).svc.backupFileName(NOW)).toBe(
      'openskylight-backup-Kitchen-Wall-2026-12-23T22-49-38.json'
    )
    expect(makeStubService({ wall: '' }).svc.backupFileName(NOW)).toBe(
      'openskylight-backup-wall-2026-12-23T22-49-38.json'
    )
    expect(makeStubService({ wall: '..' }).svc.backupFileName(NOW)).toBe(
      'openskylight-backup-wall-2026-12-23T22-49-38.json'
    )
  })

  it('sorts chronologically as plain strings', () => {
    const { svc } = makeStubService()
    const earlier = svc.backupFileName(NOW)
    const later = svc.backupFileName(NOW + 1000)
    expect([later, earlier].sort()).toEqual([earlier, later])
  })
})

describe('autoBackup cadence', () => {
  it('uploads when due and records the timestamp', async () => {
    const { svc, uploads, bookkeeping, store } = makeStubService()
    const ran = await svc.autoBackup(store, NOW)
    expect(ran).toBe(true)
    expect(uploads.length).toBe(1)
    expect(uploads[0].name).toMatch(/^openskylight-backup-kitchen-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json$/)
    expect(bookkeeping.get('backup.lastAutoAt')).toBe(String(NOW))
    expect(bookkeeping.get('backup.lastError')).toBe('')
  })

  it('skips when the last backup is under 24h old', async () => {
    const { svc, uploads, store } = makeStubService({
      lastAutoAt: new Date(NOW - 60_000).toISOString()
    })
    const ran = await svc.autoBackup(store, NOW)
    expect(ran).toBe(false)
    expect(uploads.length).toBe(0)
  })

  it('runs again after 24h', async () => {
    const { svc, uploads, store } = makeStubService({
      lastAutoAt: new Date(NOW - 25 * 60 * 60 * 1000).toISOString()
    })
    const ran = await svc.autoBackup(store, NOW)
    expect(ran).toBe(true)
    expect(uploads.length).toBe(1)
  })

  it('records failures without throwing, and retries next cycle', async () => {
    const { svc, bookkeeping, store } = makeStubService({ fail: true })
    const ran = await svc.autoBackup(store, NOW)
    expect(ran).toBe(true)
    expect(bookkeeping.get('backup.lastError')).toBe('webdav down')
    expect(bookkeeping.get('backup.lastAutoAt')).toBeFalsy() // no timestamp → retried
  })

  it('keeps the backup timestamp when only the prune fails', async () => {
    const { svc, uploads, bookkeeping, store } = makeStubService({ failPrune: true, remoteNames: ownNames(35) })
    const ran = await svc.autoBackup(store, NOW)
    expect(ran).toBe(true)
    expect(uploads.length).toBe(1)
    expect(bookkeeping.get('backup.lastAutoAt')).toBe(String(NOW))
    expect(bookkeeping.get('backup.lastError')).toContain('prune failed')
  })

  it('autoStatus reports the bookkeeping', async () => {
    const { svc, store } = makeStubService()
    expect(svc.autoStatus()).toEqual({ lastAutoBackupAt: null, lastAutoBackupError: null })
    await svc.autoBackup(store, NOW)
    const st = svc.autoStatus()
    expect(st.lastAutoBackupAt).toBeTruthy()
    expect(st.lastAutoBackupError).toBeNull() // clean run → null, not ''
  })
})

describe('retention pruning', () => {
  it('deletes the oldest own-wall files beyond the newest 30', async () => {
    const own = ownNames(35)
    const others = ownNames(2, 'garage')
    const { svc, removed, store } = makeStubService({ remoteNames: [...own, ...others] })
    await svc.pruneBackups(store)
    expect([...removed].sort()).toEqual(own.slice(0, 5).sort())
    expect(removed.some((name) => name.includes('garage'))).toBe(false)
  })

  it('does nothing at or under 30 own-wall files', async () => {
    const { svc, removed, store } = makeStubService({ remoteNames: ownNames(30) })
    await svc.pruneBackups(store)
    expect(removed).toEqual([])
  })

  it('never prunes another wall, however many files it has', async () => {
    const { svc, removed, store } = makeStubService({
      remoteNames: [...ownNames(40, 'garage'), ...ownNames(2)]
    })
    await svc.pruneBackups(store)
    expect(removed).toEqual([])
  })

  it('does not match a wall whose hostname merely extends yours', async () => {
    // 'kitchen' is a prefix of 'kitchen-2': a startsWith match would prune
    // the extended wall's files, so the tag must be compared exactly
    const own = ownNames(35, 'kitchen')
    const extended = ownNames(40, 'kitchen-2')
    const { svc, removed, store } = makeStubService({
      remoteNames: [...own, ...extended]
    })
    await svc.pruneBackups(store)
    expect([...removed].sort()).toEqual(own.slice(0, 5).sort())
    expect(removed.some((name) => extended.includes(name))).toBe(false)
  })

  it('the extended wall prunes only itself, never the shorter name', async () => {
    const own = ownNames(35, 'kitchen-2')
    const { svc, removed, store } = makeStubService({
      wall: 'kitchen-2',
      remoteNames: [...own, ...ownNames(40, 'kitchen')]
    })
    await svc.pruneBackups(store)
    expect([...removed].sort()).toEqual(own.slice(0, 5).sort())
  })

  it('prunes after a successful manual upload', async () => {
    const own = ownNames(35)
    const { svc, uploads, removed, store } = makeStubService({ remoteNames: own })
    const { fileName } = await svc.uploadBackup(store, NOW)
    expect(fileName).toBe('openskylight-backup-kitchen-2026-12-23T22-49-38.json')
    expect(uploads.length).toBe(1)
    expect(removed.length).toBe(5)
  })

  it('records a prune failure without failing the upload', async () => {
    const { svc, uploads, bookkeeping, store } = makeStubService({ failPrune: true, remoteNames: ownNames(35) })
    const { fileName } = await svc.uploadBackup(store, NOW)
    expect(fileName).toBeTruthy()
    expect(uploads.length).toBe(1)
    expect(bookkeeping.get('backup.lastError')).toBe('prune failed: prune down')
  })
})

describe('settings restore', () => {
  it('round-trips the portable settings with the tables', () => {
    const { settings, svc } = makeRealService()
    settings.set({ weekStartsOn: 1, timeFormat: '24h', syncIntervalMinutes: 42 })
    const backup = svc.exportBackup()
    settings.set({ weekStartsOn: 0, timeFormat: '12h', syncIntervalMinutes: 15 })
    svc.restoreBackup(backup)
    const all = settings.getAll()
    expect(all.weekStartsOn).toBe(1)
    expect(all.timeFormat).toBe('24h')
    expect(all.syncIntervalMinutes).toBe(42)
  })

  it('ignores settings keys outside the portable allowlist', () => {
    const { settings, svc } = makeRealService()
    const backup = svc.exportBackup()
    backup.settings['auth.pinHash'] = '"secret"'
    backup.settings['neverHeardOfIt'] = 'x'
    svc.restoreBackup(backup)
    expect(settings.getRaw('auth.pinHash')).toBeNull()
    expect(settings.getRaw('neverHeardOfIt')).toBeNull()
  })

  it('leaves existing settings untouched when the file carries none', () => {
    const { settings, svc } = makeRealService()
    settings.set({ weekStartsOn: 1 })
    const backup = svc.exportBackup()
    backup.settings = {}
    svc.restoreBackup(backup)
    expect(settings.getAll().weekStartsOn).toBe(1)
  })

  it('rolls back earlier settings writes when a later one fails', () => {
    const { handle, settings, svc } = makeRealService((key, value) => {
      if (key === 'timeFormat') throw new Error('settings write failed')
      settings.setRaw(key, value)
    })
    settings.set({ weekStartsOn: 1, timeFormat: '24h' })
    const backup = svc.exportBackup()
    settings.set({ weekStartsOn: 0, timeFormat: '12h' })
    // a post-export table edit proves the table rebuild rolls back too:
    // without the transaction the restore would have reinserted 'Family'
    handle.sqlite.prepare("UPDATE calendars SET name = 'Renamed' WHERE name = 'Family'").run()
    expect(() => svc.restoreBackup(backup)).toThrow('settings write failed')
    // weekStartsOn is written before timeFormat in the allowlist order; if the
    // writes were not inside the restore transaction it would still read 1
    expect(settings.getAll().weekStartsOn).toBe(0)
    expect(settings.getAll().timeFormat).toBe('12h')
    const calendars = handle.sqlite.prepare('SELECT name FROM calendars').all() as Array<{ name: string }>
    expect(calendars.map((c) => c.name)).toEqual(['Renamed'])
  })
})

/**
 * The failure this guards against has happened twice: a table is added to the
 * schema, the backup list is not updated, and every backup silently loses it.
 * Machine-local tables are the only ones allowed to be absent.
 */
describe('backup table coverage', () => {
  const MACHINE_LOCAL = new Set([
    'settings',
    // legacy table from the removed Google backend; still created by the
    // append-only migration history, but no code reads or writes it
    'google_accounts',
    'caldav_accounts',
    'sync_outbox',
    'receipt_scans'
  ])

  it('backs up every domain table in the schema', () => {
    const handle = openDatabase(':memory:')
    const tables = (
      handle.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all() as Array<{ name: string }>
    )
      .map((row) => row.name)
      .filter((name) => !MACHINE_LOCAL.has(name))
      .sort()
    expect(tables).toEqual([...BACKUP_TABLES].sort())
  })
})

/**
 * The allowlists are derived now (ADR-0004): the table set from the schema
 * minus an explicit exclusion list, the wipe order from the FK graph, the
 * portability classification as an exhaustive Record over AppSettings. These
 * tests verify the derivations against the schema independently.
 */
describe('derived allowlists', () => {
  const schemaTables = Object.values(schema)
    .filter((t) => is(t, SQLiteTable))
    .map((t) => getTableConfig(t as never).name)

  it('backs up every schema table except the explicit exclusions', () => {
    const excluded = new Set<string>(EXCLUDED_TABLES)
    for (const name of schemaTables) {
      const backedUp = BACKUP_TABLES.includes(name)
      expect(backedUp || excluded.has(name), `${name} is neither backed up nor excluded`).toBe(true)
      expect(backedUp && excluded.has(name), `${name} is both backed up and excluded`).toBe(false)
    }
    expect([...BACKUP_TABLES].sort()).toEqual(schemaTables.filter((n) => !excluded.has(n)).sort())
  })

  it('wipe order is a permutation of the backed-up tables', () => {
    expect([...WIPE_ORDER].sort()).toEqual([...BACKUP_TABLES].sort())
  })

  it('wipe order is children-first over the foreign-key graph', () => {
    const position = new Map(WIPE_ORDER.map((name, i) => [name, i]))
    for (const t of Object.values(schema)) {
      if (!is(t, SQLiteTable)) continue
      const cfg = getTableConfig(t as never)
      if (!BACKUP_TABLES.includes(cfg.name)) continue
      for (const fk of cfg.foreignKeys) {
        const parent = getTableConfig(fk.reference().foreignTable as never).name
        if (!BACKUP_TABLES.includes(parent)) continue
        expect(
          position.get(cfg.name)!,
          `${cfg.name} must be wiped before its parent ${parent}`
        ).toBeLessThan(position.get(parent)!)
      }
    }
  })

  it('classifies every AppSettings key, portably or not', () => {
    expect(Object.keys(SETTING_PORTABILITY).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort())
  })

  it('restores into a non-empty database without primary-key conflicts', () => {
    // regression: the hand-maintained wipe order omitted messages and
    // event_reminder_acks, so restoring over existing rows hit PK conflicts
    // and rolled the whole restore back
    const { handle, svc } = makeRealService()
    const now = new Date().toISOString()
    handle.sqlite
      .prepare("INSERT INTO messages (id, body, person_id, created_at) VALUES ('m1', 'hello', NULL, ?)")
      .run(now)
    handle.sqlite
      .prepare("INSERT INTO event_reminder_acks (id, event_id, occurrence_start, status, created_at) VALUES ('a1', 'e1', '2026-01-01T10:00', 'dismissed', ?)")
      .run(now)
    const backup = svc.exportBackup()
    expect(backup.tables['messages']).toHaveLength(1)
    expect(() => svc.restoreBackup(backup)).not.toThrow()
    const messages = handle.sqlite.prepare('SELECT id FROM messages').all() as Array<{ id: string }>
    expect(messages.map((m) => m.id)).toEqual(['m1'])
  })

  it('applies restored settings through the settings module commit path', () => {
    const { settings, svc } = makeRealService()
    const applied: Array<Record<string, unknown>> = []
    settings.onApply((patch) => applied.push({ ...patch }))
    settings.set({ weekStartsOn: 1, companion: { enabled: true, port: 9999 } })
    const backup = svc.exportBackup()
    settings.set({ weekStartsOn: 0, companion: { enabled: false, port: 8420 } })
    applied.length = 0
    svc.restoreBackup(backup)
    expect(applied).toHaveLength(1)
    expect(applied[0]['weekStartsOn']).toBe(1)
    expect(applied[0]['companion']).toEqual({ enabled: true, port: 9999 })
  })
})
