import { join, resolve, extname, sep } from 'node:path'

/** Stills that a screensaver can show. */
export const PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'])

/** Container formats Chromium plays without a transcode. */
export const VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.webm', '.mov'])

export const MEDIA_EXTENSIONS = new Set([...PHOTO_EXTENSIONS, ...VIDEO_EXTENSIONS])

export function isVideoName(name: string): boolean {
  return VIDEO_EXTENSIONS.has(extname(name).toLowerCase())
}

/**
 * Resolves a renderer-supplied media name to a full path strictly inside `dir`,
 * or null when the name tries to escape, hide, or smuggle a non-media file.
 *
 * One optional album segment is allowed (`summer/beach.jpg`), which is how a
 * subfolder becomes an album without inventing a second lookup. Every segment is
 * checked on its own, so a name cannot climb out with `..` even inside an album.
 *
 * Pure path logic — no Electron imports — so it is unit-testable.
 */
export function resolveMediaInDir(dir: string, name: string): string | null {
  const segments = name.split('/')
  if (segments.length === 0 || segments.length > 2) return null
  for (const segment of segments) {
    if (segment === '' || segment.startsWith('.') || segment.includes('\\')) return null
  }
  const file = segments[segments.length - 1]
  if (!MEDIA_EXTENSIONS.has(extname(file).toLowerCase())) return null

  const root = resolve(dir)
  const full = resolve(join(root, ...segments))
  // the resolved file must stay strictly inside the dir (trailing-separator
  // check blocks sibling directories whose name merely prefixes the dir name)
  if (!full.startsWith(root + sep)) return null
  return full
}

/** Resolves a caption sidecar (`beach.jpg.txt`) next to a media file. */
export function captionPathFor(filePath: string): string {
  return `${filePath}.txt`
}
