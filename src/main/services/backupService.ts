import type Database from 'better-sqlite3'
import { AppError, invalid } from './errors'

/**
 * Family-data backup and restore, designed for swapping systems.
 *
 * A backup is one JSON file: every domain table plus non-secret settings.
 * Credentials are EXCLUDED on purpose — they're DPAPI-encrypted per machine
 * and must be re-entered on the new system. The parental PIN, pairing tokens,
 * and webhook hashes are excluded too: a backup must never be a way to
 * transplant trust.
 */

export const BACKUP_VERSION = 3

/** Versions this build can restore: an older file simply predates some tables,
 * which restore empty. A newer file is refused — it may hold data this build
 * does not understand, and silently dropping it would lose family data. */
const RESTORABLE_VERSIONS = [1, BACKUP_VERSION]

/** Domain tables that make this kiosk the family's. */
export const BACKUP_TABLES = [
  'people',
  'calendars',
  'events',
  'event_people',
  'event_reminder_acks',
  'chores',
  'chore_completions',
  'star_ledger',
  'rewards',
  'reward_redemptions',
  'reminders',
  'reminder_acks',
  'messages',
  'lists',
  'list_items',
  'recipes',
  'meal_slots',
  'meal_slot_people',
  'chore_links',
  'pantry_items',
  'shopping_items'
] as const

/** Raw settings keys that are safe to move between machines. */
export const PORTABLE_SETTING_KEYS = [
  'weekStartsOn',
  'defaultView',
  'timeFormat',
  'temperatureUnit',
  'theme',
  'weather',
  'sleep',
  'homeLayout',
  'companion',
  'syncIntervalMinutes'
] as const

export interface BackupFile {
  version: number
  exportedAt: string
  tables: Record<string, unknown[]>
  settings: Record<string, unknown>
}

const AUTO_INTERVAL_MS = 24 * 60 * 60 * 1000

/** Remote backups kept per wall before the oldest are pruned. */
const KEEP_BACKUPS = 30

/**
 * A backup filename is the fixed prefix, the wall tag, and a seconds
 * timestamp. The tag is CAPTURED, not prefix-matched: a startsWith check
 * would let wall 'kitchen' match wall 'kitchen-2''s files and prune them.
 */
const BACKUP_NAME = /^openskylight-backup-(.+)-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})\.json$/

/** The remote backup folder as the module sees it: upload, list, remove. */
export interface BackupStore {
  upload: (fileName: string, bytes: Buffer) => Promise<void>
  list: () => Promise<{ name: string }[]>
  remove: (fileName: string) => Promise<void>
}

/** Pure shape validation — testable without a database. */
export function validateBackupShape(raw: unknown): BackupFile {
  if (raw === null || typeof raw !== 'object') throw invalid('Not a backup file')
  const b = raw as Partial<BackupFile>
  if (!RESTORABLE_VERSIONS.includes(b.version as number)) {
    throw new AppError('BACKUP_VERSION', `Unsupported backup version: ${String(b.version)}`)
  }
  if (typeof b.exportedAt !== 'string' || b.tables === null || typeof b.tables !== 'object' || b.settings === null || typeof b.settings !== 'object') {
    throw invalid('Backup file is malformed')
  }
  const tables: Record<string, unknown[]> = {}
  for (const table of BACKUP_TABLES) {
    const rows = (b.tables as Record<string, unknown>)[table]
    // a table added after this file was written restores empty, not as a failure
    if (rows === undefined && (b.version as number) < BACKUP_VERSION) {
      tables[table] = []
      continue
    }
    if (!Array.isArray(rows)) throw invalid(`Backup is missing the ${table} table`)
    tables[table] = rows
  }
  return { ...(b as BackupFile), tables }
}

export function createBackupService(deps: {
  sqlite: Database.Database
  getAllSettings: () => Record<string, unknown>
  /** store raw settings keys for the auto-backup bookkeeping */
  getRaw: (key: string) => string | null
  setRaw: (key: string, value: string) => void
  /** the wall's identity (its hostname), injected so tests stay hermetic */
  wall: () => string
}) {
  const { sqlite, getAllSettings, getRaw, setRaw, wall } = deps
  const KEY_LAST_AUTO = 'backup.lastAutoAt'
  const KEY_LAST_ERROR = 'backup.lastError'

  /** Serialize the family dataset to a backup object. */
  function exportBackup(): BackupFile {
    const tables: Record<string, unknown[]> = {}
    for (const table of BACKUP_TABLES) {
      tables[table] = (sqlite.prepare(`SELECT * FROM ${table}`).all() as unknown[]).map(stripNulls)
    }
    const all = getAllSettings()
    const settings: Record<string, unknown> = {}
    for (const key of PORTABLE_SETTING_KEYS) {
      if (all[key] !== undefined) settings[key] = all[key]
    }
    return {
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      tables,
      settings
    }
  }

  /**
   * Restore inside one transaction: wipe the domain tables and rebuild them
   * from the backup. A failure mid-restore rolls everything back.
   */
  function restoreBackup(raw: unknown): { counts: Record<string, number> } {
    const backup = validateBackupShape(raw)
    const counts: Record<string, number> = {}
    sqlite.transaction(() => {
      // ordering matters only for the wipe; FKs are ON so children first
      const wipeOrder = [
        'event_people',
        'chore_links',
        'chore_completions',
        'meal_slot_people',
        'pantry_items',
        'shopping_items',
        'star_ledger',
        'reward_redemptions',
        'reminder_acks',
        'list_items',
        'meal_slots',
        'events',
        'chores',
        'rewards',
        'reminders',
        'lists',
        'recipes',
        'calendars',
        'people'
      ]
      for (const table of wipeOrder) sqlite.exec(`DELETE FROM ${table}`)
      for (const table of BACKUP_TABLES) {
        const rows = backup.tables[table] as Record<string, unknown>[]
        for (const row of rows) {
          const cols = Object.keys(row)
          if (cols.length === 0) continue
          const placeholders = cols.map(() => '?').join(',')
          const values = cols.map((c) => {
            const v = row[c]
            // better-sqlite3 wants booleans as 0/1
            if (typeof v === 'boolean') return v ? 1 : 0
            return v
          })
          sqlite.prepare(`INSERT INTO ${table} (${cols.map(quoteIdent).join(',')}) VALUES (${placeholders})`).run(...values)
        }
        counts[table] = rows.length
      }
      // Settings ride in the same transaction: the portable allowlist is the
      // single decision point for what crosses a wall, unknown keys in the
      // file are ignored, and a rollback covers tables and settings together.
      for (const key of PORTABLE_SETTING_KEYS) {
        const value = backup.settings[key]
        if (value === undefined) continue
        setRaw(key, JSON.stringify(value))
      }
    })()
    return { counts }
  }

  function autoStatus(): { lastAutoBackupAt: string | null; lastAutoBackupError: string | null } {
    const raw = getRaw(KEY_LAST_AUTO)
    return {
      lastAutoBackupAt: raw ? new Date(Number(raw)).toISOString() : null,
      lastAutoBackupError: getRaw(KEY_LAST_ERROR) || null
    }
  }

  /** The wall's tag in filenames: the hostname as one safe path segment. */
  function wallTag(): string {
    const tag = wall()
      .trim()
      .replace(/[^A-Za-z0-9.-]/g, '-')
      .replace(/^\.+/, '')
    return tag || 'wall'
  }

  /** Every backup filename starts with this, followed by the timestamp. */
  function backupPrefix(): string {
    return `openskylight-backup-${wallTag()}-`
  }

  /**
   * One naming scheme for auto and manual backups: the wall plus a
   * seconds-precision timestamp, so filename sort is chronological order.
   */
  function backupFileName(now = Date.now()): string {
    const stamp = new Date(now).toISOString().slice(0, 19).replace(/:/g, '-')
    return `${backupPrefix()}${stamp}.json`
  }

  /**
   * Delete all but the newest KEEP_BACKUPS of this wall's own files. The
   * captured tag must equal this wall's tag exactly — the safety seam that
   * keeps one wall from pruning another's backups, which cross-wall
   * restore depends on seeing.
   */
  async function pruneBackups(store: BackupStore): Promise<void> {
    const tag = wallTag()
    const mine = (await store.list())
      .map((file) => file.name)
      .filter((name) => {
        const match = BACKUP_NAME.exec(name)
        return match !== null && match[1] === tag
      })
      .sort()
      .reverse()
    for (const name of mine.slice(KEEP_BACKUPS)) await store.remove(name)
  }

  /**
   * Export, upload under this wall's name, then prune. An upload failure
   * throws; a prune failure is recorded in the bookkeeping and never fails
   * the backup the caller asked for.
   */
  async function uploadBackup(store: BackupStore, now = Date.now()): Promise<{ fileName: string }> {
    const file = exportBackup()
    const fileName = backupFileName(now)
    await store.upload(fileName, Buffer.from(JSON.stringify(file)))
    try {
      await pruneBackups(store)
      setRaw(KEY_LAST_ERROR, '')
    } catch (err) {
      setRaw(KEY_LAST_ERROR, `prune failed: ${err instanceof Error ? err.message : 'unknown error'}`)
    }
    return { fileName }
  }

  /**
   * Scheduled upload to the configured WebDAV folder. Returns false only
   * when the cadence says not yet due. Failures are recorded, never
   * thrown — a backup outage must not break the sync loop.
   */
  async function autoBackup(store: BackupStore, now = Date.now()): Promise<boolean> {
    // stored as epoch ms so the cadence check is a plain number compare
    const last = Number(getRaw(KEY_LAST_AUTO) ?? 0)
    if (Number.isFinite(last) && now - last < AUTO_INTERVAL_MS) return false
    try {
      await uploadBackup(store, now)
      setRaw(KEY_LAST_AUTO, String(now))
    } catch (err) {
      setRaw(KEY_LAST_ERROR, err instanceof Error ? err.message : 'backup failed')
    }
    return true
  }

  return {
    exportBackup,
    validateBackup: validateBackupShape,
    restoreBackup,
    autoStatus,
    autoBackup,
    uploadBackup,
    backupFileName,
    pruneBackups
  }
}

function quoteIdent(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw invalid('Bad column name in backup')
  return `"${name}"`
}

function stripNulls(row: unknown): unknown {
  // sqlite rows come back with nulls intact; keep them (INSERT needs all cols)
  return row
}

export type BackupService = ReturnType<typeof createBackupService>
