import { DateTime } from 'luxon'
import type { SettingsService } from './settingsService'
import type { AiService, AiImportInput } from './aiService'
import type { WebdavService } from './webdavService'
import type { AiEventDraft } from '@shared/types'
import { AppError } from './errors'

const KEY_LAST_SCAN = 'aiScan.lastAt'
const KEY_PENDING = 'aiScan.pending'
const SCAN_INTERVAL_MS = 12 * 60 * 60 * 1000 // roughly twice a day

/** One review batch in the pending queue. */
export interface PendingBatch {
  drafts: AiEventDraft[]
  source: string
}

/** The queue keeps the newest 20 batches. */
const MAX_PENDING = 20

export interface ScanResult {
  drafts: number
  files: string[]
  error: string | null
}

/**
 * Watches the WebDAV `scan-me/` subfolder: drop a school flyer PDF or a photo
 * of the soccer schedule into Nextcloud, and the kiosk pre-drafts events for
 * review. Drafts are broadcast to the kiosk for the review screen — never
 * auto-committed. Processed files move to `scanned/` so they run once.
 *
 * The module also owns the pending-draft queue (the `aiScan.pending` blob):
 * the parse/push/splice/filter semantics used to be copied across the
 * composition roots' onDrafts closures and three router handlers, and the
 * copies could drift.
 */
export function createAiScanService(deps: {
  settings: SettingsService
  ai: AiService
  webdav: WebdavService
  /** notified after a batch is enqueued — the push:aiDrafts broadcast */
  onDrafts: (drafts: AiEventDraft[], source: string) => void
}) {
  const { settings, ai, webdav, onDrafts } = deps

  /** null when the blob is corrupt — callers decide how to heal it. */
  function readPending(): PendingBatch[] | null {
    const raw = settings.getRaw(KEY_PENDING)
    if (!raw) return []
    try {
      return JSON.parse(raw) as PendingBatch[]
    } catch {
      return null
    }
  }

  /** The batches waiting for review at the wall, oldest first. */
  function pending(): PendingBatch[] {
    return readPending() ?? []
  }

  /** Append a batch, keeping the newest MAX_PENDING; a corrupt blob is replaced. */
  function enqueue(drafts: AiEventDraft[], source: string): void {
    const queue = readPending() ?? []
    queue.push({ drafts, source })
    settings.setRaw(KEY_PENDING, JSON.stringify(queue.slice(-MAX_PENDING)))
  }

  function clear(): void {
    settings.setRaw(KEY_PENDING, '[]')
  }

  /** Remove one draft from one batch; empty batches drop out of the queue.
   *  A corrupt blob is reset to empty, as the router handler always did. */
  function removeDraft(batch: number, index: number): void {
    const queue = readPending()
    if (queue === null) {
      clear()
      return
    }
    const target = queue[batch]
    if (!target) return
    target.drafts.splice(index, 1)
    settings.setRaw(KEY_PENDING, JSON.stringify(queue.filter((b) => b.drafts.length > 0)))
  }

  async function scanNow(force = false): Promise<ScanResult> {
    const last = Number(settings.getRaw(KEY_LAST_SCAN) ?? 0)
    const now = Date.now()
    if (!force && Number.isFinite(last) && now - last < SCAN_INTERVAL_MS) {
      return { drafts: 0, files: [], error: null }
    }
    settings.setRaw(KEY_LAST_SCAN, String(now))
    try {
      const files = await webdav.listFolder('scan-me')
      let totalDrafts = 0
      const processed: string[] = []
      const errors: string[] = []
      for (const file of files.slice(0, 10)) {
        try {
          const bytes = await webdav.downloadFromFolder('scan-me', file.name)
          const input: AiImportInput = /\.json$/i.test(file.name)
            ? { text: bytes.toString('utf8'), images: [], tz: tzNow() }
            : { text: `Extract the events from this file (${file.name}).`, images: [bytes.toString('base64')], tz: tzNow() }
          const drafts = await ai.importEvents(input)
          if (drafts.length > 0) {
            totalDrafts += drafts.length
            enqueue(drafts, file.name)
            onDrafts(drafts, file.name)
          }
          // success: archive then remove from scan-me so it isn't re-imported.
          // on failure we leave the file in place for the next cycle instead of
          // silently eating the family's flyer.
          await webdav.uploadFile(file.name, bytes, { subfolder: 'scanned' })
          await webdav.deleteFromFolder('scan-me', file.name)
          processed.push(file.name)
        } catch (err) {
          errors.push(`${file.name}: ${err instanceof Error ? err.message : 'failed'}`)
        }
      }
      if (errors.length > 0 && processed.length === 0) {
        return { drafts: totalDrafts, files: processed, error: errors.join('; ') }
      }
      return { drafts: totalDrafts, files: processed, error: null }
    } catch (err) {
      if (err instanceof AppError && err.code === 'NOT_CONFIGURED') {
        return { drafts: 0, files: [], error: null } // no webdav configured — skip quietly
      }
      return { drafts: 0, files: [], error: err instanceof Error ? err.message : 'scan failed' }
    }
  }

  return { scanNow, pending, enqueue, clear, removeDraft }
}

export type AiScanService = ReturnType<typeof createAiScanService>

function tzNow(): string {
  return DateTime.local().zoneName ?? 'UTC'
}
