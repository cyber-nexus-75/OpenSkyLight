import { eq } from 'drizzle-orm'
import type { AppDb } from '../db/client'
import { settings } from '../db/schema'
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/types'
import { DEFAULT_PALETTE, isPaletteSetting } from '@shared/themes'

export function createSettingsService(db: AppDb) {
  function getAll(): AppSettings {
    const rows = db.select().from(settings).all()
    const stored: Record<string, unknown> = {}
    const known = new Set(Object.keys(DEFAULT_SETTINGS))
    for (const row of rows) {
      // internal keys (e.g. encrypted Google credentials) never cross to the renderer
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
    // a row written before the holiday list was added replaces the whole display
    // object with one that has no list in it; the missing members take their
    // defaults rather than leaving the frame with nothing to read
    merged.display = { ...DEFAULT_SETTINGS.display, ...(merged.display ?? {}) }
    if (!Array.isArray(merged.display.holidays)) {
      merged.display.holidays = [...DEFAULT_SETTINGS.display.holidays]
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
    return getAll()
  }

  return { getAll, set, getRaw, setRaw, deleteRaw }
}

export type SettingsService = ReturnType<typeof createSettingsService>
