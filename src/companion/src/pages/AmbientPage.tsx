import { useEffect, useState } from 'react'
import { DateTime } from 'luxon'
import type { AmbientWireDto } from '@shared/types'
import { getToken } from '../api/client'

const FEED_REFRESH_MS = 60_000
const MODE_MS = 60_000 // each mode holds before alternating
const PHOTO_MS = 20_000 // photo rotation inside photo mode

/**
 * The TV screensaver: a non-interactive, read-only view that alternates between
 * fullscreen rotating photos and the family dashboard. Fixed dark palette,
 * everything moves or rotates on a timer — built to sit on a screen for hours
 * without burning in, and readable from across the room.
 *
 * A TV opens /ambient#t=<token>; the token is stashed from the fragment at boot
 * exactly like a pairing QR, and this page reads it back from storage. Native
 * clients (Roku, Android dream) skip this page and render the same feed
 * themselves — the feed is the contract, this page is one renderer of it.
 */
export function AmbientPage() {
  const [feed, setFeed] = useState<AmbientWireDto | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => DateTime.now())
  const [mode, setMode] = useState<'photo' | 'dashboard'>('photo')
  const [photoIndex, setPhotoIndex] = useState(0)

  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      const token = getToken() ?? ''
      try {
        const res = await fetch(`/api/ambient?t=${encodeURIComponent(token)}`)
        if (!res.ok) {
          throw new Error(res.status === 401 ? 'Not paired — open this page as /ambient#t=<token>' : `Feed error ${res.status}`)
        }
        const dto = (await res.json()) as AmbientWireDto
        if (!cancelled) {
          setFeed(dto)
          setError(null)
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Feed unreachable')
      }
    }
    void load()
    const timer = setInterval(() => void load(), FEED_REFRESH_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setNow(DateTime.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const modeTimer = setInterval(() => setMode((m) => (m === 'photo' ? 'dashboard' : 'photo')), MODE_MS)
    const photoTimer = setInterval(() => setPhotoIndex((i) => i + 1), PHOTO_MS)
    return () => {
      clearInterval(modeTimer)
      clearInterval(photoTimer)
    }
  }, [])

  const zone = feed?.zone ?? 'UTC'
  const clock = now.setZone(zone)
  const photos = feed?.photos ?? []
  const photo = photos.length > 0 ? photos[photoIndex % photos.length] : null

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0B0B10] text-white" style={{ cursor: 'none' }}>
      <style>{`@keyframes ambient-fade { from { opacity: 0 } to { opacity: 1 } } .ambient-fade { animation: ambient-fade 2.5s ease-in-out }`}</style>

      {error && (
        <div className="flex h-full items-center justify-center p-10 text-center">
          <p className="max-w-2xl text-3xl font-bold text-white/70">{error}</p>
        </div>
      )}

      {!error && mode === 'photo' && (
        <div className="relative h-full w-full">
          {photo ? (
            <img
              key={photo}
              src={photo}
              alt=""
              className="ambient-fade h-full w-full object-contain"
            />
          ) : (
            <div className="h-full w-full bg-[radial-gradient(ellipse_at_center,#1B1B2A_0%,#0B0B10_70%)]" />
          )}
          {/* overlay stays legible over any photo */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/40" />
          <div className="absolute bottom-10 left-12">
            <div className="font-display text-8xl font-bold tabular-nums drop-shadow-lg">{clock.toFormat('HH:mm:ss')}</div>
            <div className="mt-2 text-3xl font-bold text-white/80 drop-shadow">{clock.toFormat('cccc, LLLL d')}</div>
          </div>
          {feed?.weather && (
            <div className="absolute right-12 top-10 text-right drop-shadow-lg">
              <div className="text-6xl font-extrabold">
                {feed.weather.temperature}°{feed.weather.unit.toUpperCase()}
              </div>
              <div className="mt-1 text-2xl font-bold text-white/80">{feed.weather.label}</div>
            </div>
          )}
        </div>
      )}

      {!error && mode === 'dashboard' && feed && (
        <div className="flex h-full flex-col p-10">
          <div className="mb-8 text-center">
            <div className="font-display text-8xl font-bold tabular-nums">{clock.toFormat('HH:mm:ss')}</div>
            <div className="mt-1 text-3xl font-bold text-white/70">{clock.toFormat('cccc, LLLL d')}</div>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-3 gap-8">
            <div className="flex min-h-0 flex-col gap-8">
              {feed.weather && (
                <Card title="Weather">
                  <div className="text-6xl font-extrabold">
                    {feed.weather.temperature}°{feed.weather.unit.toUpperCase()}
                    <span className="ml-3 text-2xl font-bold text-white/70">{feed.weather.label}</span>
                  </div>
                  <div className="mt-4 flex gap-4">
                    {feed.weather.daily.slice(0, 5).map((d) => (
                      <div key={d.date} className="flex-1 rounded-2xl bg-white/5 p-3 text-center">
                        <div className="text-lg font-bold text-white/60">
                          {DateTime.fromISO(d.date).toFormat('ccc')}
                        </div>
                        <div className="mt-1 text-2xl font-extrabold">
                          {d.high}°<span className="text-white/50">/{d.low}°</span>
                        </div>
                        {d.precipProb !== null && d.precipProb > 20 && (
                          <div className="text-sm font-bold text-sky-300">{d.precipProb}% 💧</div>
                        )}
                      </div>
                    ))}
                  </div>
                </Card>
              )}
              {feed.countdowns.length > 0 && (
                <Card title="Countdowns">
                  {feed.countdowns.map((c) => (
                    <div key={c.eventId} className="flex items-baseline justify-between gap-4 py-1.5">
                      <span className="truncate text-2xl font-bold">
                        {c.emoji} {c.title}
                      </span>
                      <span className="shrink-0 text-xl font-extrabold text-amber-300">{c.label}</span>
                    </div>
                  ))}
                </Card>
              )}
            </div>

            <div className="flex min-h-0 flex-col gap-8">
              {feed.agenda.map((day) => (
                <Card key={day.date} title={day.date === feed.today ? 'Today' : 'Tomorrow'}>
                  {day.items.length === 0 ? (
                    <p className="text-xl font-bold text-white/40">Nothing scheduled</p>
                  ) : (
                    day.items.map((item) => (
                      <div key={item.key} className="flex items-baseline gap-3 py-1.5">
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="w-24 shrink-0 text-xl font-extrabold tabular-nums text-white/60">
                          {item.allDay
                            ? 'All day'
                            : DateTime.fromISO(item.start, { zone: 'utc' }).setZone(zone).toFormat('HH:mm')}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-2xl font-bold">{item.title}</span>
                        {item.people.length > 0 && (
                          <span className="shrink-0 text-lg font-bold text-white/50">{item.people.join(', ')}</span>
                        )}
                      </div>
                    ))
                  )}
                </Card>
              ))}
            </div>

            <div className="flex min-h-0 flex-col gap-8">
              {feed.chores && (
                <Card title={`Chores · ${feed.chores.done}/${feed.chores.total}`}>
                  <div className="mb-3 h-3 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-emerald-400 transition-all duration-1000"
                      style={{ width: `${feed.chores.total === 0 ? 0 : (feed.chores.done / feed.chores.total) * 100}%` }}
                    />
                  </div>
                  {feed.chores.items.map((c) => (
                    <div key={`${c.choreId}-${c.personName}`} className="flex items-baseline gap-3 py-1">
                      <span className="text-xl">{c.completed ? '✅' : '⬜'}</span>
                      <span
                        className={`min-w-0 flex-1 truncate text-xl font-bold ${c.completed ? 'text-white/40 line-through' : ''}`}
                      >
                        {c.icon} {c.title}
                      </span>
                      <span className="shrink-0 text-lg font-bold text-white/50">
                        {c.personName ?? 'Up for grabs'}
                      </span>
                    </div>
                  ))}
                </Card>
              )}
              {feed.balances.length > 0 && (
                <Card title="Stars">
                  <div className="flex flex-wrap gap-x-8 gap-y-2">
                    {feed.balances.map((b) => (
                      <div key={b.name} className="flex items-baseline gap-2">
                        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: b.color }} />
                        <span className="text-2xl font-bold">{b.name}</span>
                        <span className="text-2xl font-extrabold text-amber-300">★ {b.balance}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-0 rounded-3xl bg-white/5 p-6">
      <h2 className="mb-3 text-2xl font-extrabold uppercase tracking-wide text-white/50">{title}</h2>
      <div className="min-h-0">{children}</div>
    </div>
  )
}
