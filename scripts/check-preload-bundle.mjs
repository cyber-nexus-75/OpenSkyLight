#!/usr/bin/env node
// Fails the build if the preload bundle externally requires anything a
// sandboxed renderer cannot load. The kiosk window runs with sandbox: true
// (src/main/window.ts), where a preload's require is polyfilled for 'electron'
// and a small set of builtins only — an externalized node_module (e.g.
// require("zod")) throws at load, the preload dies before
// contextBridge.exposeInMainWorld, and every renderer invoke fails while the
// main process looks healthy (empty tiles, dead Settings — the v0.18.0
// regression this guard exists to prevent). Deps must be BUNDLED into
// out/preload/index.js (see electron.vite.config.ts), not externalized.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// 'electron' plus the modules Electron polyfills for sandboxed preloads.
const ALLOWED_EXTERNAL = new Set([
  'electron',
  'buffer',
  'crypto',
  'events',
  'path',
  'punycode',
  'querystring',
  'string_decoder',
  'timers',
  'tty',
  'url',
  'util',
  'vm'
])

const bundle = resolve('out/preload/index.js')
let src
try {
  src = readFileSync(bundle, 'utf8')
} catch {
  console.error(`check-preload-bundle: ${bundle} not found — run electron-vite build first`)
  process.exit(1)
}

const requires = [...src.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1])
const external = [...new Set(requires)].filter((spec) => {
  const bare = spec.replace(/^node:/, '')
  return !ALLOWED_EXTERNAL.has(bare)
})

if (external.length > 0) {
  console.error(
    'check-preload-bundle: preload bundle externally requires modules a sandboxed renderer cannot load:\n' +
      external.map((s) => `  require("${s}")`).join('\n') +
      '\nBundle these deps into the preload (remove externalizeDepsPlugin from the preload config).'
  )
  process.exit(1)
}

console.log(`check-preload-bundle: OK (${[...new Set(requires)].join(', ')})`)
