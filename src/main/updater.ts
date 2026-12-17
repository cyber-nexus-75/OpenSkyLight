import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { DateTime } from 'luxon'
import type { UpdateCheckDto } from '@shared/types'
import type { SettingsService } from './services/settingsService'

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

/**
 * Auto-update from GitHub Releases. Updates download in the background;
 * the kiosk installs them either when the user taps "Restart now" or
 * automatically during the quiet hours (03:30), so a wall display stays
 * current without anyone touching it.
 *
 * The setting exists because a kiosk on a public wall is not always somewhere
 * you want a release landing at 3:30am: with automatic updates off, the timer
 * skips its checks and the only way an update arrives is someone pressing the
 * button. A manual check still reports what is out there.
 */
export function createUpdater(deps: {
  broadcast: (channel: string, payload: unknown) => void
  settings: SettingsService
}) {
  let downloadedVersion: string | null = null
  let installTimer: NodeJS.Timeout | null = null

  function automatic(): boolean {
    return deps.settings.getAll().updates.auto
  }

  function scheduleQuietInstall(): void {
    if (installTimer) clearTimeout(installTimer)
    const now = DateTime.now()
    let target = now.set({ hour: 3, minute: 30, second: 0, millisecond: 0 })
    if (target <= now) target = target.plus({ days: 1 })
    installTimer = setTimeout(() => quitAndInstall(), target.diff(now).toMillis())
  }

  function quitAndInstall(): void {
    if (!downloadedVersion) return
    autoUpdater.quitAndInstall(true, true) // silent install, relaunch after
  }

  function start(): void {
    if (!app.isPackaged) return // updater is meaningless (and errors) in dev

    autoUpdater.autoDownload = automatic()
    autoUpdater.autoInstallOnAppQuit = automatic()

    autoUpdater.on('update-downloaded', (info) => {
      downloadedVersion = info.version
      deps.broadcast('push:updateReady', { version: info.version })
      // an automatic household gets it during the night; a manual one asked
      // for the download explicitly, so it stays on the banner
      if (automatic()) scheduleQuietInstall()
    })
    autoUpdater.on('error', (err) => {
      // offline kiosks hit this routinely; log and try again next interval
      console.error('[updater]', err.message)
    })

    const check = (): void => {
      if (!automatic()) return
      autoUpdater.autoDownload = true
      autoUpdater.checkForUpdates().catch(() => undefined)
    }
    setTimeout(check, 30_000) // let the app settle first
    setInterval(check, CHECK_INTERVAL_MS)
  }

  /**
   * The button in Settings. Ignores the automatic setting, because a person
   * pressed it — but it only *downloads* when automatic updates are on; with
   * them off it reports the version and leaves the choice standing.
   */
  async function checkNow(): Promise<UpdateCheckDto> {
    if (!app.isPackaged) return { status: 'unsupported', version: null }
    const auto = automatic()
    autoUpdater.autoDownload = auto
    autoUpdater.autoInstallOnAppQuit = auto
    try {
      const result = await autoUpdater.checkForUpdates()
      if (!result || !result.isUpdateAvailable) return { status: 'current', version: app.getVersion() }
      return { status: auto ? 'downloading' : 'available', version: result.updateInfo.version }
    } catch (err) {
      return {
        status: 'error',
        version: null,
        message: err instanceof Error ? err.message : 'Could not reach GitHub'
      }
    }
  }

  return { start, quitAndInstall, checkNow }
}

export type Updater = ReturnType<typeof createUpdater>
