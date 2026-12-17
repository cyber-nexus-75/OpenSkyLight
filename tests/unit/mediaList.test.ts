import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { albumsIn, listMediaInDir } from '../../src/main/kiosk/mediaList'

/**
 * The screensaver reads a real folder, so the tests write one. What matters:
 * a photo and a video are both shown and told apart, a subfolder is an album
 * that can be switched off, and a caption comes from a sidecar beside the file.
 */
describe('screensaver media listing', () => {
  let dir: string

  const touch = (relative: string, content = 'x'): void => {
    const full = join(dir, relative)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content)
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'osl-media-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('lists photos and videos, and knows which is which', () => {
    touch('beach.jpg')
    touch('party.mp4')
    touch('clip.MOV')
    const items = listMediaInDir(dir, [])
    expect(items.map((i) => [i.name, i.kind])).toEqual([
      ['beach.jpg', 'photo'],
      ['clip.MOV', 'video'],
      ['party.mp4', 'video']
    ])
    expect(items[0].url).toBe('osl-photo://photos/beach.jpg')
  })

  it('ignores files that are neither, and hidden ones', () => {
    touch('beach.jpg')
    touch('notes.txt')
    touch('.hidden.jpg')
    touch('song.mp3')
    expect(listMediaInDir(dir, []).map((i) => i.name)).toEqual(['beach.jpg'])
  })

  it('treats a subfolder as an album, with a URL that carries the album', () => {
    touch('summer/beach.jpg')
    const [item] = listMediaInDir(dir, [])
    expect(item).toMatchObject({ album: 'summer', name: 'beach.jpg' })
    expect(item.url).toBe('osl-photo://photos/summer/beach.jpg')
  })

  it('leaves out an album that is switched off, and keeps the rest', () => {
    touch('summer/beach.jpg')
    touch('winter/snow.jpg')
    touch('root.jpg')
    const items = listMediaInDir(dir, ['winter'])
    // root files first, then albums, as the listing always sorts
    expect(items.map((i) => i.name)).toEqual(['root.jpg', 'snow.jpg'])
  })

  it('an empty filter means every album', () => {
    touch('summer/beach.jpg')
    touch('winter/snow.jpg')
    expect(listMediaInDir(dir, [])).toHaveLength(2)
  })

  it('reads a caption from the sidecar beside the photo', () => {
    touch('beach.jpg')
    touch('beach.jpg.txt', '  Hawaii, 2025 \n')
    const [item] = listMediaInDir(dir, [])
    expect(item.caption).toBe('Hawaii, 2025')
  })

  it('has no caption when there is no sidecar, or it is empty', () => {
    touch('beach.jpg')
    touch('sunset.jpg')
    touch('sunset.jpg.txt', '   ')
    const items = listMediaInDir(dir, [])
    expect(items.map((i) => i.caption)).toEqual([null, null])
  })

  it('names the albums, sorted, hidden folders out', () => {
    touch('winter/snow.jpg')
    touch('summer/beach.jpg')
    touch('.thumbnails/x.jpg')
    expect(albumsIn(dir)).toEqual(['summer', 'winter'])
  })

  it('survives a folder that is not there', () => {
    expect(listMediaInDir(join(dir, 'nope'), [])).toEqual([])
    expect(albumsIn(join(dir, 'nope'))).toEqual([])
  })
})
