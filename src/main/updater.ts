import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateDownloadedEvent } from 'electron-updater'
import { swapAppImage } from './appImageInstall'
import { DateTime } from 'luxon'
import type { UpdateCheckDto, UpdateInstallDto } from '@shared/types'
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
  /** where electron-updater put the new AppImage; the file this replaces itself with */
  let downloadedFile: string | null = null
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

  /**
   * Put the downloaded AppImage in place and exit; the supervisor starts the
   * launcher again, with the flags the wall needs.
   *
   * This does not call `autoUpdater.quitAndInstall`. That path spawns a helper
   * script and returns silently when it cannot install — which is what a tap on
   * "Restart now" did on the Surface: nothing at all, and no reason. Doing the
   * two steps here means an install that cannot happen reports itself.
   */
  function installNow(): UpdateInstallDto {
    if (!downloadedFile) {
      return { status: 'nothing', message: 'No update has been downloaded yet' }
    }
    const target = process.env.APPIMAGE
    if (!target) {
      return {
        status: 'error',
        message: 'This build is not running from an AppImage, so it cannot replace itself'
      }
    }
    try {
      swapAppImage(downloadedFile, target)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[updater] install failed:', message)
      return { status: 'error', message }
    }
    console.error(`[updater] installed v${downloadedVersion ?? '?'} over ${target}; restarting`)
    // let the reply reach the renderer before the process goes
    setTimeout(() => app.quit(), 200)
    return { status: 'restarting' }
  }

  /** The quiet-hours timer and the button do the same thing, by the same rule. */
  function quitAndInstall(): void {
    if (!downloadedFile) return
    const result = installNow()
    if (result.status === 'error') {
      // overnight there is nobody to tell; the journal is the only reader
      console.error('[updater] quiet install could not run:', result.message)
    }
  }

  function start(): void {
    if (!app.isPackaged) return // updater is meaningless (and errors) in dev

    autoUpdater.autoDownload = automatic()
    autoUpdater.autoInstallOnAppQuit = automatic()

    autoUpdater.on('update-downloaded', (info: UpdateDownloadedEvent) => {
      downloadedVersion = info.version
      downloadedFile = info.downloadedFile ?? null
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

  return { start, installNow, quitAndInstall, checkNow }
}

export type Updater = ReturnType<typeof createUpdater>
