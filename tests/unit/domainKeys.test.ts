import { describe, expect, it } from 'vitest'
import { CHANNELS, MUTATION_DOMAINS, type MutationDomain } from '../../src/shared/ipc/channels'
import { DOMAIN_KEYS, allDomainKeys } from '../../src/shared/ipc/domainKeys'

/**
 * The declare-once guard for what a Domain refetches. The compile-time half is
 * `Record<MutationDomain, string[][]>` in domainKeys.ts (a domain without an
 * entry — or an entry without a domain — is a type error); this test is the
 * runtime half, and pins the drift this module exists to kill:
 *
 * - every domain main can broadcast has a non-empty refetch list;
 * - every domain a channel declares is one the map knows;
 * - the lists a surface used to hand-copy are now the map's, including the
 *   keys the old push if-chain and mutation hooks each missed (settings →
 *   weather, chores → rewards, events → eventReminderDue, people → occurrences).
 */
describe('domain keys', () => {
  it('covers every mutation domain with a non-empty list', () => {
    for (const domain of MUTATION_DOMAINS) {
      expect(DOMAIN_KEYS[domain].length, `domain ${domain} has no refetch keys`).toBeGreaterThan(0)
    }
    expect(Object.keys(DOMAIN_KEYS).sort()).toEqual([...MUTATION_DOMAINS].sort())
  })

  it('knows every domain a channel declares', () => {
    for (const [channel, meta] of Object.entries(CHANNELS)) {
      if (meta.domain) {
        expect(MUTATION_DOMAINS, `${channel} declares unknown domain ${meta.domain}`).toContain(meta.domain)
        expect(DOMAIN_KEYS[meta.domain as MutationDomain], `${channel}'s domain has no keys`).toBeDefined()
      }
    }
  })

  it('pins the drift fixes: what each surface used to miss', () => {
    // a phone settings change left the Wall's weather and occurrences stale
    expect(DOMAIN_KEYS['settings']).toContainEqual(['weather'])
    expect(DOMAIN_KEYS['settings']).toContainEqual(['occurrences'])
    // rewards:* declare the 'chores' domain — a phone redemption left the
    // Wall's rewards list stale
    expect(DOMAIN_KEYS['chores']).toContainEqual(['rewards'])
    expect(DOMAIN_KEYS['chores']).toContainEqual(['redemptionHistory'])
    // events:ackReminder declares 'events' — the due list must refetch
    expect(DOMAIN_KEYS['events']).toContainEqual(['eventReminderDue'])
    // a phone people edit left the Wall's occurrences stale
    expect(DOMAIN_KEYS['people']).toContainEqual(['occurrences'])
    // meals:addIngredients declares 'meals' — the shopping list must refetch
    expect(DOMAIN_KEYS['meals']).toContainEqual(['lists'])
    // camera:add/remove/import declare 'cameras' — the Wall's camera list and
    // doorbell status must refetch
    expect(DOMAIN_KEYS['cameras']).toContainEqual(['cameras'])
    expect(DOMAIN_KEYS['cameras']).toContainEqual(['doorbellStatus'])
  })

  it('allDomainKeys flattens every domain exactly once per root', () => {
    const all = allDomainKeys()
    expect(all.length).toBe(Object.values(DOMAIN_KEYS).flat().length)
    for (const domain of MUTATION_DOMAINS) {
      for (const key of DOMAIN_KEYS[domain]) expect(all).toContainEqual(key)
    }
  })

  it(' declares no domain the restore broadcast cannot enumerate', () => {
    // restore announces MUTATION_DOMAINS; the map must not know a domain the
    // broadcast list lacks, or a restored domain would stay stale
    expect(Object.keys(DOMAIN_KEYS).sort()).toEqual([...MUTATION_DOMAINS].sort())
  })
})
