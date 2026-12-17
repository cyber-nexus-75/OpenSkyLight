import { readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import type { ScreensaverItemDto } from '@shared/types'
import { captionPathFor, isVideoName, MEDIA_EXTENSIONS, resolveMediaInDir } from './photoGuard'

/**
 * Reading a screensaver folder. No Electron in here: the interesting parts —
 * which files count, what an album is, where a caption comes from — are plain
 * filesystem work and are tested against a real temporary directory.
 */

/** The album names in a folder: its immediate subdirectories, hidden ones out. */
export function albumsIn(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}

function captionFor(fullPath: string): string | null {
  try {
    const text = readFileSync(captionPathFor(fullPath), 'utf8').trim()
    return text.length > 0 ? text.slice(0, 200) : null
  } catch {
    return null
  }
}

/**
 * Every photo and video in a folder, with its album and caption.
 *
 * `enabledAlbums` empty means every album; anything else is a filter, so
 * switching off "Christmas 2019" takes it out of the rotation without moving
 * files around.
 */
export function listMediaInDir(dir: string, enabledAlbums: string[]): ScreensaverItemDto[] {
  const item = (album: string | null, name: string): ScreensaverItemDto | null => {
    if (!MEDIA_EXTENSIONS.has(extname(name).toLowerCase())) return null
    const full = resolveMediaInDir(dir, album ? `${album}/${name}` : name)
    if (!full) return null
    const url = album
      ? `osl-photo://photos/${encodeURIComponent(album)}/${encodeURIComponent(name)}`
      : `osl-photo://photos/${encodeURIComponent(name)}`
    return {
      url,
      name,
      album,
      kind: isVideoName(name) ? 'video' : 'photo',
      caption: captionFor(full)
    }
  }

  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }

  const out: ScreensaverItemDto[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isDirectory()) {
      if (enabledAlbums.length > 0 && !enabledAlbums.includes(entry.name)) continue
      let inner
      try {
        inner = readdirSync(join(dir, entry.name), { withFileTypes: true })
      } catch {
        continue
      }
      for (const file of inner) {
        if (!file.isFile()) continue
        const listed = item(entry.name, file.name)
        if (listed) out.push(listed)
      }
      continue
    }
    if (!entry.isFile()) continue
    const listed = item(null, entry.name)
    if (listed) out.push(listed)
  }
  return out.sort(
    (a, b) => (a.album ?? '').localeCompare(b.album ?? '') || a.name.localeCompare(b.name)
  )
}
