import { useEffect, useRef, useState } from 'react'
import { DateTime } from 'luxon'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import mpegts from 'mpegts.js'
import { ipcInvoke } from '../../api/client'
import {
  useSettings,
  usePeople,
  useOccurrences,
  useChoresDay,
  useWeather,
  useDueReminders,
  useReminderMutations,
  useDueEventReminders,
  useEventReminderAck,
  useCountdowns,
  useDueMessages,
  useMessageMutations
} from '../../api/hooks'
import { chimeOnce, startAlarm, stopAlarm } from '../../lib/alarm'
import type { DueEventReminderDto, DueReminderDto, MessageDto, ScreensaverItemDto } from '@shared/types'
import { ZONE } from '../../stores/uiStore'
import { useKioskState } from '../../stores/kioskStore'
import { useActivityReporter } from './activityReporter'

const WAKE_OVERRIDE_MS = 5 * 60 * 1000
const SLIDE_MS = 12_000
const WAKE_SHIELD_MS = 500

function useClock(): DateTime {
  const [now, setNow] = useState(() => DateTime.now().setZone(ZONE))
  useEffect(() => {
    const t = setInterval(() => setNow(DateTime.now().setZone(ZONE)), 10_000)
    return () => clearInterval(t)
  }, [])
  return now
}

function ScreensaverOverlay({ onDismiss }: { onDismiss: () => void }) {
  const queryClient = useQueryClient()
  const { data: photos = [] } = useQuery({
    queryKey: ['screensaverPhotos'],
    queryFn: () => ipcInvoke('screensaver:listMedia', undefined),
    staleTime: 60_000
  })
  // photos changed on the server (phone upload / webdav pull) — refresh the list
  useEffect(() => {
    return window.osl.on('push:screensaverPhotos', () => {
      void queryClient.invalidateQueries({ queryKey: ['screensaverPhotos'] })
    })
  }, [queryClient])
  const { data: settings } = useSettings()
  const { data: countdowns = [] } = useCountdowns()
  const [index, setIndex] = useState(0)
  const now = useClock()
  const timeFormat = settings?.timeFormat ?? '12h'

  useEffect(() => {
    if (photos.length < 2) return
    const t = setInterval(() => setIndex((i) => (i + 1) % photos.length), SLIDE_MS)
    return () => clearInterval(t)
  }, [photos.length])

  const current: ScreensaverItemDto | null = photos.length > 0 ? photos[index % photos.length] : null
  const next: ScreensaverItemDto | null = photos.length > 1 ? photos[(index + 1) % photos.length] : null
  const advance = (): void => setIndex((i) => i + 1)

  return (
    <div className="fixed inset-0 z-[80] cursor-none bg-black" onPointerDown={onDismiss}>
      {current &&
        (current.kind === 'video' ? (
          <video
            key={current.url}
            src={current.url}
            className="absolute inset-0 h-full w-full object-contain"
            autoPlay
            muted
            playsInline
            onEnded={advance}
            onError={advance}
            style={{ animation: 'fade-in 1.2s ease both' }}
          />
        ) : (
          <img
            key={current.url}
            src={current.url}
            alt=""
            className="absolute inset-0 h-full w-full object-contain"
            style={{ animation: 'fade-in 1.2s ease both' }}
          />
        ))}
      {/* preload the next slide so the crossfade never flashes */}
      {next && next.kind === 'photo' && <img src={next.url} alt="" className="hidden" />}
      {current?.caption && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-black/70 to-transparent p-10">
          <p className="max-w-4xl text-center font-display text-2xl font-semibold text-white/95 drop-shadow-lg">
            {current.caption}
          </p>
        </div>
      )}
      <div className="absolute bottom-10 left-12 select-none">
        <div className="font-display text-7xl font-semibold text-white/90 drop-shadow-lg">
          {timeFormat === '24h' ? now.toFormat('HH:mm') : now.toFormat('h:mm')}
        </div>
        <div className="mt-1 text-2xl font-bold text-white/70 drop-shadow-lg">{now.toFormat('cccc, LLLL d')}</div>
      </div>
      {/* the nearest few countdowns, readable from the sofa */}
      {countdowns.length > 0 && (
        <div className="absolute right-12 bottom-10 flex max-w-[45%] flex-col items-end gap-2 text-right select-none">
          {countdowns.slice(0, 3).map((c) => (
            <div key={c.masterId} className="flex items-baseline gap-3">
              <span className="text-2xl" aria-hidden>{c.emoji}</span>
              <span className="text-xl font-extrabold text-white/70 drop-shadow-lg">{c.label}</span>
              <span className="max-w-[26ch] truncate text-2xl font-bold text-white/90 drop-shadow-lg">{c.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function SleepOverlay({ onWake }: { onWake: () => void }) {
  const now = useClock()
  return (
    <div
      className="fixed inset-0 z-[90] cursor-none bg-black"
      onPointerDown={(e) => {
        // keep the overlay up briefly so the wake tap (and any late emulated
        // click) can't land on the UI underneath
        e.preventDefault()
        window.setTimeout(onWake, WAKE_SHIELD_MS)
      }}
    >
      <div className="absolute right-8 bottom-6 text-xl font-semibold text-white/15 select-none">
        {now.toFormat('h:mm a').toLowerCase()}
      </div>
    </div>
  )
}

/**
 * Morning briefing: shown when the display wakes from sleep in the morning —
 * weather, everyone's events in their color, chore counts, birthdays.
 * Dismisses on tap or after 90s.
 */
function BriefingOverlay({ onDismiss }: { onDismiss: () => void }) {
  const todayIso = DateTime.now().toISODate()!
  const { data: weather } = useWeather()
  const { data: people = [] } = usePeople()
  const { data: occurrences = [] } = useOccurrences({ start: `${todayIso}T00:00:00`, end: `${todayIso}T23:59:59` })
  const { data: chores = [] } = useChoresDay(todayIso)
  const now = useClock()

  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 90_000)
    return () => window.clearTimeout(timer)
  }, [onDismiss])

  const todays = occurrences
    .filter((o) => o.start.slice(0, 10) === todayIso)
    .sort((a, b) => a.start.localeCompare(b.start))
  const birthdayPeople = people.filter((p) => p.birthday === now.toFormat('MM-dd'))
  const doneChores = chores.filter((c) => c.completed).length

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-paper p-10 text-ink" onPointerDown={onDismiss}>
      <div className="flex items-baseline justify-between">
        <h1 className="font-display text-6xl font-bold">Good morning ☀️</h1>
        <div className="text-right">
          <div className="text-5xl font-extrabold">{now.toFormat('h:mm a').toLowerCase()}</div>
          {weather && (
            <div className="text-2xl font-bold text-ink-soft">
              {weather.temperature}°{weather.unit === 'c' ? 'C' : 'F'} · {weather.label}
            </div>
          )}
        </div>
      </div>

      {birthdayPeople.length > 0 && (
        <div className="mt-6 rounded-card bg-ember/10 p-4 text-2xl font-extrabold text-ember-deep">
          🎂 Happy birthday {birthdayPeople.map((p) => p.name).join(' & ')}!
        </div>
      )}

      <div className="mt-6 min-h-0 flex-1 overflow-y-auto">
        {todays.length === 0 ? (
          <p className="text-3xl font-bold text-ink-faint">Nothing on the calendar today — enjoy it.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {todays.map((o) => {
              const person = people.find((p) => o.personIds.includes(p.id))
              return (
                <div key={o.key} className="flex items-center gap-4">
                  <span className="w-28 shrink-0 text-2xl font-extrabold text-ink-faint">
                    {o.allDay ? 'all day' : DateTime.fromISO(o.start).toFormat('h:mm a').toLowerCase()}
                  </span>
                  <span className="h-8 w-2 shrink-0 rounded-full" style={{ backgroundColor: person?.color ?? '#0091FF' }} />
                  <span className="min-w-0 flex-1 truncate text-3xl font-bold">{o.title}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between text-xl font-bold text-ink-faint">
        <span>
          Chores: {doneChores}/{chores.length} done
        </span>
        <span>Tap to dismiss</span>
      </div>
    </div>
  )
}

/** Mounts the sleep and screensaver layers based on main-process kiosk events. */
export function KioskOverlays() {
  const [screensaver, setScreensaver] = useState(false)
  const [sleeping, setSleeping] = useState(false)
  const [awakeOverride, setAwakeOverride] = useState(false)
  const [ringAt, setRingAt] = useState<string | null>(null)
  const [briefing, setBriefing] = useState(false)
  const overrideTimer = useRef<number | null>(null)
  const setCovered = useKioskState((s) => s.setCovered)
  // reports pointer/touch/key activity to main — the Linux idle timer and
  // panel wake depend on it
  useActivityReporter()
  const { data: dueReminders = [] } = useDueReminders()
  const { data: dueEventReminders = [] } = useDueEventReminders()
  const { data: dueMessages = [] } = useDueMessages()

  // a due reminder wakes the screensaver: it is the whole point of a nudge
  useEffect(() => {
    if (dueReminders.length > 0) setScreensaver(false)
  }, [dueReminders.length])

  // let expensive tiles (camera streams) pause while a layer covers them
  const covered = (sleeping && !awakeOverride) || screensaver || dueReminders.length > 0
  useEffect(() => {
    setCovered(covered)
  }, [covered, setCovered])

  useEffect(() => {
    const offRing = window.osl.on('push:doorbellRing', (d) => {
      setRingAt((d as { at?: string })?.at ?? new Date().toISOString())
      // a ring wakes the screensaver so the door is shown immediately
      setScreensaver(false)
    })
    const offIdle = window.osl.on('push:kioskIdle', (d) => {
      setScreensaver((d as { state?: string })?.state === 'screensaver')
    })
    const offSleep = window.osl.on('push:sleepState', (d) => {
      const isSleeping = Boolean((d as { sleeping?: boolean })?.sleeping)
      setSleeping(isSleeping)
      if (!isSleeping) {
        // waking from an overnight sleep in the morning → show the briefing
        const hour = new Date().getHours()
        if (hour >= 5 && hour < 11) setBriefing(true)
        // window ended naturally — clear any tap-to-wake override
        setAwakeOverride(false)
        if (overrideTimer.current) window.clearTimeout(overrideTimer.current)
      }
    })
    return () => {
      offRing()
      offIdle()
      offSleep()
    }
  }, [])

  if (sleeping && !awakeOverride) {
    return (
      <SleepOverlay
        onWake={() => {
          setAwakeOverride(true)
          if (overrideTimer.current) window.clearTimeout(overrideTimer.current)
          overrideTimer.current = window.setTimeout(() => setAwakeOverride(false), WAKE_OVERRIDE_MS)
        }}
      />
    )
  }
  if (ringAt) return <DoorbellOverlay ringAt={ringAt} onDismiss={() => setRingAt(null)} />
  // a message is a person speaking to the whole house: it goes above the
  // nudge, because whoever is standing there is not the person it is for
  if (dueMessages.length > 0) return <MessageOverlay items={dueMessages} />
  if (dueReminders.length > 0) return <ReminderOverlay items={dueReminders} />
  // below a reminder: an event nudge announces, it does not demand an answer,
  // so it draws over the screensaver without taking the whole display hostage
  if (dueEventReminders.length > 0) return <EventReminderOverlay items={dueEventReminders} />
  if (briefing) return <BriefingOverlay onDismiss={() => setBriefing(false)} />
  if (screensaver) return <ScreensaverOverlay onDismiss={() => setScreensaver(false)} />
  return null
}

/** Doorbell ring: chime + live doorbell camera full-screen; auto-dismisses. */
function DoorbellOverlay({ ringAt, onDismiss }: { ringAt: string; onDismiss: () => void }) {
  const { data: status } = useQuery({
    queryKey: ['doorbellStatus'],
    queryFn: () => ipcInvoke('doorbell:getStatus', undefined)
  })
  const cameraId = status?.cameraId ?? null
  const videoRef = useRef<HTMLVideoElement>(null)
  const [dismissedAtRing, setDismissedAtRing] = useState(false)

  // chime — a synthesized bell tone, no asset needed
  useEffect(() => {
    try {
      const ctx = new AudioContext()
      const now = ctx.currentTime
      for (const t of [0, 0.35]) {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = 830
        gain.gain.setValueAtTime(0.4, now + t)
        gain.gain.exponentialRampToValueAtTime(0.001, now + t + 0.3)
        osc.connect(gain).connect(ctx.destination)
        osc.start(now + t)
        osc.stop(now + t + 0.32)
      }
      const closer = (): void => void ctx.close()
      setTimeout(closer, 1200)
    } catch {
      // audio is best-effort; the visual overlay is the real alert
    }
  }, [ringAt])

  // auto-dismiss after 30s
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 30_000)
    return () => window.clearTimeout(timer)
  }, [ringAt, onDismiss])

  // live camera stream while the overlay is up (same pipeline as camera tiles)
  useEffect(() => {
    const video = videoRef.current
    if (!cameraId || !video || dismissedAtRing) return
    if (typeof mpegts === 'undefined' || !mpegts.isSupported()) return
    let player: mpegts.Player | null = null
    let sessionId: string | null = null
    let stopped = false
    ipcInvoke('camera:start', { cameraId })
      .then((res) => {
        if (stopped) {
          void ipcInvoke('camera:stop', { sessionId: res.sessionId })
          return
        }
        sessionId = res.sessionId
        player = mpegts.createPlayer(
          { type: 'mpegts', isLive: true, url: res.wsUrl },
          { enableStashBuffer: false, liveBufferLatencyChasing: true }
        )
        player.attachMediaElement(video)
        player.load()
        void player.play()?.catch(() => undefined)
      })
      .catch(() => undefined)
    return () => {
      stopped = true
      try {
        player?.destroy()
      } catch {
        // already torn down
      }
      if (sessionId) void ipcInvoke('camera:stop', { sessionId })
    }
  }, [cameraId, ringAt, dismissedAtRing])

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-ink/95 text-paper">
      <div className="flex items-center justify-between px-8 py-6">
        <h1 className="font-display text-4xl font-bold">🔔 Someone's at the door</h1>
        <button
          type="button"
          onClick={() => {
            setDismissedAtRing(true)
            onDismiss()
          }}
          className="pressable rounded-2xl bg-paper/15 px-6 py-3 text-xl font-extrabold"
        >
          Dismiss
        </button>
      </div>
      <div className="min-h-0 flex-1 px-8 pb-8">
        {cameraId ? (
          <video ref={videoRef} className="h-full w-full rounded-card object-contain" autoPlay muted playsInline />
        ) : (
          <div className="flex h-full items-center justify-center text-2xl font-bold text-paper/70">
            No doorbell camera selected — pick one in Settings → Doorbell
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * A reminder that has come due: full-screen, chimes, and stays until someone
 * answers it. A reminder is never auto-dismissed — that is what makes it a
 * reminder and not a toast.
 */
function ReminderOverlay({ items }: { items: DueReminderDto[] }) {
  const { data: people = [] } = usePeople()
  const { data: settings } = useSettings()
  const mutations = useReminderMutations()
  const timeFormat = settings?.timeFormat ?? '12h'

  useEffect(() => {
    startAlarm()
    // chime for half a minute, then stay silent on screen until answered
    const quiet = window.setTimeout(() => stopAlarm(), 30_000)
    return () => {
      window.clearTimeout(quiet)
      stopAlarm()
    }
  }, [items.length])

  const answer = (item: DueReminderDto, status: 'done' | 'snoozed'): void => {
    mutations.ack.mutate({
      reminderId: item.reminderId,
      occurrenceStart: item.occurrenceStart,
      status,
      snoozeMinutes: 10
    })
  }

  return (
    <div className="fixed inset-0 z-[65] flex flex-col items-center justify-center gap-4 bg-ink/95 px-8 text-paper">
      {items.map((item) => {
        const person = people.find((p) => p.id === item.personId)
        return (
          <div
            key={`${item.reminderId}-${item.occurrenceStart}`}
            className="animate-pop w-full max-w-3xl rounded-card bg-paper/10 p-8"
          >
            <div className="mb-2 text-lg font-extrabold tracking-wide text-paper/60 uppercase">
              ⏰ Reminder{person ? ` for ${person.name}` : ''}
              {item.snoozed ? ' · snoozed' : ''}
            </div>
            <div className="mb-1 font-display text-5xl font-bold">{item.title}</div>
            <div className="mb-8 text-2xl font-bold text-paper/70">
              {formatClockFor(item.dueAt, timeFormat)}
            </div>
            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => answer(item, 'done')}
                className="pressable min-h-16 rounded-2xl bg-ember px-10 text-2xl font-extrabold text-white"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => answer(item, 'snoozed')}
                className="pressable min-h-16 rounded-2xl bg-paper/15 px-10 text-2xl font-extrabold"
              >
                Snooze 10 min
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/**
 * Someone left a message. Full screen, like a reminder, but the answer is just
 * "OK" — reading it out loud is a tap away, because half this household cannot
 * read yet.
 */
function MessageOverlay({ items }: { items: MessageDto[] }) {
  const { data: people = [] } = usePeople()
  const { data: settings } = useSettings()
  const mutations = useMessageMutations()
  const current = items[0]
  const from = current.personId ? people.find((p) => p.id === current.personId) : null

  // speak it on arrival when the family asked for that, but never twice
  useEffect(() => {
    if (settings?.messages?.speakOnArrival === false) return
    try {
      const speech = new SpeechSynthesisUtterance(current.body)
      speech.rate = 0.95
      window.speechSynthesis.speak(speech)
    } catch {
      // no voice available: the message is still on screen
    }
    return () => window.speechSynthesis.cancel()
  }, [current.id, current.body, settings?.messages?.speakOnArrival])

  return (
    <div className="fixed inset-0 z-[67] flex flex-col items-center justify-center gap-6 bg-ink/95 px-10 text-paper">
      <div className="animate-pop w-full max-w-4xl rounded-card bg-paper/10 p-10">
        <div className="mb-3 flex items-center gap-3 text-lg font-extrabold tracking-wide text-paper/60 uppercase">
          💬 Message{from ? ` from ${from.name}` : ''}
        </div>
        <div className="mb-10 font-display text-4xl leading-snug font-bold whitespace-pre-wrap">{current.body}</div>
        <div className="flex gap-4">
          <button
            type="button"
            onClick={() => {
              try {
                const speech = new SpeechSynthesisUtterance(current.body)
                speech.rate = 0.95
                window.speechSynthesis.speak(speech)
              } catch {
                /* nothing to speak with */
              }
            }}
            className="pressable min-h-16 rounded-2xl bg-paper/15 px-10 text-2xl font-extrabold"
          >
            🔊 Read it
          </button>
          <button
            type="button"
            onClick={() => mutations.dismiss.mutate({ id: current.id })}
            className="pressable min-h-16 rounded-2xl bg-ember px-12 text-2xl font-extrabold text-white"
          >
            OK
          </button>
        </div>
      </div>
      {items.length > 1 && (
        <div className="text-lg font-bold text-paper/50">{items.length - 1} more waiting</div>
      )}
    </div>
  )
}

/**
 * "Swimming starts in 30 minutes." A card stack at the bottom of the screen
 * rather than a takeover: the family may well be looking at the calendar when
 * it appears, and hiding the thing it is telling them about would be rude.
 */
function EventReminderOverlay({ items }: { items: DueEventReminderDto[] }) {
  const { data: settings } = useSettings()
  const ack = useEventReminderAck()
  const timeFormat = settings?.timeFormat ?? '12h'

  useEffect(() => {
    if (settings?.eventReminders.chime !== false) chimeOnce()
    // one ding per arrival, not per re-render
  }, [items.length, settings?.eventReminders.chime])

  const answer = (item: DueEventReminderDto, status: 'dismissed' | 'snoozed'): void => {
    ack.mutate({
      eventId: item.eventId,
      occurrenceStart: item.occurrenceStart,
      status,
      snoozeMinutes: 5
    })
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[62] flex flex-col items-center gap-3 p-6">
      {items.map((item) => (
        <div
          key={item.key}
          className="animate-rise pointer-events-auto flex w-full max-w-3xl items-center gap-4 rounded-card bg-card p-5 shadow-float ring-2 ring-line"
        >
          <span className="text-3xl">🔔</span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-extrabold tracking-wide text-ember uppercase">
              {item.minutesBefore === 0 ? 'Starting now' : `In ${item.minutesBefore} minutes`}
              {item.snoozed ? ' · snoozed' : ''}
            </div>
            <div className="truncate font-display text-2xl font-bold text-ink">{item.title}</div>
            <div className="truncate text-base font-bold text-ink-soft">
              {formatClockFor(item.start, timeFormat)}
              {item.location ? ` · ${item.location}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() => answer(item, 'snoozed')}
            className="pressable min-h-14 rounded-2xl bg-paper-deep px-5 text-base font-extrabold text-ink-soft"
          >
            Later
          </button>
          <button
            type="button"
            onClick={() => answer(item, 'dismissed')}
            className="pressable min-h-14 rounded-2xl bg-ember px-6 text-base font-extrabold text-white"
          >
            Got it
          </button>
        </div>
      ))}
    </div>
  )
}

function formatClockFor(iso: string, timeFormat: '12h' | '24h'): string {
  const d = DateTime.fromISO(iso, { zone: 'utc' }).setZone(ZONE)
  return timeFormat === '24h' ? d.toFormat('HH:mm') : d.toFormat('h:mm a').toLowerCase()
}
