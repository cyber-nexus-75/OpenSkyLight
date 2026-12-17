import { describe, expect, it } from 'vitest'
import { join, resolve } from 'node:path'
import { captionPathFor, isVideoName, resolveMediaInDir } from '../../src/main/kiosk/photoGuard'

const dir = resolve('/home/user/screensaver-cache')

describe('photo guard (osl-photo:// path resolution)', () => {
  it('accepts a plain photo name', () => {
    expect(resolveMediaInDir(dir, 'sunset.jpg')).toBe(join(dir, 'sunset.jpg'))
    expect(resolveMediaInDir(dir, 'IMG_0001.webp')).toBe(join(dir, 'IMG_0001.webp'))
  })

  it('blocks traversal out of the dir', () => {
    expect(resolveMediaInDir(dir, '../secrets.txt')).toBeNull()
    expect(resolveMediaInDir(dir, '..\\secrets.txt')).toBeNull()
    expect(resolveMediaInDir(dir, 'sub/../../escape.png')).toBeNull()
  })

  it('blocks sibling directories whose name prefixes the dir name (prefix bug)', () => {
    // resolves to /home/user/screensaver-cache-evil/x.png — used to pass a
    // startsWith(dir) check without a trailing separator
    expect(resolveMediaInDir(dir, '../screensaver-cache-evil/x.png')).toBeNull()
  })

  it('blocks the dir itself and non-file names', () => {
    expect(resolveMediaInDir(dir, '')).toBeNull()
    expect(resolveMediaInDir(dir, '.')).toBeNull()
    expect(resolveMediaInDir(dir, '.hidden.png')).toBeNull()
  })

  it('allows one album segment, and still refuses to climb out of it', () => {
    expect(resolveMediaInDir(dir, 'summer/beach.jpg')).toBe(join(dir, 'summer', 'beach.jpg'))
    expect(resolveMediaInDir(dir, 'summer/../../etc/passwd.png')).toBeNull()
    expect(resolveMediaInDir(dir, 'summer/nested/deep.jpg')).toBeNull()
    expect(resolveMediaInDir(dir, 'summer/.hidden.jpg')).toBeNull()
    expect(resolveMediaInDir(dir, 'summer')).toBeNull()
  })

  it('accepts video containers and knows them apart from stills', () => {
    expect(resolveMediaInDir(dir, 'clip.mp4')).toBe(join(dir, 'clip.mp4'))
    expect(resolveMediaInDir(dir, 'summer/clip.webm')).toBe(join(dir, 'summer', 'clip.webm'))
    expect(isVideoName('clip.mp4')).toBe(true)
    expect(isVideoName('clip.MOV')).toBe(true)
    expect(isVideoName('sunset.jpg')).toBe(false)
  })

  it('names the caption sidecar beside the media, not instead of it', () => {
    expect(captionPathFor('/photos/beach.jpg')).toBe('/photos/beach.jpg.txt')
  })

  it('blocks non-photo extensions', () => {
    expect(resolveMediaInDir(dir, 'notes.txt')).toBeNull()
    expect(resolveMediaInDir(dir, 'db.sqlite')).toBeNull()
    expect(resolveMediaInDir(dir, 'noext')).toBeNull()
  })
})
