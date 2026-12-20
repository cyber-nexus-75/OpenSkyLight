#!/usr/bin/env node
// Generates src/shared/wall.generated.ts from wall.json.
//
// wall.json is vendored from the openerskylight repo, which owns the wall's
// layout: every fact about it (paths, names, ports, the payload's own tests) is
// declared there once. This script turns the vendored file into typed constants
// so no TypeScript module re-declares a fact. CI checks both directions — the
// vendored wall.json against openerskylight's main, and this generated file
// against the vendored wall.json — so the two repos cannot silently disagree
// about the wall. npm's pre-hooks (prebuild, predev, pretypecheck, pretest) run
// this before every build, so local edits to wall.json never go stale.
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const decls = JSON.parse(readFileSync(new URL('wall.json', root), 'utf8'))

const lines = [
  '// Generated from wall.json by scripts/gen-wall-declarations.mjs.',
  '// Edit wall.json, not this file; CI fails if the two drift apart.',
  '',
]

for (const [key, value] of Object.entries(decls)) {
  const name = 'WALL_' + key.toUpperCase()
  if (key === 'elf_magic') {
    // The hex string is the declaration; the bytes are what the code compares.
    lines.push(`export const ${name}_HEX = ${JSON.stringify(value)}`)
    const bytes = value.match(/../g).map((pair) => `0x${pair}`)
    lines.push(`export const ${name} = [${bytes.join(', ')}] as const`)
  } else if (typeof value === 'string') {
    lines.push(`export const ${name} = ${JSON.stringify(value)}`)
  } else {
    lines.push(`export const ${name} = ${value}`)
  }
}

writeFileSync(new URL('src/shared/wall.generated.ts', root), lines.join('\n') + '\n')
console.log('generated src/shared/wall.generated.ts from wall.json')
