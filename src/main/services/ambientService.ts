import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import type {
  AmbientAgendaItem,
  AmbientDay,
  AmbientChoreItem,
  AmbientDto,
  AmbientPhoto,
  CalendarDto,
  CountdownDto,
  DayChoreDto,
  OccurrenceDto,
  PersonDto,
  StarBalanceDto,
  WeatherDto
} from '@shared/types'

/**
 * The ambient feed: one read-only summary of the family day, composed for
 * non-interactive screens (TV screensavers) that cannot click through the app.
 * Everything a screen needs is pre-joined here — names, colors, times — so a
 * native client (Roku BrightScript, an Android dream) renders without a second
 * round trip per panel. The DTOs live in @shared/types: the feed is the
 * contract between this service and every screen that renders it.
 */

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif)$/i
/** A screensaver rotates, it does not need the whole library in one feed. */
const MAX_PHOTOS = 200

export interface AmbientServiceDeps {
  deviceTz: () => string
  weather: { get(): Promise<WeatherDto | null> }
  events: { getOccurrences(query: { start: string; end: string }): OccurrenceDto[] }
  calendars: { list(): CalendarDto[] }
  people: { list(): PersonDto[] }
  chores: { getDay(date: string): DayChoreDto[]; balances(): StarBalanceDto[] }
  countdowns: { list(): CountdownDto[] }
  /** the screensaver photo pull caches (plain files, already downloaded) */
  photoDirs: { webdav: string; immich: string }
}

export function createAmbientService(deps: AmbientServiceDeps) {
  function listPhotos(dir: string, source: 'webdav' | 'immich'): AmbientPhoto[] {
    let names: string[] = []
    try {
      names = readdirSync(dir).filter((f) => !f.startsWith('.') && IMAGE_EXT.test(f))
    } catch {
      return []
    }
    return names.sort().slice(0, MAX_PHOTOS).map((name) => ({ source, name }))
  }

  function photoBytes(source: 'webdav' | 'immich', name: string): Buffer | null {
    // the HTTP layer validates the name; defense in depth here too
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.startsWith('.')) return null
    const dir = source === 'webdav' ? deps.photoDirs.webdav : deps.photoDirs.immich
    try {
      return readFileSync(join(dir, name))
    } catch {
      return null
    }
  }

  function agendaItem(o: OccurrenceDto, colorOf: (id: string) => string, nameOf: (id: string) => string): AmbientAgendaItem {
    return {
      key: o.key,
      title: o.title,
      start: o.start,
      end: o.end,
      allDay: o.allDay,
      color: colorOf(o.calendarId),
      people: o.personIds.map(nameOf).filter((n) => n.length > 0)
    }
  }

  async function get(): Promise<AmbientDto> {
    const zone = deps.deviceTz()
    const now = DateTime.now().setZone(zone)
    const today = now.toISODate()!
    const tomorrow = now.plus({ days: 1 }).toISODate()!

    const people = deps.people.list()
    const nameOf = (id: string): string => people.find((p) => p.id === id)?.name ?? ''
    const calendars = deps.calendars.list()
    const colorOf = (id: string): string => calendars.find((c) => c.id === id)?.color ?? '#8A8F98'

    // today + tomorrow, as UTC instants the occurrence query expects
    const rangeStart = now.startOf('day').toUTC().toISO()!
    const rangeEnd = now.plus({ days: 2 }).startOf('day').toUTC().toISO()!
    const occurrences = deps.events.getOccurrences({ start: rangeStart, end: rangeEnd })
    const agenda: AmbientDay[] = [today, tomorrow].map((date) => ({
      date,
      items: occurrences
        .filter((o) => DateTime.fromISO(o.start, { zone: 'utc' }).setZone(zone).toISODate() === date)
        .map((o) => agendaItem(o, colorOf, nameOf))
        .sort((a, b) => a.start.localeCompare(b.start))
    }))

    const day = deps.chores.getDay(today)
    const choreItems: AmbientChoreItem[] = day.map((c) => ({
      choreId: c.choreId,
      title: c.title,
      icon: c.icon,
      personName: c.upForGrabs ? (c.claimerId ? nameOf(c.claimerId) : null) : nameOf(c.personId ?? ''),
      upForGrabs: c.upForGrabs,
      completed: c.completed,
      starsValue: c.starsValue
    }))

    const balances = deps.chores.balances().map((b) => {
      const person = people.find((p) => p.id === b.personId)
      return { name: person?.name ?? '?', color: person?.color ?? '#8A8F98', balance: b.balance }
    })

    const weather = await deps.weather.get().catch(() => null)

    return {
      generatedAt: new Date().toISOString(),
      zone,
      today,
      weather,
      people: people.map((p) => ({ id: p.id, name: p.name, color: p.color })),
      agenda,
      chores:
        choreItems.length === 0
          ? null
          : { total: choreItems.length, done: choreItems.filter((c) => c.completed).length, items: choreItems },
      balances,
      countdowns: deps.countdowns.list().slice(0, 5),
      photos: [...listPhotos(deps.photoDirs.webdav, 'webdav'), ...listPhotos(deps.photoDirs.immich, 'immich')].slice(
        0,
        MAX_PHOTOS
      )
    }
  }

  return { get, photoBytes }
}

export type AmbientService = ReturnType<typeof createAmbientService>
