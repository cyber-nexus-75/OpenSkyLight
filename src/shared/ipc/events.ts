import type { MutationDomain } from './channels'

/** Push events from main -> renderer (sync engine, kiosk state). */
export type MainPushEvents = {
  'push:dataChanged': {
    domain: MutationDomain
  }
  'push:syncStatus': { state: 'idle' | 'syncing' | 'error'; message?: string }
  'push:syncConflict': { title: string }
  'push:kioskIdle': { state: 'active' | 'screensaver' }
  'push:sleepState': { sleeping: boolean }
  'push:updateReady': { version: string }
  /** a wallnote was written from another surface; the wall repaints it */
  'push:wallnoteChanged': { text: string; updatedAt: string }
  /** the AI scan queued drafts for the kiosk review screen */
  'push:aiDrafts': { count: number; source: string }
  /** the doorbell rang; the wall shows the camera */
  'push:doorbellRing': { at: string }
  /** screensaver photos synced in the background */
  'push:screensaverPhotos': { changed: number }
}

export type PushChannel = keyof MainPushEvents

export const PUSH_CHANNEL_PREFIX = 'push:'
