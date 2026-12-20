import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { SettingsService } from './settingsService'
import { WALL_INTEGRATIONS_FILE } from '@shared/wall.generated'

/**
 * Boot-time import of integration credentials from a root-installed env file
 * (the integrations file wall.json declares, installed by `openskylight-admin
 * configure`). The wall's kiosk user cannot write its own settings DB from
 * outside, and the secrets in that DB are safeStorage-encrypted inside the
 * kiosk session — so instead of writing the DB, the admin helper drops a
 * root-owned file and the app imports it through the same connect() paths the
 * settings UI uses, which probe the server and encrypt the secret themselves.
 *
 * The import runs once per file content: a sha256 watermark in raw settings
 * skips re-probing every boot, and editing the file changes the hash and
 * re-runs it. Groups are independent — one bad server never blocks the others
 * — and nothing is ever disconnected here; the file only ever adds.
 */

export const INTEGRATIONS_FILE = WALL_INTEGRATIONS_FILE
const KEY_WATERMARK = 'integrationImport.sha256'
const KEY_ERRORS = 'integrationImport.lastErrors'

/** KEY=VALUE lines; blank lines, # comments and an optional `export ` are ignored. */
export function parseIntegrationEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const stripped = line.replace(/^export\s+/, '')
    const eq = stripped.indexOf('=')
    if (eq <= 0) continue
    const key = stripped.slice(0, eq).trim()
    let value = stripped.slice(eq + 1).trim()
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    else if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1)
    if (!/^[A-Z_][A-Z0-9_]*$/.test(key)) continue
    out[key] = value
  }
  return out
}

/**
 * The AI service posts to the configured URL as-is, so a Hermes base URL must
 * become the full chat-completions URL. Accepts the base, the /v1 prefix, or
 * the full path already.
 */
export function hermesCompletionsUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '')
  if (trimmed.endsWith('/chat/completions')) return trimmed
  if (trimmed.endsWith('/v1')) return `${trimmed}/chat/completions`
  return `${trimmed}/v1/chat/completions`
}

export interface IntegrationConnectors {
  caldav: (input: { baseUrl: string; username: string; password: string }) => Promise<unknown>
  webdav: (input: { url: string; username: string; password: string }) => Promise<unknown>
  immich: (input: { url: string; apiKey: string }) => Promise<unknown>
  ai: (input: { endpointUrl: string; model: string; apiKey: string }) => unknown
}

export interface ImportResult {
  imported: string[]
  errors: string[]
}

export async function importIntegrations(deps: {
  settings: SettingsService
  connectors: IntegrationConnectors
  /** defaults to INTEGRATIONS_FILE; injectable for tests */
  path?: string
  readFile?: (path: string) => string
}): Promise<ImportResult> {
  const { settings, connectors } = deps
  const path = deps.path ?? process.env.OPENSKYLIGHT_INTEGRATIONS_FILE ?? INTEGRATIONS_FILE
  const read = deps.readFile ?? ((p: string) => readFileSync(p, 'utf8'))
  const result: ImportResult = { imported: [], errors: [] }

  let text: string
  try {
    text = read(path)
  } catch {
    return result // no file — nothing to import, not an error
  }
  const hash = createHash('sha256').update(text).digest('hex')
  if (settings.getRaw(KEY_WATERMARK) === hash) return result

  const env = parseIntegrationEnv(text)
  const groups: { name: string; keys: string[]; run: () => Promise<unknown> | unknown }[] = []

  if (env.CALDAV_URL || env.CALDAV_USERNAME || env.CALDAV_PASSWORD) {
    groups.push({
      name: 'caldav',
      keys: ['CALDAV_URL', 'CALDAV_USERNAME', 'CALDAV_PASSWORD'],
      run: () =>
        connectors.caldav({
          baseUrl: env.CALDAV_URL ?? '',
          username: env.CALDAV_USERNAME ?? '',
          password: env.CALDAV_PASSWORD ?? ''
        })
    })
  }
  if (env.NEXTCLOUD_WEBDAV_URL || env.NEXTCLOUD_USERNAME || env.NEXTCLOUD_PASSWORD) {
    groups.push({
      name: 'nextcloud-webdav',
      keys: ['NEXTCLOUD_WEBDAV_URL', 'NEXTCLOUD_USERNAME', 'NEXTCLOUD_PASSWORD'],
      run: () =>
        connectors.webdav({
          url: env.NEXTCLOUD_WEBDAV_URL ?? '',
          username: env.NEXTCLOUD_USERNAME ?? '',
          password: env.NEXTCLOUD_PASSWORD ?? ''
        })
    })
  }
  if (env.IMMICH_URL || env.IMMICH_API_KEY) {
    groups.push({
      name: 'immich',
      keys: ['IMMICH_URL', 'IMMICH_API_KEY'],
      run: () => connectors.immich({ url: env.IMMICH_URL ?? '', apiKey: env.IMMICH_API_KEY ?? '' })
    })
  }
  if (env.HERMES_URL || env.HERMES_API_KEY) {
    groups.push({
      name: 'hermes',
      keys: ['HERMES_URL', 'HERMES_API_KEY'],
      run: () =>
        connectors.ai({
          endpointUrl: hermesCompletionsUrl(env.HERMES_URL ?? ''),
          model: env.HERMES_MODEL ?? 'hermes-agent',
          apiKey: env.HERMES_API_KEY ?? ''
        })
    })
  }

  for (const group of groups) {
    const missing = group.keys.filter((k) => !env[k])
    if (missing.length > 0) {
      result.errors.push(`${group.name}: missing ${missing.join(', ')}`)
      continue
    }
    try {
      await group.run()
      result.imported.push(group.name)
    } catch (err) {
      result.errors.push(`${group.name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // the watermark advances even on partial failure: a broken group must not
  // re-probe the network on every boot — fixing the file changes the hash
  settings.setRaw(KEY_WATERMARK, hash)
  if (result.errors.length > 0) settings.setRaw(KEY_ERRORS, JSON.stringify(result.errors))
  else settings.deleteRaw(KEY_ERRORS)
  return result
}
