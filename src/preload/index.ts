import { contextBridge, ipcRenderer } from 'electron'
import { ALLOWED_CHANNEL_PREFIXES } from '@shared/ipc/contract'
import type { MainPushEvents, PushChannel } from '@shared/ipc/events'

const ALLOWED_INVOKE_PREFIXES = ALLOWED_CHANNEL_PREFIXES
const PUSH_PREFIX = 'push:'

export interface OslBridge {
  invoke(channel: string, payload: unknown): Promise<unknown>
  on<K extends PushChannel>(channel: K, callback: (data: MainPushEvents[K]) => void): () => void
}

const bridge: OslBridge = {
  invoke(channel, payload) {
    if (!ALLOWED_INVOKE_PREFIXES.some((p) => channel.startsWith(p))) {
      return Promise.reject(new Error(`Blocked IPC channel: ${channel}`))
    }
    return ipcRenderer.invoke(channel, payload)
  },
  on(channel, callback) {
    if (!channel.startsWith(PUSH_PREFIX)) return () => {}
    const listener = (_event: Electron.IpcRendererEvent, data: unknown): void =>
      callback(data as MainPushEvents[typeof channel])
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

contextBridge.exposeInMainWorld('osl', bridge)
