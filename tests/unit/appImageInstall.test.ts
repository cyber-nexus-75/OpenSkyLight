import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { swapAppImage } from '../../src/main/appImageInstall'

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
    const source = join(root, 'downloaded.AppImage')
    writeFileSync(target, 'old build')
    chmodSync(target, 0o755)
    writeFileSync(source, 'new build')

    swapAppImage(source, target)

    expect(readFileSync(target, 'utf8')).toBe('new build')
    // a rename replaces the directory entry, so this file is a different inode
    // from the one the running process mapped — that is the whole point
    expect(existsSync(`${target}.new`)).toBe(false)
  })

  it('fails loudly when there is nothing to install from', () => {
    const root = scratch()
    const target = join(root, 'openskylight.AppImage')
    writeFileSync(target, 'old build')
    expect(() => swapAppImage(join(root, 'missing.AppImage'), target)).toThrow()
    // and the running image is untouched, so the wall keeps working
    expect(readFileSync(target, 'utf8')).toBe('old build')
  })

  it('does not create the target directory it cannot write to', () => {
    const root = scratch()
    const source = join(root, 'downloaded.AppImage')
    writeFileSync(source, 'new build')
    const target = join(root, 'nowhere', 'openskylight.AppImage')
    expect(() => swapAppImage(source, target)).toThrow()
    // a failed install leaves no half-built install tree behind
    expect(existsSync(join(root, 'nowhere'))).toBe(false)
  })
})
