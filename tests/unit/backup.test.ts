import { describe, expect, it } from 'vitest'
import {
  createBackupService,
  validateBackupShape,
  BACKUP_TABLES,
  BACKUP_VERSION
} from '../../src/main/services/backupService'
import { openDatabase } from '../../src/main/db/client'
import type Database from 'better-sqlite3'

/**
 * Pure-logic backup tests. The SQLite round-trip (exportBackup/restoreBackup)
 * requires better-sqlite3 compiled for Electron's Node ABI, which this
 * sandbox's plain-Node vitest cannot load — those paths are covered by the
 * restore smoke on real hardware. Everything testable without the DB is here.
 */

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
        meal_slots: [],
        meal_slot_people: [],
        chore_links: [],
        pantry_items: [],
        shopping_items: []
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

describe('autoBackup cadence', () => {
  function makeService(opts: { lastAutoAt?: string; fail?: boolean }) {
    const store = new Map<string, string>()
    if (opts.lastAutoAt) store.set('backup.lastAutoAt', String(Date.parse(opts.lastAutoAt)))
    const uploads: { name: string; bytes: Buffer }[] = []
    // a stub sqlite good enough for exportBackup: every SELECT returns no rows
    const fakeSqlite = {
      prepare: () => ({ all: () => [] }),
      exec: () => undefined,
      transaction: (fn: () => void) => fn
    } as unknown as Database.Database
    const svc = createBackupService({
      sqlite: fakeSqlite,
      getAllSettings: () => ({}),
      getRaw: (k) => store.get(k) ?? null,
      setRaw: (k, v) => void store.set(k, v)
    })
    return {
      svc,
      uploads,
      store,
      uploadFile: async (name: string, bytes: Buffer) => {
        if (opts.fail) throw new Error('webdav down')
        uploads.push({ name, bytes })
      }
    }
  }

  it('uploads when due and records the timestamp', async () => {
    const { svc, uploads, store, uploadFile } = makeService({})
    const NOW = Date.now()
    const ran = await svc.autoBackup(uploadFile, NOW)
    expect(ran).toBe(true)
    expect(uploads.length).toBe(1)
    expect(uploads[0].name).toMatch(/^openskylight-backup-\d{4}-\d{2}-\d{2}\.json$/)
    expect(store.get('backup.lastAutoAt')).toBeTruthy()
    expect(store.get('backup.lastError')).toBe('')
  })

  it('skips when the last backup is under 24h old', async () => {
    const now = Date.now()
    const { svc, uploads, uploadFile } = makeService({
      lastAutoAt: new Date(now - 60_000).toISOString()
    })
    const ran = await svc.autoBackup(uploadFile, now)
    expect(ran).toBe(false)
    expect(uploads.length).toBe(0)
  })

  it('runs again after 24h', async () => {
    const now = Date.now()
    const { svc, uploads, uploadFile } = makeService({
      lastAutoAt: new Date(now - 25 * 60 * 60 * 1000).toISOString()
    })
    const ran = await svc.autoBackup(uploadFile, now)
    expect(ran).toBe(true)
    expect(uploads.length).toBe(1)
  })

  it('records failures without throwing, and retries next cycle', async () => {
    const { svc, store, uploadFile } = makeService({ fail: true })
    const ran = await svc.autoBackup(uploadFile, Date.now())
    expect(ran).toBe(true)
    expect(store.get('backup.lastError')).toBe('webdav down')
    expect(store.get('backup.lastAutoAt')).toBeFalsy() // no timestamp → retried
  })

  it('autoStatus reports the bookkeeping', async () => {
    const { svc, uploadFile } = makeService({})
    expect(svc.autoStatus()).toEqual({ lastAutoBackupAt: null, lastAutoBackupError: null })
    await svc.autoBackup(uploadFile, Date.now())
    const st = svc.autoStatus()
    expect(st.lastAutoBackupAt).toBeTruthy()
    expect(st.lastAutoBackupError).toBeNull() // clean run → null, not ''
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
