import { useEffect, useState } from 'react'
import { DateTime } from 'luxon'
import type { AmbientWireDto } from '@shared/types'
import { getToken } from '../api/client'

const FEED_REFRESH_MS = 60_000
const MODE_MS = 60_000 // each mode holds before alternating
const PHOTO_MS = 20_000 // photo rotation inside photo mode

/** How many rows a card shows before "+N more" — a TV cannot scroll. */
const MAX_AGENDA_ITEMS = 5
const MAX_CHORE_ITEMS = 5
const MAX_COUNTDOWN_ITEMS = 3

/**
 * The design canvas: every size below is in these "design pixels". 1280x720
 * (not 1920x1080) so type renders ~1.5x larger relative to the layout — a
 * 10-foot UI needs big text, and the canvas scale makes it resolution-independent.
 */
const DESIGN_W = 1280
const DESIGN_H = 720

/**
 * Scale the fixed design canvas to fit the actual viewport. TVs report odd
 * CSS viewports (this TCL reports 960x540 at dpr=2 for a 1920x1080 panel), so
 * the page is laid out once at 1920x1080 and scaled — identical composition on
 * every screen, letterboxed if the aspect ratio differs.
 */
function useFitScale(): number {
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const fit = (): void =>
      setScale(Math.min(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  return scale
}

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
  const scale = useFitScale()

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
      <div className="flex h-full w-full items-center justify-center">
        <div
          className="relative shrink-0"
          style={{ width: DESIGN_W, height: DESIGN_H, transform: `scale(${scale})` }}
        >
          {error && (
            <div className="flex h-full items-center justify-center p-10 text-center">
              <p className="max-w-2xl text-3xl font-bold text-white/70">{error}</p>
            </div>
          )}

          {!error && mode === 'photo' && (
            <div className="relative h-full w-full">
              {photo ? (
                <img key={photo} src={photo} alt="" className="ambient-fade h-full w-full object-contain" />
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
                <div className="absolute right-12 top-10 max-w-md text-right drop-shadow-lg">
                  <div className="text-6xl font-extrabold">
                    {feed.weather.temperature}°{feed.weather.unit.toUpperCase()}
                  </div>
                  <div className="mt-1 truncate text-2xl font-bold text-white/80">{feed.weather.label}</div>
                </div>
              )}
            </div>
          )}

          {!error && mode === 'dashboard' && feed && (
            <div className="flex h-full flex-col p-8">
              <div className="mb-6 shrink-0 text-center">
                <div className="font-display text-7xl font-bold tabular-nums">{clock.toFormat('HH:mm:ss')}</div>
                <div className="mt-1 text-2xl font-bold text-white/70">{clock.toFormat('cccc, LLLL d')}</div>
              </div>

              <div className="grid min-h-0 flex-1 grid-cols-12 gap-6">
                {/* left: weather + countdowns */}
                <div className="col-span-3 flex min-h-0 flex-col gap-6">
                  {feed.weather && (
                    <Card title="Weather" className="shrink-0">
                      <div className="text-6xl font-extrabold">
                        {feed.weather.temperature}°{feed.weather.unit.toUpperCase()}
                      </div>
                      <div className="mt-1 truncate text-xl font-bold text-white/70">{feed.weather.label}</div>
                      <div className="mt-4 grid grid-cols-4 gap-2">
                        {feed.weather.daily.slice(0, 4).map((d) => (
                          <div key={d.date} className="rounded-xl bg-white/5 px-1 py-2 text-center">
                            <div className="text-sm font-bold text-white/60">
                              {DateTime.fromISO(d.date).toFormat('ccc')}
                            </div>
                            <div className="mt-0.5 text-lg font-extrabold">{d.high}°</div>
                            <div className="text-sm font-bold text-white/50">{d.low}°</div>
                            {d.precipProb !== null && d.precipProb > 20 && (
                              <div className="text-xs font-bold text-sky-300">{d.precipProb}%</div>
                            )}
                          </div>
                        ))}
                      </div>
                    </Card>
                  )}
                  {feed.countdowns.length > 0 && (
                    <Card title="Countdowns" className="min-h-0 flex-1">
                      {feed.countdowns.slice(0, MAX_COUNTDOWN_ITEMS).map((c) => (
                        <div key={c.eventId} className="flex items-baseline justify-between gap-3 py-1.5">
                          <span className="min-w-0 flex-1 truncate text-xl font-bold">
                            {c.emoji} {c.title}
                          </span>
                          <span className="shrink-0 text-lg font-extrabold text-amber-300">{c.label}</span>
                        </div>
                      ))}
                      <More count={feed.countdowns.length} shown={MAX_COUNTDOWN_ITEMS} />
                    </Card>
                  )}
                </div>

                {/* center: today + tomorrow agenda */}
                <div className="col-span-6 flex min-h-0 flex-col gap-6">
                  {feed.agenda.map((day) => (
                    <Card
                      key={day.date}
                      title={day.date === feed.today ? 'Today' : 'Tomorrow'}
                      className="min-h-0 flex-1"
                    >
                      {day.items.length === 0 ? (
                        <p className="text-xl font-bold text-white/40">Nothing scheduled</p>
                      ) : (
                        <>
                          {day.items.slice(0, MAX_AGENDA_ITEMS).map((item) => (
                            <div key={item.key} className="flex items-center gap-3 py-1.5">
                              <span
                                className="h-3 w-3 shrink-0 rounded-full"
                                style={{ backgroundColor: item.color }}
                              />
                              <span className="w-20 shrink-0 text-lg font-extrabold tabular-nums text-white/60">
                                {item.allDay
                                  ? 'All day'
                                  : DateTime.fromISO(item.start, { zone: 'utc' }).setZone(zone).toFormat('HH:mm')}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-xl font-bold">{item.title}</span>
                              {item.people.length > 0 && (
                                <span className="max-w-40 shrink-0 truncate text-base font-bold text-white/50">
                                  {item.people.join(', ')}
                                </span>
                              )}
                            </div>
                          ))}
                          <More count={day.items.length} shown={MAX_AGENDA_ITEMS} />
                        </>
                      )}
                    </Card>
                  ))}
                </div>

                {/* right: chores + stars */}
                <div className="col-span-3 flex min-h-0 flex-col gap-6">
                  {feed.chores && (
                    <Card title={`Chores · ${feed.chores.done}/${feed.chores.total}`} className="min-h-0 flex-1">
                      <div className="mb-3 h-3 shrink-0 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-emerald-400 transition-all duration-1000"
                          style={{
                            width: `${feed.chores.total === 0 ? 0 : (feed.chores.done / feed.chores.total) * 100}%`,
                          }}
                        />
                      </div>
                      {feed.chores.items.slice(0, MAX_CHORE_ITEMS).map((c) => (
                        <div key={`${c.choreId}-${c.personName}`} className="flex items-center gap-2 py-1">
                          <span className="shrink-0 text-lg">{c.completed ? '✅' : '⬜'}</span>
                          <span
                            className={`min-w-0 flex-1 truncate text-lg font-bold ${c.completed ? 'text-white/40 line-through' : ''}`}
                          >
                            {c.icon} {c.title}
                          </span>
                          <span className="max-w-28 shrink-0 truncate text-sm font-bold text-white/50">
                            {c.personName ?? 'Up for grabs'}
                          </span>
                        </div>
                      ))}
                      <More count={feed.chores.items.length} shown={MAX_CHORE_ITEMS} />
                    </Card>
                  )}
                  {feed.balances.length > 0 && (
                    <Card title="Stars" className="shrink-0">
                      <div className="flex flex-wrap gap-x-6 gap-y-2">
                        {feed.balances.map((b) => (
                          <div key={b.name} className="flex items-center gap-2">
                            <span className="h-3 w-3 rounded-full" style={{ backgroundColor: b.color }} />
                            <span className="text-xl font-bold">{b.name}</span>
                            <span className="text-xl font-extrabold text-amber-300">★ {b.balance}</span>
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
      </div>
    </div>
  )
}

/** Cards clip instead of overlapping: a TV cannot scroll, so limits + "+N more". */
function Card({
  title,
  className = '',
  children,
}: {
  title: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={`flex min-h-0 flex-col overflow-hidden rounded-3xl bg-white/5 p-5 ${className}`}>
      <h2 className="mb-2 shrink-0 text-xl font-extrabold uppercase tracking-wide text-white/50">{title}</h2>
      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
    </div>
  )
}

function More({ count, shown }: { count: number; shown: number }) {
  if (count <= shown) return null
  return <div className="pt-1 text-base font-bold text-white/40">+{count - shown} more</div>
}
