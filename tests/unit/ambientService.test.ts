import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAmbientService } from '../../src/main/services/ambientService'
import type { CalendarDto, CountdownDto, DayChoreDto, OccurrenceDto, PersonDto, StarBalanceDto } from '@shared/types'
import type { WeatherDto } from '../../src/main/services/weatherService'

/** Pins "now" so today/tomorrow are deterministic; the service reads DateTime.now(). */
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-06-10T15:00:00Z') })
})
afterEach(() => {
  vi.useRealTimers()
})

const people: PersonDto[] = [
  { id: 'p1', name: 'Ada', color: '#0091FF', role: 'child', sortOrder: 0, avatarUrl: null, birthday: null, birthYear: null },
  { id: 'p2', name: 'Sam', color: '#46A758', role: 'parent', sortOrder: 1, avatarUrl: null, birthday: null, birthYear: null }
]

const calendars: CalendarDto[] = [
  { id: 'c1', provider: 'local', name: 'Family', color: '#E5484D', readOnly: false, visible: true, personId: null }
]

function occurrence(partial: Partial<OccurrenceDto> & { key: string; start: string }): OccurrenceDto {
  return {
    eventId: 'e1',
    masterId: 'e1',
    calendarId: 'c1',
    title: 'Event',
    location: null,
    end: partial.start,
    allDay: false,
    isRecurring: false,
    readOnly: false,
    reminderMinutes: null,
    countdown: false,
    countdownEmoji: null,
    occurrenceStart: partial.start,
    personIds: [],
    ...partial
  }
}

function makeService(overrides: { photoFiles?: { webdav?: string[]; immich?: string[] } } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'osl-ambient-'))
  const webdavDir = join(root, 'screensaver-cache')
  const immichDir = join(root, 'screensaver-cache-immich')
  mkdirSync(webdavDir, { recursive: true })
  mkdirSync(immichDir, { recursive: true })
  for (const name of overrides.photoFiles?.webdav ?? []) writeFileSync(join(webdavDir, name), `webdav:${name}`)
  for (const name of overrides.photoFiles?.immich ?? []) writeFileSync(join(immichDir, name), `immich:${name}`)

  const occurrences: OccurrenceDto[] = [
    occurrence({ key: 'a', title: 'Soccer', start: '2026-06-10T17:00:00.000Z', end: '2026-06-10T18:00:00.000Z', personIds: ['p1'] }),
    occurrence({ key: 'b', title: 'Breakfast', start: '2026-06-10T08:00:00.000Z', end: '2026-06-10T09:00:00.000Z', allDay: true }),
    occurrence({ key: 'c', title: 'Tomorrow thing', start: '2026-06-11T12:00:00.000Z', end: '2026-06-11T13:00:00.000Z', personIds: ['p2'] }),
    // day after tomorrow: outside the feed's window
    occurrence({ key: 'd', title: 'Too late', start: '2026-06-12T12:00:00.000Z', end: '2026-06-12T13:00:00.000Z' })
  ]

  const dayChores: DayChoreDto[] = [
    { choreId: 'ch1', title: 'Feed the dog', icon: '🐕', personId: 'p1', upForGrabs: false, claimerId: null, starsValue: 2, routine: 'morning', completed: true },
    { choreId: 'ch2', title: 'Dishes', icon: null, personId: 'p2', upForGrabs: false, claimerId: null, starsValue: 1, routine: 'evening', completed: false },
    { choreId: 'ch3', title: 'Sweep', icon: '🧹', personId: null, upForGrabs: true, claimerId: 'p2', starsValue: 3, routine: null, completed: true }
  ]

  const balances: StarBalanceDto[] = [
    { personId: 'p1', balance: 7 },
    { personId: 'p2', balance: 3 }
  ]

  const countdowns: CountdownDto[] = [
    { eventId: 'e9', masterId: 'e9', title: 'Vacation', start: '2026-06-20T00:00:00.000Z', days: 10, label: 'in 10 days', emoji: '🏖️' }
  ]

  const weather: WeatherDto = {
    temperature: 72,
    code: 0,
    isDay: true,
    unit: 'f',
    label: 'Clear sky',
    daily: [{ date: '2026-06-10', code: 0, high: 80, low: 60, precipProb: 0 }],
    fetchedAt: '2026-06-10T14:00:00.000Z'
  }

  const service = createAmbientService({
    deviceTz: () => 'UTC',
    weather: { get: async () => weather },
    events: { getOccurrences: () => occurrences },
    calendars: { list: () => calendars },
    people: { list: () => people },
    chores: { getDay: () => dayChores, balances: () => balances },
    countdowns: { list: () => countdowns },
    photoDirs: { webdav: webdavDir, immich: immichDir }
  })
  return { service, root, webdavDir, immichDir }
}

describe('the ambient feed', () => {
  it('composes today and tomorrow, pre-joined with names and colors', async () => {
    const { service, root } = makeService()
    const dto = await service.get()
    try {
      expect(dto.today).toBe('2026-06-10')
      expect(dto.zone).toBe('UTC')
      expect(dto.agenda.map((d) => d.date)).toEqual(['2026-06-10', '2026-06-11'])

      const today = dto.agenda[0]
      // sorted by start, day-after-tomorrow excluded
      expect(today.items.map((i) => i.key)).toEqual(['b', 'a'])
      const soccer = today.items.find((i) => i.key === 'a')!
      expect(soccer.title).toBe('Soccer')
      expect(soccer.color).toBe('#E5484D') // joined from the calendar
      expect(soccer.people).toEqual(['Ada']) // joined from people
      expect(dto.agenda[1].items.map((i) => i.key)).toEqual(['c'])
      expect(dto.agenda[1].items[0].people).toEqual(['Sam'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('reports chore progress with names, and star balances joined to people', async () => {
    const { service, root } = makeService()
    const dto = await service.get()
    try {
      expect(dto.chores).not.toBeNull()
      expect(dto.chores!.total).toBe(3)
      expect(dto.chores!.done).toBe(2)
      const dog = dto.chores!.items.find((c) => c.choreId === 'ch1')!
      expect(dog.personName).toBe('Ada')
      expect(dog.completed).toBe(true)
      // an up-for-grabs chore shows its claimer, not an assignee
      const sweep = dto.chores!.items.find((c) => c.choreId === 'ch3')!
      expect(sweep.upForGrabs).toBe(true)
      expect(sweep.personName).toBe('Sam')

      expect(dto.balances).toEqual([
        { name: 'Ada', color: '#0091FF', balance: 7 },
        { name: 'Sam', color: '#46A758', balance: 3 }
      ])
      expect(dto.countdowns).toHaveLength(1)
      expect(dto.weather?.label).toBe('Clear sky')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('lists cached screensaver photos from both sources, images only', async () => {
    const { service, root } = makeService({
      photoFiles: { webdav: ['b.jpg', 'a.png', 'notes.txt', '.etag'], immich: ['c.webp'] }
    })
    const dto = await service.get()
    try {
      expect(dto.photos).toEqual([
        { source: 'webdav', name: 'a.png' },
        { source: 'webdav', name: 'b.jpg' },
        { source: 'immich', name: 'c.webp' }
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('serves photo bytes but refuses traversal, dotfiles and missing files', async () => {
    const { service, root, webdavDir } = makeService({ photoFiles: { webdav: ['a.jpg'] } })
    try {
      expect(service.photoBytes('webdav', 'a.jpg')?.toString()).toBe('webdav:a.jpg')
      expect(service.photoBytes('webdav', '../a.jpg')).toBeNull()
      expect(service.photoBytes('webdav', '..%2Fetc')).toBeNull()
      expect(service.photoBytes('webdav', '.etag')).toBeNull()
      expect(service.photoBytes('webdav', 'missing.jpg')).toBeNull()
      expect(service.photoBytes('immich', 'a.jpg')).toBeNull()
      expect(webdavDir).toBeTruthy()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('degrades to null weather and null chores instead of failing the feed', async () => {
    const { service, root } = makeService()
    const failing = createAmbientService({
      deviceTz: () => 'UTC',
      weather: { get: async () => Promise.reject(new Error('open-meteo down')) },
      events: { getOccurrences: () => [] },
      calendars: { list: () => [] },
      people: { list: () => [] },
      chores: { getDay: () => [], balances: () => [] },
      countdowns: { list: () => [] },
      photoDirs: { webdav: join(root, 'nope'), immich: join(root, 'nope2') }
    })
    try {
      const dto = await failing.get()
      expect(dto.weather).toBeNull()
      expect(dto.chores).toBeNull()
      expect(dto.photos).toEqual([])
      expect(dto.agenda.every((d) => d.items.length === 0)).toBe(true)
      void service
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
