import { chmodSync, copyFileSync, renameSync } from 'node:fs'

/**
 * Replacing the AppImage the wall is running from.
 *
 * electron-updater does this with a helper script and a `quitAndInstall` that
 * says nothing when it declines, which on a kiosk with a supervisor is the worst
 * of both worlds: the tap does nothing, and nothing says why. The supervisor
 * (`Restart=always`) already knows how to start the launcher, so the install is
 * two steps — put the new file in place, then exit — and the wall comes back on
 * the new version by itself.
 *
 * The copy lands beside the target and is renamed over it. A rename replaces the
 * directory entry, so the image that is still mapped by this process keeps its
 * inode: writing into the running file would corrupt it.
 */
export function swapAppImage(source: string, target: string): void {
  const staged = `${target}.new`
  copyFileSync(source, staged)
  chmodSync(staged, 0o755)
  renameSync(staged, target)
}
