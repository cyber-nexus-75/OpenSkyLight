import { eq } from 'drizzle-orm'
import type { AppDb } from '../db/client'
import { settings } from '../db/schema'
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/types'
import { DEFAULT_PALETTE, isPaletteSetting } from '@shared/themes'

export function createSettingsService(db: AppDb) {
  /**
   * Appliers run after every committed settings change, whoever wrote it — the
   * IPC handler, kiosk pickFolder, or a backup restore. The side effects (OS
   * autostart, Companion server restart) used to live in the settings:set IPC
   * handler, so any writer that bypassed it — notably ADR-0002's symmetric
   * restore — silently skipped them and left the running system disagreeing
   * with the database until reboot.
   */
  const appliers: Array<(patch: Partial<AppSettings>) => void> = []

  /** Register an applier; called once at the composition root, after the
   *  services it touches exist. */
  function onApply(fn: (patch: Partial<AppSettings>) => void): void {
    appliers.push(fn)
  }

  /** Notify appliers without writing — for writers that commit inside their
   *  own transaction (backup restore) and apply after it commits. */
  function apply(patch: Partial<AppSettings>): void {
    for (const fn of appliers) fn(patch)
  }

  function getAll(): AppSettings {
    const rows = db.select().from(settings).all()
    const stored: Record<string, unknown> = {}
    const known = new Set(Object.keys(DEFAULT_SETTINGS))
    for (const row of rows) {
      // internal keys (e.g. encrypted credentials) never cross to the renderer
      if (!known.has(row.key)) continue
      try {
        stored[row.key] = JSON.parse(row.value)
      } catch {
        // ignore corrupt values; defaults win
      }
    }
    const merged = { ...DEFAULT_SETTINGS, ...stored } as AppSettings
    // a palette id that no longer exists (or a hand-edited DB row) would leave
    // the UI without colours; the default palette is always paintable
    if (!isPaletteSetting(merged.palette)) merged.palette = DEFAULT_PALETTE
    // a row written before a member existed replaces the whole display object, so
    // the members are taken one by one: an unknown key in the database is dropped
    // rather than carried into a shape the app no longer has
    merged.display = {
      textScale: merged.display?.textScale ?? DEFAULT_SETTINGS.display.textScale
    }
    return merged
  }

  /** Raw access for internal (non-renderer) keys like encrypted credentials. */
  function getRaw(key: string): string | null {
    const [row] = db.select().from(settings).where(eq(settings.key, key)).all()
    return row?.value ?? null
  }

  function setRaw(key: string, value: string): void {
    const existing = db.select().from(settings).where(eq(settings.key, key)).all()
    if (existing.length > 0) db.update(settings).set({ value }).where(eq(settings.key, key)).run()
    else db.insert(settings).values({ key, value }).run()
  }

  function deleteRaw(key: string): void {
    db.delete(settings).where(eq(settings.key, key)).run()
  }

  function set(patch: Partial<AppSettings>): AppSettings {
    db.transaction((tx) => {
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) continue
        const json = JSON.stringify(value)
        const existing = tx.select().from(settings).where(eq(settings.key, key)).all()
        if (existing.length > 0) {
          tx.update(settings).set({ value: json }).where(eq(settings.key, key)).run()
        } else {
          tx.insert(settings).values({ key, value: json }).run()
        }
      }
    })
    apply(patch)
    return getAll()
  }

  return { getAll, set, apply, onApply, getRaw, setRaw, deleteRaw }
}

export type SettingsService = ReturnType<typeof createSettingsService>
