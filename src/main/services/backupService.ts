import type Database from 'better-sqlite3'
import { is } from 'drizzle-orm'
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core'
import type { AppSettings } from '@shared/types'
import * as schema from '../db/schema'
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

/**
 * Tables that never cross a wall, as an explicit exclusion list — the backed-up
 * set is derived as every schema table minus these, so a new family table is
 * backed up by construction and a new exclusion is a deliberate edit here.
 * - caldav_accounts, settings: credentials and machine-local trust (ADR-0002)
 * - sync_outbox: per-device sync queue
 * - receipt_scans: imagePath points at this wall's disk — the row without the
 *   image would be a dangling reference on another wall
 */
export const EXCLUDED_TABLES = ['caldav_accounts', 'settings', 'sync_outbox', 'receipt_scans'] as const

/** One schema table's SQL name and the tables its foreign keys reference. */
function schemaTables(): { name: string; references: string[] }[] {
  const out: { name: string; references: string[] }[] = []
  for (const t of Object.values(schema)) {
    if (!is(t, SQLiteTable)) continue
    const cfg = getTableConfig(t)
    out.push({
      name: cfg.name,
      references: cfg.foreignKeys.map((fk) => getTableConfig(fk.reference().foreignTable).name)
    })
  }
  return out
}

/** Domain tables that make this kiosk the family's — derived, not hand-listed. */
export const BACKUP_TABLES: string[] = schemaTables()
  .map((t) => t.name)
  .filter((name) => !(EXCLUDED_TABLES as readonly string[]).includes(name))

/**
 * Children-first wipe order, derived from the FK graph (Kahn's algorithm over
 * the referenced-by edges). The hand-maintained list drifted — it omitted
 * `messages` and `event_reminder_acks`, so a restore into a non-empty database
 * hit primary-key conflicts and rolled the whole restore back.
 */
export const WIPE_ORDER: string[] = deriveWipeOrder()

function deriveWipeOrder(): string[] {
  const backedUp = new Set(BACKUP_TABLES)
  const tables = schemaTables().filter((t) => backedUp.has(t.name))
  // children: table -> the backed-up tables that reference it
  const children = new Map<string, Set<string>>()
  for (const t of tables) {
    for (const ref of t.references) {
      if (!backedUp.has(ref)) continue
      if (!children.has(ref)) children.set(ref, new Set())
      children.get(ref)!.add(t.name)
    }
  }
  const order: string[] = []
  const queue = tables.map((t) => t.name).filter((name) => (children.get(name)?.size ?? 0) === 0)
  const emitted = new Set(queue)
  while (queue.length > 0) {
    const name = queue.shift()!
    order.push(name)
    const refs = tables.find((t) => t.name === name)?.references ?? []
    for (const ref of refs) {
      const ch = children.get(ref)
      if (!ch || !ch.delete(name)) continue
      if (ch.size === 0 && !emitted.has(ref)) {
        emitted.add(ref)
        queue.push(ref)
      }
    }
  }
  if (order.length !== tables.length) throw new Error('Foreign-key cycle among backup tables')
  return order
}

/**
 * Which AppSettings keys cross a wall, classified exhaustively: the Record is
 * keyed by `keyof AppSettings`, so a new settings key is a compile error until
 * it is classified here. `true` = portable family preference, `false` =
 * machine-local (local paths, install policy). Semantics are exactly the
 * hand-maintained allowlist ADR-0002 decided — only the exhaustiveness is new.
 */
export const SETTING_PORTABILITY: Record<keyof AppSettings, boolean> = {
  weekStartsOn: true,
  defaultView: true,
  timeFormat: true,
  temperatureUnit: true,
  theme: true,
  weather: true,
  sleep: true,
  homeLayout: true,
  companion: true,
  syncIntervalMinutes: true,
  palette: false,
  eventReminders: false,
  countdowns: false,
  messages: false,
  display: false,
  updates: false, // install policy is this machine's
  nightDimming: false,
  screensaver: false, // folder is a local path
  launchOnStartup: false, // machine-local
  routinesDisplay: false,
  groceries: false
}

/** Raw settings keys that are safe to move between machines — derived. */
export const PORTABLE_SETTING_KEYS: string[] = (
  Object.keys(SETTING_PORTABILITY) as (keyof AppSettings)[]
).filter((key) => SETTING_PORTABILITY[key])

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
  /**
   * Applies a restored settings patch after the restore transaction commits —
   * the settings module's commit path, so a restore that changes
   * `companion.port` or `launchOnStartup` restarts the server / rewrites
   * autostart instead of leaving the running system disagreeing with the DB.
   */
  applySettings: (patch: Partial<AppSettings>) => void
}) {
  const { sqlite, getAllSettings, getRaw, setRaw, wall, applySettings } = deps
  const KEY_LAST_AUTO = 'backup.lastAutoAt'
  const KEY_LAST_ERROR = 'backup.lastError'

  /** Serialize the family dataset to a backup object. */
  function exportBackup(): BackupFile {
    const tables: Record<string, unknown[]> = {}
    for (const table of BACKUP_TABLES) {
      tables[table] = sqlite.prepare(`SELECT * FROM ${table}`).all() as unknown[]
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
    const appliedSettings: Record<string, unknown> = {}
    sqlite.transaction(() => {
      // children first — the order is derived from the FK graph (WIPE_ORDER)
      for (const table of WIPE_ORDER) sqlite.exec(`DELETE FROM ${table}`)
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
        appliedSettings[key] = value
      }
    })()
    // Side effects run after the commit, through the settings module's commit
    // path — the keys are allowlisted above, so the cast is guarded.
    if (Object.keys(appliedSettings).length > 0) {
      applySettings(appliedSettings as Partial<AppSettings>)
    }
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

export type BackupService = ReturnType<typeof createBackupService>
