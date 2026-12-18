import { ipcInvoke } from '../api/client'

/**
 * The wall's clipboard.
 *
 * Inside the kiosk window, copy and paste go through main rather than
 * `navigator.clipboard`: the renderer is sandboxed and its clipboard access is a
 * permission Chromium can refuse, and a refusal there is silent — the button
 * flashes and nothing lands. Main reads and writes the OS clipboard itself,
 * which is the clipboard a physical keyboard would use too.
 *
 * A page that installed the browser bridge is the other way round: that page's
 * clipboard is the browser's own, and the server's is not where a pasted value
 * needs to go.
 */

function browserOwnsClipboard(): boolean {
  return window.oslTransport === 'web'
}

export async function copyText(text: string): Promise<void> {
  if (!browserOwnsClipboard()) {
    try {
      await ipcInvoke('app:copyText', { text })
      return
    } catch {
      // fall through to the browser clipboard: a dev renderer has no handler
    }
  }
  await navigator.clipboard.writeText(text)
}

export async function readClipboardText(): Promise<string> {
  if (!browserOwnsClipboard()) {
    try {
      const { text } = await ipcInvoke('app:readClipboard', undefined)
      return text
    } catch {
      // fall through, as above
    }
  }
  return navigator.clipboard.readText()
}
