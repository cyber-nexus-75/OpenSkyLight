import type { MainPushEvents, PushChannel } from '@shared/ipc/events'

/**
 * A push sink receives typed events; the payload is unknown at the transport
 * boundary (SSE serialization, Electron IPC), but broadcast() checks every
 * call site against MainPushEvents, so an event nobody declared — or a payload
 * that does not match its declaration — is a type error, not a silent drift.
 */
export type BroadcastSink = (channel: PushChannel, payload: unknown) => void

const sinks = new Set<BroadcastSink>()

/**
 * Register a push sink (Electron windows in the desktop app, SSE clients in
 * server mode). Returns an unsubscribe function.
 */
export function addBroadcastSink(sink: BroadcastSink): () => void {
  sinks.add(sink)
  return () => {
    sinks.delete(sink)
  }
}

/** Fan a push message out to every registered sink; one bad sink never blocks the rest. */
export function broadcast<K extends PushChannel>(channel: K, payload: MainPushEvents[K]): void {
  for (const sink of [...sinks]) {
    try {
      sink(channel, payload)
    } catch (err) {
      console.error(`[bus] sink failed for ${channel}:`, err)
    }
  }
}

/**
 * The type of broadcast itself, for dependency slots that receive it (kiosk,
 * updater, sync scheduler). Typing the slot with the generic signature — not
 * `(channel: string, payload: unknown)` — keeps every call site checked
 * against MainPushEvents all the way through the deps object.
 */
export type BroadcastFn = typeof broadcast
