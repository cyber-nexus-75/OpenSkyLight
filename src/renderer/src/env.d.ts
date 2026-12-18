/// <reference types="vite/client" />

declare global {
  interface Window {
    /** set by the browser transport; absent in Electron, where main owns the clipboard */
    oslTransport?: 'web'
    osl: {
      invoke(channel: string, payload: unknown): Promise<unknown>
      on(channel: string, callback: (data: unknown) => void): () => void
    }
  }
}

export {}
