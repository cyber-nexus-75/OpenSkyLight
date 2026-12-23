import type { BroadcastFn } from './ipc/bus'
import { basename, dirname, join } from 'node:path'
import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateDownloadedEvent } from 'electron-updater'
import { pickAppImage, swapAppImage } from './appImageInstall'
import type { UpdateCheckDto, UpdateInstallDto } from '@shared/types'
import { isQuietInstallDue, nextQuietInstall } from '@shared/quietInstall'
import type { SettingsService } from './services/settingsService'

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

/**
 * How often the wall asks whether the quiet hour has arrived.
 *
 * This used to be one `setTimeout` aimed at 3:30 the following morning. A single
 * timer that long is the wrong instrument on a device that suspends: libuv stops
 * counting while the machine sleeps, so a kiosk that naps at 02:00 fires late —
 * and one that was asleep across 03:30 fires late into the morning, which is the
 * one time nobody wants the display to restart. A short tick that compares the
 * wall clock cannot drift, and it costs nothing.
 */
const QUIET_TICK_MS = 30 * 1000

/**
 * Every file an update left in the updater's cache.
 *
 * `downloadedFile` is the one artifact electron-updater resolved to, and on
 * Linux that is sometimes the release's Debian package rather than its AppImage
 * — both are listed in `latest-linux.yml`, and the updater does not care which
 * of them it is handing back. `files` is the same list, so the AppImage's cache
 * path can be named beside it and the install can choose.
 */
function downloadedPaths(info: UpdateDownloadedEvent): string[] {
  const paths = [info.downloadedFile]
  const dir = dirname(info.downloadedFile)
  for (const file of info.files) paths.push(join(dir, basename(file.url)))
  return paths
}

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
  broadcast: BroadcastFn
  settings: SettingsService
}) {
  let downloadedVersion: string | null = null
  /** everything electron-updater fetched; only one of them is runnable */
  let downloadedFiles: string[] = []
  /** the 3:30am this download is waiting for; null when nothing is waiting */
  let quietAt: Date | null = null

  function automatic(): boolean {
    return deps.settings.getAll().updates.auto
  }

  function scheduleQuietInstall(): void {
    quietAt = nextQuietInstall(new Date())
    console.error(
      `[updater] v${downloadedVersion ?? '?'} downloaded; installing at ${quietAt.toLocaleString()}`
    )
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
    if (downloadedFiles.length === 0) {
      return { status: 'nothing', message: 'No update has been downloaded yet' }
    }
    const source = pickAppImage(downloadedFiles)
    if (!source) {
      // The download is not something a wall can run. Say which file it was:
      // a `.deb` here is the release's fault, not the wall's.
      return {
        status: 'error',
        message: `The downloaded update is not an AppImage (${downloadedFiles
          .map((file) => basename(file))
          .join(', ')})`
      }
    }
    const target = process.env.APPIMAGE
    if (!target) {
      return {
        status: 'error',
        message: 'This build is not running from an AppImage, so it cannot replace itself'
      }
    }
    try {
      swapAppImage(source, target)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[updater] install failed:', message)
      return { status: 'error', message }
    }
    console.error(
      `[updater] installed v${downloadedVersion ?? '?'} from ${basename(source)} over ${target}; restarting`
    )
    // let the reply reach the renderer before the process goes
    setTimeout(() => app.quit(), 200)
    return { status: 'restarting' }
  }

  /** The quiet-hour tick and the button do the same thing, by the same rule. */
  function quitAndInstall(): void {
    if (downloadedFiles.length === 0) return
    const result = installNow()
    if (result.status === 'error') {
      // overnight there is nobody to tell; the journal is the only reader
      console.error('[updater] quiet install could not run:', result.message)
    }
  }

  function start(): void {
    if (!app.isPackaged) return // updater is meaningless (and errors) in dev

    autoUpdater.autoDownload = automatic()
    // Never let electron-updater install on quit: this app replaces its own
    // AppImage and then exits, so a second installer racing it over the same
    // file is how a kiosk ends up with no launcher at all. Its helper also
    // declines silently, which is what made the old "Restart now" look dead.
    autoUpdater.autoInstallOnAppQuit = false

    autoUpdater.on('update-downloaded', (info: UpdateDownloadedEvent) => {
      downloadedVersion = info.version
      downloadedFiles = downloadedPaths(info)
      deps.broadcast('push:updateReady', { version: info.version })
      // an automatic household gets it during the night; a manual one asked
      // for the download explicitly, so it stays on the banner
      if (automatic()) scheduleQuietInstall()
    })
    autoUpdater.on('error', (err) => {
      // offline kiosks hit this routinely; log and try again next interval
      console.error('[updater]', err.message)
    })
    // The journal is the only witness at 3am: without this the wall's update
    // state is invisible and a silent kiosk looks like a broken one.
    autoUpdater.on('update-available', (info) => {
      console.error(`[updater] v${info.version} is available`)
    })
    autoUpdater.on('update-not-available', () => {
      console.error(`[updater] v${app.getVersion()} is current`)
    })

    /**
     * Ask, and say what came back. The check is the half that can fail on the
     * wall without anyone touching it — a missing clock, a DNS hiccup, a
     * release that is not published yet — so its outcome is logged rather than
     * swallowed.
     */
    const check = (): void => {
      if (!automatic()) return
      autoUpdater.autoDownload = true
      autoUpdater.checkForUpdates().catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err)
        console.error('[updater] check failed:', message)
      })
    }
    setTimeout(check, 30_000) // let the app settle first
    setInterval(check, CHECK_INTERVAL_MS)

    // the quiet hour, asked as a question about the clock rather than awaited
    setInterval(() => {
      if (downloadedFiles.length === 0 || !quietAt) return
      if (!isQuietInstallDue(new Date(), quietAt)) return
      const due = quietAt
      quietAt = null
      console.error(
        `[updater] quiet hour reached (${due.toLocaleString()}); installing v${downloadedVersion ?? '?'}`
      )
      quitAndInstall()
    }, QUIET_TICK_MS)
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
    autoUpdater.autoInstallOnAppQuit = false
    try {
      const result = await autoUpdater.checkForUpdates()
      if (!result || !result.isUpdateAvailable) {
        console.error(`[updater] check (asked at the wall): v${app.getVersion()} is current`)
        return { status: 'current', version: app.getVersion() }
      }
      console.error(
        `[updater] check (asked at the wall): v${result.updateInfo.version} is available` +
          (auto ? ', downloading' : '')
      )
      return { status: auto ? 'downloading' : 'available', version: result.updateInfo.version }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not reach GitHub'
      console.error('[updater] check (asked at the wall) failed:', message)
      return { status: 'error', version: null, message }
    }
  }

  return { start, installNow, quitAndInstall, checkNow }
}

export type Updater = ReturnType<typeof createUpdater>
