import { describe, expect, it } from 'vitest'
import {
  hermesCompletionsUrl,
  importIntegrations,
  parseIntegrationEnv,
  type IntegrationConnectors
} from '../../src/main/services/integrationImport'
import type { SettingsService } from '../../src/main/services/settingsService'

function settingsStub(): SettingsService & { store: Map<string, string> } {
  const store = new Map<string, string>()
  return {
    store,
    getRaw: (key: string) => store.get(key) ?? null,
    setRaw: (key: string, value: string) => void store.set(key, value),
    deleteRaw: (key: string) => void store.delete(key),
    getAll: () => ({}) as never,
    set: () => ({}) as never,
    apply: () => {},
    onApply: () => {},
  } as SettingsService & { store: Map<string, string> }
}

function connectorsStub(overrides: Partial<IntegrationConnectors> = {}) {
  const calls: { group: string; input: unknown }[] = []
  const connectors: IntegrationConnectors = {
    caldav: async (input) => void calls.push({ group: 'caldav', input }),
    webdav: async (input) => void calls.push({ group: 'webdav', input }),
    immich: async (input) => void calls.push({ group: 'immich', input }),
    ai: (input) => void calls.push({ group: 'ai', input }),
    ...overrides
  }
  return { calls, connectors }
}

const FULL_ENV = `
# wall integrations
CALDAV_URL=https://radicale.example.com
CALDAV_USERNAME=family
CALDAV_PASSWORD="caldav secret"
NEXTCLOUD_WEBDAV_URL=https://cloud.example.com/remote.php/dav/files/family/Photos
NEXTCLOUD_USERNAME=family
NEXTCLOUD_PASSWORD=cloud-secret
IMMICH_URL=http://10.0.1.60:2283
IMMICH_API_KEY=immich-key
HERMES_URL=http://10.0.1.20:8642
HERMES_API_KEY=hermes-key
`

describe('parseIntegrationEnv', () => {
  it('reads KEY=VALUE lines, skipping comments, blanks and export prefixes', () => {
    const env = parseIntegrationEnv('# comment\n\nexport FOO=bar\nBAZ="quoted"\nQUX=\'single\'\nBAD LINE\n1BAD=x\n')
    expect(env).toEqual({ FOO: 'bar', BAZ: 'quoted', QUX: 'single' })
  })
})

describe('hermesCompletionsUrl', () => {
  it('expands a bare base, a /v1 prefix, and keeps a full path', () => {
    expect(hermesCompletionsUrl('http://10.0.1.20:8642')).toBe('http://10.0.1.20:8642/v1/chat/completions')
    expect(hermesCompletionsUrl('http://10.0.1.20:8642/v1/')).toBe('http://10.0.1.20:8642/v1/chat/completions')
    expect(hermesCompletionsUrl('http://10.0.1.20:8642/v1/chat/completions')).toBe(
      'http://10.0.1.20:8642/v1/chat/completions'
    )
  })
})

describe('importIntegrations', () => {
  it('does nothing when the file is absent', async () => {
    const settings = settingsStub()
    const { calls, connectors } = connectorsStub()
    const result = await importIntegrations({
      settings,
      connectors,
      readFile: () => {
        throw new Error('ENOENT')
      }
    })
    expect(result).toEqual({ imported: [], errors: [] })
    expect(calls).toEqual([])
  })

  it('imports every group present in the file through its connector', async () => {
    const settings = settingsStub()
    const { calls, connectors } = connectorsStub()
    const result = await importIntegrations({ settings, connectors, readFile: () => FULL_ENV })
    expect(result.errors).toEqual([])
    expect(result.imported.sort()).toEqual(['caldav', 'hermes', 'immich', 'nextcloud-webdav'])
    expect(calls.find((c) => c.group === 'ai')?.input).toEqual({
      endpointUrl: 'http://10.0.1.20:8642/v1/chat/completions',
      model: 'hermes-agent',
      apiKey: 'hermes-key'
    })
    expect(calls.find((c) => c.group === 'caldav')?.input).toEqual({
      baseUrl: 'https://radicale.example.com',
      username: 'family',
      password: 'caldav secret'
    })
  })

  it('skips a re-import when the file content is unchanged', async () => {
    const settings = settingsStub()
    const { calls, connectors } = connectorsStub()
    const deps = { settings, connectors, readFile: () => FULL_ENV }
    await importIntegrations(deps)
    const again = await importIntegrations(deps)
    expect(again).toEqual({ imported: [], errors: [] })
    expect(calls).toHaveLength(4)
  })

  it('re-imports when the file changes', async () => {
    const settings = settingsStub()
    const { calls, connectors } = connectorsStub()
    let text = FULL_ENV
    const deps = { settings, connectors, readFile: () => text }
    await importIntegrations(deps)
    text = FULL_ENV.replace('hermes-key', 'rotated-key')
    const result = await importIntegrations(deps)
    expect(result.imported).toContain('hermes')
    expect(calls).toHaveLength(8)
  })

  it('records a group error without blocking the other groups', async () => {
    const settings = settingsStub()
    const { calls, connectors } = connectorsStub({
      immich: async () => {
        throw new Error('Immich rejected the API key')
      }
    })
    const result = await importIntegrations({ settings, connectors, readFile: () => FULL_ENV })
    expect(result.imported.sort()).toEqual(['caldav', 'hermes', 'nextcloud-webdav'])
    expect(result.errors).toEqual(['immich: Immich rejected the API key'])
    // the throwing connector never records a call: caldav, webdav, ai only
    expect(calls).toHaveLength(3)
    expect(settings.getRaw('integrationImport.lastErrors')).toContain('Immich rejected the API key')
  })

  it('reports a partially-specified group instead of calling its connector', async () => {
    const settings = settingsStub()
    const { calls, connectors } = connectorsStub()
    const result = await importIntegrations({
      settings,
      connectors,
      readFile: () => 'HERMES_URL=http://10.0.1.20:8642\n'
    })
    expect(result.imported).toEqual([])
    expect(result.errors).toEqual(['hermes: missing HERMES_API_KEY'])
    expect(calls).toEqual([])
  })

  it('clears recorded errors after a clean re-import', async () => {
    const settings = settingsStub()
    let fail = true
    const { connectors } = connectorsStub({
      immich: async () => {
        if (fail) throw new Error('down')
      }
    })
    let text = FULL_ENV
    const deps = { settings, connectors, readFile: () => text }
    await importIntegrations(deps)
    expect(settings.getRaw('integrationImport.lastErrors')).not.toBeNull()
    fail = false
    text = FULL_ENV.replace('immich-key', 'immich-key-2')
    await importIntegrations(deps)
    expect(settings.getRaw('integrationImport.lastErrors')).toBeNull()
  })
})
