import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALLOWED_CHANNEL_PREFIXES } from '../../src/shared/ipc/contract'
import { companionChannelAllowed } from '../../src/shared/ipc/companionChannels'

/**
 * The phone is a thin client over the same channels the kiosk renderer uses, so
 * the only way its settings UI can be wrong in a way a typecheck misses is to
 * call a channel the companion refuses, or one outside the prefix list both
 * transports enforce. Both of those are 404s at runtime, on a phone, in a room
 * nobody is looking at.
 */
function phoneSources(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) out.push(...phoneSources(path))
    else if (/\.tsx?$/.test(entry)) out.push(path)
  }
  return out
}

function channelsUsed(files: string[]): Map<string, string> {
  const used = new Map<string, string>()
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/rpc(?:<[^>]+>)?\('([^']+)'/g)) used.set(match[1], file)
  }
  return used
}

const files = phoneSources(join(process.cwd(), 'src/companion/src'))

describe('what the phone calls', () => {
  it('stays inside the prefixes both transports allow', () => {
    const strays = [...channelsUsed(files)]
      .filter(([channel]) => !ALLOWED_CHANNEL_PREFIXES.some((prefix) => channel.startsWith(prefix)))
      .map(([channel, file]) => `${channel} (${file})`)
    expect(strays).toEqual([])
  })

  it('never calls a channel the companion refuses', () => {
    // these need a hand at the wall: a native dialog, a file, the AppImage itself
    const refused = [...channelsUsed(files)]
      .filter(([channel]) => !companionChannelAllowed(channel as never))
      .map(([channel, file]) => `${channel} (${file})`)
    expect(refused).toEqual([])
  })

  it('finds the calls at all, so the two checks above mean something', () => {
    expect(channelsUsed(files).size).toBeGreaterThan(10)
  })
})
