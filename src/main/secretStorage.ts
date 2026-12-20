import { safeStorage } from 'electron'

/**
 * True when secrets (camera URLs, the UniFi API key, integration passwords) end up
 * effectively in plain text. On Linux without a keyring (gnome-keyring /
 * KWallet), safeStorage falls back to the 'basic_text' backend; server mode
 * reports encryption unavailable and uses the same plain fallback. Settings
 * shows a warning when this is true.
 */
export function secretsStoredAsPlainText(): boolean {
  if (process.platform !== 'linux') return false
  try {
    return (
      !safeStorage.isEncryptionAvailable() ||
      safeStorage.getSelectedStorageBackend() === 'basic_text'
    )
  } catch {
    return true
  }
}
