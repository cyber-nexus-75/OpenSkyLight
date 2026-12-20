import { chmodSync, closeSync, copyFileSync, openSync, readSync, renameSync } from 'node:fs'
import { basename } from 'node:path'
import { WALL_ELF_MAGIC, WALL_SWAP_STAGING_SUFFIX } from '@shared/wall.generated'

/**
 * Is this file something the launcher can run?
 *
 * The same four bytes the launcher reads decide whether an install is worth
 * attempting, so the app asks the question in the same way rather than trusting
 * a file name. A `.deb` is a package: installing one over the running image
 * leaves the wall unable to start. The magic is wall.json's declaration — the
 * same bytes the generated launcher and the admin helper compare — so the three
 * tests cannot drift apart.
 */
export function isAppImage(path: string): boolean {
  let fd: number | null = null
  try {
    fd = openSync(path, 'r')
    const head = Buffer.alloc(4)
    if (readSync(fd, head, 0, 4, 0) !== 4) return false
    return WALL_ELF_MAGIC.every((byte, index) => head[index] === byte)
  } catch {
    return false
  } finally {
    if (fd !== null) closeSync(fd)
  }
}

/**
 * The installable file among the ones an update left behind.
 *
 * A Linux release carries more than one artifact — the AppImage that runs, and
 * a Debian package for people who install by hand — and both are listed in the
 * update metadata (`latest-linux.yml`). electron-updater resolves that list to
 * whichever file it cached first, so "downloaded" can be the `.deb`. Copying
 * that over the AppImage is a wall that cannot start: it is the failure the
 * launcher's rollback exists to catch, and catching it there means every update
 * silently reverts. So the candidate that is actually an AppImage is the one
 * that gets installed, and no candidate means no install.
 */
export function pickAppImage(candidates: readonly string[]): string | null {
  return candidates.find((candidate) => isAppImage(candidate)) ?? null
}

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
 *
 * Refusing a source that is not an AppImage keeps that promise: a failed install
 * throws here, while the running image is still the old, working one.
 */
export function swapAppImage(source: string, target: string): void {
  if (!isAppImage(source)) {
    const kind = /\.deb$/i.test(source) ? 'a Debian package' : 'not an AppImage'
    throw new Error(`${basename(source)} is ${kind}, so it cannot replace ${basename(target)}`)
  }
  const staged = `${target}${WALL_SWAP_STAGING_SUFFIX}`
  copyFileSync(source, staged)
  chmodSync(staged, 0o755)
  renameSync(staged, target)
}
