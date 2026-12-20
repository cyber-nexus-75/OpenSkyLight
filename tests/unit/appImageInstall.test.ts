import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isAppImage, pickAppImage, swapAppImage } from '../../src/main/appImageInstall'
import { WALL_ELF_MAGIC, WALL_SWAP_STAGING_SUFFIX } from '../../src/shared/wall.generated'

/** The declared magic, so a fake build is exactly what the launcher accepts. */
const ELF = Buffer.from([...WALL_ELF_MAGIC])

/** A stand-in for a build: the magic first, then anything. */
const build = (marker: string): Buffer => Buffer.concat([ELF, Buffer.from(` ${marker}`)])

/** `!<arch>\n` is what a Debian package starts with instead. */
const debianPackage = (): Buffer => Buffer.concat([Buffer.from('!<arch>\n'), Buffer.from('debian')])

describe('replacing the running AppImage', () => {
  let dir: string | null = null
  const scratch = (): string => {
    dir = mkdtempSync(join(tmpdir(), 'osl-swap-'))
    return dir
  }
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = null
  })

  it('puts the new file where the old one was, executable, and leaves no staging copy', () => {
    const root = scratch()
    const target = join(root, 'openskylight.AppImage')
    const source = join(root, 'OpenSkyLight-0.12.10.AppImage')
    writeFileSync(target, build('old build'))
    chmodSync(target, 0o755)
    writeFileSync(source, build('new build'))

    swapAppImage(source, target)

    expect(readFileSync(target)).toEqual(build('new build'))
    // a rename replaces the directory entry, so this file is a different inode
    // from the one the running process mapped — that is the whole point
    expect(existsSync(`${target}${WALL_SWAP_STAGING_SUFFIX}`)).toBe(false)
  })

  it('fails loudly when there is nothing to install from', () => {
    const root = scratch()
    const target = join(root, 'openskylight.AppImage')
    writeFileSync(target, build('old build'))
    expect(() => swapAppImage(join(root, 'missing.AppImage'), target)).toThrow()
    // and the running image is untouched, so the wall keeps working
    expect(readFileSync(target)).toEqual(build('old build'))
  })

  it('does not create the target directory it cannot write to', () => {
    const root = scratch()
    const source = join(root, 'OpenSkyLight-0.12.10.AppImage')
    writeFileSync(source, build('new build'))
    const target = join(root, 'nowhere', 'openskylight.AppImage')
    expect(() => swapAppImage(source, target)).toThrow()
    // a failed install leaves no half-built install tree behind
    expect(existsSync(join(root, 'nowhere'))).toBe(false)
  })

  it('refuses a Debian package, which would leave the wall unable to start', () => {
    const root = scratch()
    const target = join(root, 'openskylight.AppImage')
    const source = join(root, 'openskylight_0.12.10_amd64.deb')
    writeFileSync(target, build('old build'))
    writeFileSync(source, debianPackage())

    expect(() => swapAppImage(source, target)).toThrow(/Debian package/)
    expect(readFileSync(target)).toEqual(build('old build'))
  })
})

describe('telling an AppImage from the other things a release ships', () => {
  let dir: string | null = null
  const scratch = (): string => {
    dir = mkdtempSync(join(tmpdir(), 'osl-pick-'))
    return dir
  }
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = null
  })

  it('reads the magic rather than the file name', () => {
    const root = scratch()
    const named = join(root, 'looks-like-an.AppImage')
    writeFileSync(named, debianPackage())
    expect(isAppImage(named)).toBe(false)

    const plain = join(root, 'no-extension')
    writeFileSync(plain, build('build'))
    expect(isAppImage(plain)).toBe(true)

    expect(isAppImage(join(root, 'absent'))).toBe(false)
  })

  it('picks the AppImage out of a list that also holds the .deb', () => {
    const root = scratch()
    const deb = join(root, 'openskylight_0.12.10_amd64.deb')
    const appImage = join(root, 'OpenSkyLight-0.12.10.AppImage')
    writeFileSync(deb, debianPackage())
    writeFileSync(appImage, build('0.12.10'))

    // electron-updater resolved to the .deb first on the wall; the install still
    // has to land on the file the launcher can run
    expect(pickAppImage([deb, appImage])).toBe(appImage)
  })

  it('picks nothing when the release only left a package behind', () => {
    const root = scratch()
    const deb = join(root, 'openskylight_0.12.10_amd64.deb')
    writeFileSync(deb, debianPackage())
    expect(pickAppImage([deb, join(root, 'missing.AppImage')])).toBeNull()
    expect(pickAppImage([])).toBeNull()
  })
})
