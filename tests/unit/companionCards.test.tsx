import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { CalendarDto, PersonDto, RedemptionDto, RewardDto } from '@shared/types'

/**
 * The phone's new settings cards, rendered against data instead of a socket.
 *
 * A phone is where these are used, and this host has no browser to click in, so
 * the loaded state is rendered on the server: what the cards do with real rows
 * (rather than the loading branch) is the part that can crash.
 */
const data = vi.hoisted(() => ({
  people: [
    { id: 'p1', name: 'Ada', color: '#0091FF', role: 'child', sortOrder: 0, avatarUrl: null, birthday: '03-14', birthYear: 2015 },
    { id: 'p2', name: 'Sam', color: '#46A758', role: 'parent', sortOrder: 1, avatarUrl: null, birthday: null, birthYear: null }
  ] as PersonDto[],
  rewards: [{ id: 'r1', title: 'Movie night', icon: '🍿', costStars: 20, active: true }] as RewardDto[],
  redemptions: [
    {
      id: 'x1',
      rewardId: 'r1',
      rewardTitle: 'Movie night',
      personId: 'p1',
      starsSpent: 20,
      redeemedAt: '2026-12-18T20:00:00.000Z',
      status: 'pending'
    }
  ] as RedemptionDto[],
  calendars: [
    { id: 'c1', provider: 'local', name: 'Family', color: '#E5484D', readOnly: false, visible: true, personId: null },
    { id: 'c2', provider: 'caldav', name: 'School', color: '#6E56CF', readOnly: false, visible: true, personId: 'p1' }
  ] as CalendarDto[],
  status: {
    state: 'idle' as const,
    lastError: null,
    calendars: [
      {
        id: 'c2',
        name: 'School',
        provider: 'caldav',
        lastSyncedAt: '2026-12-18T20:00:00.000Z',
        syncError: null
      }
    ]
  }
}))

const noop = { mutate: () => {}, isPending: false }

vi.mock('../../src/companion/src/api/hooks', () => ({
  usePeople: () => ({ data: data.people }),
  usePeopleMutations: () => ({
    create: noop,
    update: noop,
    remove: noop,
    removeAvatar: noop,
    setAvatar: noop
  }),
  useRewards: () => ({ data: data.rewards }),
  useRedemptions: () => ({ data: data.redemptions }),
  useRewardMutations: () => ({ create: noop, update: noop, remove: noop, grant: noop }),
  useCalendars: () => ({ data: data.calendars }),
  useSyncStatus: () => ({ data: data.status }),
  useSyncNow: () => noop,
  useCalendarMutations: () => ({
    create: noop,
    update: noop,
    remove: noop,
    addUsHolidays: noop,
    setPerson: noop
  })
}))

const { FamilyCard } = await import('../../src/companion/src/pages/settings/Family')
const { RewardsCard } = await import('../../src/companion/src/pages/settings/Rewards')
const { CalendarsCard } = await import('../../src/companion/src/pages/settings/Calendars')

describe('the family card', () => {
  it('lists everyone the wall has, with what makes them editable', () => {
    const html = renderToStaticMarkup(React.createElement(FamilyCard))
    expect(html).toContain('Ada')
    expect(html).toContain('03-14')
    expect(html).toContain('Grown-up')
    expect(html).toContain('Add someone')
  })
})

describe('the rewards card', () => {
  it('shows the reward, what it costs, and what is waiting to be handed over', () => {
    const html = renderToStaticMarkup(React.createElement(RewardsCard))
    expect(html).toContain('Movie night')
    expect(html).toContain('20')
    expect(html).toContain('Waiting to be handed over')
    expect(html).toContain('Ada')
    expect(html).toContain('Given')
  })

  it('leaves the approval queue out when nothing is waiting', () => {
    const pending = data.redemptions
    data.redemptions = []
    try {
      expect(renderToStaticMarkup(React.createElement(RewardsCard))).not.toContain('Waiting to be handed over')
    } finally {
      data.redemptions = pending
    }
  })
})

describe('the calendars card', () => {
  it('shows the sync state and each calendar', () => {
    const html = renderToStaticMarkup(React.createElement(CalendarsCard))
    expect(html).toContain('Sync now')
    expect(html).toContain('Up to date')
    expect(html).toContain('Family')
    expect(html).toContain('School')
    expect(html).toContain('CalDAV')
    expect(html).toContain('US holidays')
  })
})
