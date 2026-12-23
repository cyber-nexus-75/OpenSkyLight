/// <reference types="vite/client" />

import type { MainPushEvents, PushChannel } from '@shared/ipc/events'

declare global {
  interface Window {
    /** set by the browser transport; absent in Electron, where main owns the clipboard */
    oslTransport?: 'web'
    osl: {
      invoke(channel: string, payload: unknown): Promise<unknown>
      /**
       * Push subscriptions are typed against MainPushEvents: an event main
       * never declared — or a payload that does not match its declaration — is
       * a type error here instead of a silent `as` cast at the call site.
       */
      on<K extends PushChannel>(channel: K, callback: (data: MainPushEvents[K]) => void): () => void
    }
  }
}

export {}
