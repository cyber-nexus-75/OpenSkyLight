import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { DateTime } from 'luxon'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import mpegts from 'mpegts.js'
import type { DayChoreDto, HomeTile } from '@shared/types'
import { presetById } from '@shared/rss'
import { agendaRange, dayRange, eachDay } from '@shared/dates'
import { ipcInvoke } from '../../api/client'
import {
  useBalances,
  useChoreMutations,
  useChoresDay,
  useChoresTasks,
  useGroceries,
  useLists,
  useRewards,
  useMeals,
  usePeople,
  useSettings,
  useUpcomingReminders,
  useWeather
} from '../../api/hooks'
import { useCalendarData } from '../calendar/useCalendarData'
import { useKioskState } from '../../stores/kioskStore'
import { useTimers } from '../../stores/timerStore'
import { useWhiteboard } from '../../stores/whiteboardStore'
import { PEN_COLORS, PEN_SIZES } from '@shared/whiteboard'
import { WhiteboardCanvas } from '../whiteboard/WhiteboardCanvas'
import { WhiteboardSheet } from '../whiteboard/WhiteboardSheet'
import { formatDuration } from '@shared/timer'
import { startAlarm, stopAlarm } from '../../lib/alarm'
import { weatherIcon } from '../weather/WeatherHeader'
import { SLOT_META } from '../meals/Meals'
import { ZONE } from '../../stores/uiStore'
import { formatTime, local, textOn } from '../../lib/format'
import { useToday } from '../../lib/dayClock'
import { Avatar } from '../../components/Avatar'
import { occurrenceColor } from '../../lib/colors'
import { CheckIcon } from '../../components/icons'
import { burstFromElement, starsForChore } from '../../components/StarShower'
import { ChoreCelebration, useChoreCelebrations } from '../chores/Celebration'

export interface TileProps {
  tile: HomeTile
  /** true when the rendered tile is physically small — show denser content */
  compact: boolean
}

function TileTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-1.5 shrink-0 text-xs font-extrabold tracking-wide text-ink-faint uppercase">{children}</div>
  )
}

function Placeholder({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-2 text-center text-sm font-bold text-ink-faint">
      {children}
    </div>
  )
}

export function TodayEventsTile({ compact }: TileProps) {
  const today = useToday()
  const range = dayRange(today, ZONE)
  const { byDay, peopleById, calendarsById } = useCalendarData(range)
  const { data: settings } = useSettings()
  const occurrences = byDay.get(today) ?? []
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Today</TileTitle>
      {occurrences.length === 0 ? (
        <Placeholder>Nothing on the calendar today</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden">
          {occurrences.map((occ) => {
            const color = occurrenceColor(occ, peopleById, calendarsById)
            return (
              <div key={occ.key} className="flex items-center gap-2 rounded-lg bg-paper-deep/40 px-2 py-1.5">
                <span className="h-7 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate font-bold ${compact ? 'text-sm' : 'text-base'}`}>{occ.title}</span>
                  <span className="block text-xs font-bold text-ink-faint">
                    {occ.allDay ? 'All day' : formatTime(occ.start, settings?.timeFormat ?? '12h')}
                  </span>
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function WeekAgendaTile({ compact }: TileProps) {
  const today = useToday()
  const range = agendaRange(today, ZONE, 7)
  const { byDay, peopleById, calendarsById } = useCalendarData(range)
  const { data: settings } = useSettings()
  const days = eachDay(range, ZONE)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>This week</TileTitle>
      <div className="flex min-h-0 flex-col gap-1 overflow-hidden">
        {days.map((day) => {
          const key = day.toISODate()!
          const occs = byDay.get(key) ?? []
          if (occs.length === 0) return null
          return (
            <div key={key} className="flex items-start gap-2">
              <span className="w-12 shrink-0 pt-0.5 text-xs font-extrabold text-ink-faint uppercase">
                {key === today ? 'Today' : day.toFormat('ccc d')}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                {occs.slice(0, compact ? 1 : 3).map((occ) => (
                  <span key={occ.key} className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: occurrenceColor(occ, peopleById, calendarsById) }}
                    />
                    <span className={`truncate font-bold ${compact ? 'text-xs' : 'text-sm'}`}>{occ.title}</span>
                    {!occ.allDay && (
                      <span className="shrink-0 text-xs font-bold text-ink-faint">
                        {formatTime(occ.start, settings?.timeFormat ?? '12h')}
                      </span>
                    )}
                  </span>
                ))}
                {occs.length > (compact ? 1 : 3) && (
                  <span className="text-xs font-extrabold text-ink-faint">+{occs.length - (compact ? 1 : 3)} more</span>
                )}
              </span>
            </div>
          )
        })}
        {[...byDay.values()].every((v) => v.length === 0) && <Placeholder>A quiet week so far</Placeholder>}
      </div>
    </div>
  )
}

export function WeatherTile({ tile, compact }: TileProps) {
  const { data: settings } = useSettings()
  const { data: weather } = useWeather()
  if (!settings?.weather) return <Placeholder>Set a location in Settings → General</Placeholder>
  if (!weather) return <Placeholder>Loading forecast…</Placeholder>
  const Icon = weatherIcon(weather.code, weather.isDay)
  const showForecast = tile.w >= 3 && !compact
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-1 items-center justify-center gap-3">
        <Icon size={compact ? 34 : 44} className="text-ember-deep" />
        <span className={`font-display ${compact ? 'text-4xl' : 'text-5xl'}`}>{weather.temperature}°</span>
      </div>
      {showForecast && (
        <div className="flex shrink-0 justify-around pb-1">
          {weather.daily.slice(0, 4).map((d, i) => {
            const DayIcon = weatherIcon(d.code, true)
            return (
              <span key={d.date} className="flex flex-col items-center gap-0.5">
                <span className="text-[10px] font-extrabold text-ink-faint uppercase">
                  {i === 0 ? 'Now' : DateTime.fromISO(d.date).toFormat('ccc')}
                </span>
                <DayIcon size={16} className="text-ember-deep" />
                <span className="text-xs font-bold">{d.high}°</span>
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}

function HomeChoreRow({
  chore,
  date,
  color,
  compact
}: {
  chore: DayChoreDto
  date: string
  color: string
  compact: boolean
}) {
  const mutations = useChoreMutations()
  const tick = (event: MouseEvent<HTMLButtonElement>): void => {
    // the tile itself is a button that navigates to the Chores screen: a tick
    // must not also open that screen
    event.stopPropagation()
    // an up-for-grabs chore needs a name before it can be checked off, and a
    // tile has no room to ask — that one is claimed on the Chores screen
    if (chore.upForGrabs) return
    if (chore.completed) {
      mutations.uncomplete.mutate({ choreId: chore.choreId, date, personId: chore.personId ?? undefined })
      return
    }
    burstFromElement(event.currentTarget, starsForChore(chore.starsValue))
    mutations.complete.mutate({ choreId: chore.choreId, date, personId: chore.personId ?? undefined })
  }
  return (
    <button
      type="button"
      onClick={tick}
      disabled={chore.upForGrabs}
      aria-label={`${chore.completed ? 'Uncheck' : 'Check off'} ${chore.title}`}
      className="pressable flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left disabled:opacity-70"
    >
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2"
        style={{ borderColor: color, backgroundColor: chore.completed ? color : 'transparent' }}
      >
        {chore.completed && <CheckIcon size={18} className="animate-pop" style={{ color: textOn(color) }} />}
      </span>
      {chore.icon && (
        <span aria-hidden className="shrink-0 text-lg leading-none">
          {chore.icon}
        </span>
      )}
      <span
        className={`min-w-0 flex-1 truncate text-base font-bold ${chore.completed ? 'text-ink-faint line-through' : ''}`}
      >
        {chore.title}
      </span>
      {!compact && chore.starsValue > 0 && (
        <span className="shrink-0 text-sm font-extrabold text-ember-deep">★ {chore.starsValue}</span>
      )}
    </button>
  )
}

/** The chores tile: what the Chores screen shows, and the same tick. */
export function ChoresProgressTile({ compact }: TileProps) {
  const date = useToday()
  const { data: chores = [] } = useChoresDay(date)
  const { data: people = [] } = usePeople()
  const celebration = useChoreCelebrations(
    chores.map((c) => ({ choreId: c.choreId, routine: c.routine, completed: c.completed })),
    true
  )
  const withChores = people.filter((p) => chores.some((c) => !c.upForGrabs && c.personId === p.id))
  const grabs = chores.filter((c) => c.upForGrabs)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Chores today</TileTitle>
      {withChores.length === 0 && grabs.length === 0 ? (
        <Placeholder>No chores today</Placeholder>
      ) : (
        // every chore renders; the tile scrolls, so a small tile still reaches
        // them all and a big one shows them without scrolling
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {withChores.map((p) => {
            const mine = chores.filter((c) => !c.upForGrabs && c.personId === p.id)
            const done = mine.filter((c) => c.completed).length
            return (
              <div key={p.id} className="flex flex-col gap-1">
                <div className="flex items-center gap-2 px-1.5">
                  <Avatar person={p} className="h-6 w-6 shrink-0 rounded-full text-[10px]" />
                  <span className="min-w-0 flex-1 truncate text-sm font-extrabold">{p.name}</span>
                  <span className="shrink-0 text-xs font-extrabold text-ink-soft">
                    {done === mine.length ? (
                      <CheckIcon size={14} className="text-[#46A758]" />
                    ) : (
                      `${done}/${mine.length}`
                    )}
                  </span>
                </div>
                {mine.map((c) => (
                  <HomeChoreRow key={c.choreId} chore={c} date={date} color={p.color} compact={compact} />
                ))}
              </div>
            )
          })}
          {grabs.length > 0 && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5 px-1.5 text-sm font-extrabold text-[#8E4EC6]">
                Up for grabs
              </div>
              {grabs.map((c) => (
                <HomeChoreRow key={c.choreId} chore={c} date={date} color="#8E4EC6" compact={compact} />
              ))}
            </div>
          )}
        </div>
      )}
      <ChoreCelebration celebration={celebration} />
    </div>
  )
}

export function StarBalancesTile({ compact }: TileProps) {
  const { data: people = [] } = usePeople()
  const { data: balances = [] } = useBalances()
  const kids = people.filter((p) => p.role === 'child')
  const shown = kids.length > 0 ? kids : people
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Stars</TileTitle>
      {shown.length === 0 ? (
        <Placeholder>Add family members in Settings</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5 overflow-hidden">
          {shown.map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <Avatar person={p} className="h-7 w-7 shrink-0 rounded-full text-[10px]" />
              {!compact && <span className="min-w-0 flex-1 truncate text-sm font-bold">{p.name}</span>}
              <span className={`font-extrabold text-ember-deep ${compact ? 'ml-auto text-sm' : 'text-base'}`}>
                ★ {balances.find((b) => b.personId === p.id)?.balance ?? 0}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function RemindersTile({ compact }: TileProps) {
  const today = useToday()
  const { data: settings } = useSettings()
  const { data: upcoming = [] } = useUpcomingReminders(7)
  const timeFormat = settings?.timeFormat ?? '12h'
  const shown = upcoming.slice(0, compact ? 3 : 6)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Reminders</TileTitle>
      {shown.length === 0 ? (
        <Placeholder>Nothing coming up</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          {shown.map((r) => {
            const when = local(r.dueAt)
            return (
              <div key={`${r.reminderId}-${r.occurrenceStart}`} className="flex items-center gap-2">
                <span className="shrink-0 text-sm font-extrabold text-ember-deep">
                  {formatTime(r.dueAt, timeFormat)}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-bold">{r.title}</span>
                {!compact && (
                  <span className="shrink-0 text-xs font-bold text-ink-faint">
                    {when.toISODate() === today ? '' : when.toFormat('ccc')}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function ListTile({ tile, compact }: TileProps) {
  const { data: lists = [] } = useLists()
  const list = lists.find((l) => l.id === tile.config?.listId)
  if (!list) return <Placeholder>List not found — re-add this tile</Placeholder>
  const unchecked = list.items.filter((i) => !i.checked)
  const maxItems = compact ? 4 : 8
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="mb-1.5 flex shrink-0 items-center gap-1.5">
        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: list.color }} />
        <span className="truncate text-xs font-extrabold tracking-wide text-ink-faint uppercase">{list.name}</span>
      </div>
      {unchecked.length === 0 ? (
        <Placeholder>All done!</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-col gap-1 overflow-hidden">
          {unchecked.slice(0, maxItems).map((item) => (
            <span key={item.id} className="flex items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full border-2" style={{ borderColor: list.color }} />
              <span className={`truncate font-bold ${compact ? 'text-sm' : 'text-base'}`}>{item.text}</span>
            </span>
          ))}
          {unchecked.length > maxItems && (
            <span className="text-xs font-extrabold text-ink-faint">+{unchecked.length - maxItems} more</span>
          )}
        </div>
      )}
    </div>
  )
}

export function MealsTile({ compact }: TileProps) {
  const today = useToday()
  const { data: meals = [] } = useMeals(today, today)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Meals today</TileTitle>
      {meals.length === 0 ? (
        <Placeholder>No meals planned</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5 overflow-hidden">
          {meals.map((m) => (
            <span key={m.slot} className="flex items-center gap-2">
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white"
                style={{ backgroundColor: SLOT_META[m.slot].color }}
              >
                {SLOT_META[m.slot].letter}
              </span>
              <span className={`truncate font-bold ${compact ? 'text-sm' : 'text-base'}`}>{m.text}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function ClockTile({ compact }: TileProps) {
  const { data: settings } = useSettings()
  const [now, setNow] = useState(() => DateTime.now().setZone(ZONE))
  useEffect(() => {
    const t = setInterval(() => setNow(DateTime.now().setZone(ZONE)), 10_000)
    return () => clearInterval(t)
  }, [])
  const timeFormat = settings?.timeFormat ?? '12h'
  return (
    <div className="flex h-full flex-col items-center justify-center overflow-hidden">
      <span className={`font-display leading-none ${compact ? 'text-4xl' : 'text-5xl'}`}>
        {timeFormat === '24h' ? now.toFormat('HH:mm') : now.toFormat('h:mm')}
      </span>
      <span className="mt-1 text-sm font-bold text-ink-soft">{now.toFormat('ccc, LLL d')}</span>
    </div>
  )
}

export function NewsTile({ tile, compact }: TileProps) {
  const preset = tile.config?.feedId ? presetById(tile.config.feedId) : undefined
  const { data: feed, isError } = useQuery({
    queryKey: ['rss', tile.config?.feedId],
    queryFn: () => ipcInvoke('rss:getFeed', { feedId: tile.config!.feedId! }),
    enabled: !!preset,
    refetchInterval: 15 * 60_000,
    retry: 2
  })
  if (!preset) return <Placeholder>Feed not found — re-add this tile</Placeholder>

  const maxItems = compact ? 3 : Math.max(3, tile.h * 2 - 1)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>{preset.label}</TileTitle>
      {isError && !feed ? (
        <Placeholder>Couldn't load headlines — will retry</Placeholder>
      ) : !feed ? (
        <Placeholder>Loading headlines…</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden">
          {feed.items.slice(0, maxItems).map((item, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-ember" />
              <span className="min-w-0 flex-1">
                <span
                  className={`block overflow-hidden font-bold text-ellipsis ${compact ? 'text-xs whitespace-nowrap' : 'line-clamp-2 text-sm'}`}
                >
                  {item.title}
                </span>
                {item.publishedAt && !compact && (
                  <span className="block text-[11px] font-bold text-ink-faint">
                    {DateTime.fromISO(item.publishedAt).toRelative()}
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const TIMER_PRESETS_SEC = [60, 180, 300, 600, 900]

export function TimerTile({ compact }: TileProps) {
  const timers = useTimers((s) => s.timers)
  const add = useTimers((s) => s.add)
  const cancel = useTimers((s) => s.cancel)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])

  const anyRinging = timers.some((t) => now >= t.endsAt)
  useEffect(() => {
    if (!anyRinging) return
    startAlarm()
    return () => stopAlarm()
  }, [anyRinging])

  const preset = (sec: number): string => (sec >= 60 ? `${sec / 60}m` : `${sec}s`)

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Timers</TileTitle>

      <div className="mb-2 flex shrink-0 flex-wrap gap-1.5">
        {TIMER_PRESETS_SEC.map((sec) => (
          <button
            key={sec}
            type="button"
            aria-label={`Start a ${preset(sec)} timer`}
            onClick={() => add(sec)}
            className="pressable rounded-lg bg-paper-deep px-2.5 py-1 text-sm font-extrabold text-ink-soft"
          >
            {preset(sec)}
          </button>
        ))}
      </div>

      {timers.length === 0 ? (
        <div className="flex flex-1 items-center justify-center px-2 text-center text-sm font-bold text-ink-faint">
          Tap a preset, or say “set a timer for 5 minutes”
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
          {timers.map((t) => {
            const remaining = Math.max(0, Math.ceil((t.endsAt - now) / 1000))
            const ringing = remaining <= 0
            const pct = Math.min(100, Math.max(0, (1 - remaining / t.durationSec) * 100))
            return (
              <div
                key={t.id}
                className={`flex shrink-0 items-center gap-2 rounded-xl px-2.5 py-1.5 ${
                  ringing ? 'animate-pulse bg-ember text-white' : 'bg-paper-deep/60'
                }`}
              >
                <span className="min-w-0 flex-1">
                  {t.label && (
                    <span className={`block truncate text-xs font-extrabold ${ringing ? 'text-white/90' : 'text-ink-faint'}`}>
                      {t.label}
                    </span>
                  )}
                  <span className={`block font-display tabular-nums ${compact ? 'text-xl' : 'text-2xl'} leading-none`}>
                    {ringing ? 'Done!' : formatDuration(remaining)}
                  </span>
                  {!ringing && !compact && (
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-paper-deep">
                      <span className="block h-full rounded-full bg-ember transition-all" style={{ width: `${pct}%` }} />
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  aria-label={ringing ? `Dismiss ${t.label ?? 'timer'}` : `Cancel ${t.label ?? 'timer'}`}
                  onClick={() => cancel(t.id)}
                  className={`pressable flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${
                    ringing ? 'bg-white/25 text-white' : 'text-ink-faint hover:bg-paper-deep'
                  }`}
                >
                  ✕
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function BirdNetTile({ tile, compact }: TileProps) {
  const url = tile.config?.birdnetUrl
  const covered = useKioskState((s) => s.covered)
  const { data, isError } = useQuery({
    queryKey: ['birdnet', url],
    queryFn: () => ipcInvoke('birdnet:getDetections', { url: url! }),
    enabled: !!url && !covered,
    refetchInterval: 20_000
  })

  if (!url) return <Placeholder>Add your BirdNET-Go URL — re-add this tile</Placeholder>

  const maxItems = compact ? 3 : Math.max(2, tile.h * 2 - 1)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Birds</TileTitle>
      {isError && !data ? (
        <Placeholder>Couldn&apos;t reach BirdNET — will retry</Placeholder>
      ) : !data ? (
        <Placeholder>Loading detections…</Placeholder>
      ) : data.detections.length === 0 ? (
        <Placeholder>No detections yet</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden">
          {data.detections.slice(0, maxItems).map((det) => (
            <div key={`${det.id}-${det.timestamp}`} className="flex min-w-0 items-center gap-2">
              {det.image && (
                <img
                  src={det.image}
                  alt=""
                  loading="lazy"
                  onError={(e) => (e.currentTarget.style.display = 'none')}
                  className={`shrink-0 rounded-lg object-cover ${compact ? 'h-7 w-7' : 'h-9 w-9'}`}
                />
              )}
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-bold ${compact ? 'text-sm' : 'text-base'}`}>
                  {det.commonName}
                </span>
                <span className="block text-[11px] font-bold text-ink-faint">
                  {Math.round(det.confidence * 100)}% · {DateTime.fromISO(det.timestamp).toRelative()}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const CAMERA_RETRY_MS = 10_000
/** auto mode polls Protect this often, looking back over this window each time */
const MOTION_POLL_MS = 15_000
const MOTION_LOOKBACK_MIN = 30

interface SeenMotion {
  at: string
  type: string
}

export function CameraTile({ tile }: TileProps) {
  const auto = tile.config?.cameraMode === 'auto'
  const fixedCameraId = tile.config?.cameraId ?? null
  const { data: cameras, isPending: camerasLoading } = useQuery({
    queryKey: ['cameras'],
    queryFn: () => ipcInvoke('camera:list', undefined)
  })
  // auto mode: follow whichever imported UniFi camera saw the newest event
  const { data: motion } = useQuery({
    queryKey: ['unifiRecentMotion'],
    queryFn: () => ipcInvoke('unifi:recentMotion', { withinMinutes: MOTION_LOOKBACK_MIN }),
    enabled: auto,
    refetchInterval: MOTION_POLL_MS
  })
  // events age out of the lookback window, so remember the newest seen per
  // camera: the tile keeps showing the last camera that moved until another moves
  const [seenMotion, setSeenMotion] = useState<Record<string, SeenMotion>>({})
  useEffect(() => {
    if (!motion) return
    setSeenMotion((prev) => {
      let changed = false
      const next = { ...prev }
      for (const e of motion.events) {
        const seen = next[e.cameraId]
        if (!seen || e.at > seen.at) {
          next[e.cameraId] = { at: e.at, type: e.type }
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [motion])
  const autoBest = useMemo(() => {
    let best: ({ id: string } & SeenMotion) | null = null
    for (const [id, seen] of Object.entries(seenMotion)) {
      // a deleted camera can still be remembered; it cannot be played
      if (!(cameras ?? []).some((c) => c.id === id)) continue
      if (!best || seen.at > best.at) best = { id, ...seen }
    }
    return best
  }, [seenMotion, cameras])
  const cameraId = auto ? (autoBest?.id ?? null) : fixedCameraId
  const camera = (cameras ?? []).find((c) => c.id === cameraId)
  // depend on stable scalars, not the array entry — unrelated cache refreshes
  // must not tear down a live stream
  const cameraFound = camera !== undefined && !camera.needsUrl
  const covered = useKioskState((s) => s.covered)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState<'connecting' | 'live' | 'error'>('connecting')
  const [retryKey, setRetryKey] = useState(0)
  // why it failed, from the main process: ffmpeg knows, the tile did not
  const { data: cameraStatus = [] } = useQuery({
    queryKey: ['cameraStatus'],
    queryFn: () => ipcInvoke('camera:status', undefined),
    enabled: status === 'error',
    refetchInterval: 8000
  })
  const reason = cameraStatus.find((s) => s.cameraId === cameraId)?.message

  useEffect(() => {
    const video = videoRef.current
    if (!cameraId || !cameraFound || !video || covered) return
    if (!mpegts.isSupported()) {
      setStatus('error')
      return
    }
    let player: mpegts.Player | null = null
    let stopped = false
    let sessionId: string | null = null
    let wentLive = false
    let retryTimer: number | undefined
    setStatus('connecting')

    const fail = (): void => {
      if (stopped || retryTimer !== undefined) return
      setStatus('error')
      retryTimer = window.setTimeout(() => setRetryKey((k) => k + 1), CAMERA_RETRY_MS)
    }
    // a stream that never produces media within 15s is dead — retry
    const watchdog = window.setTimeout(() => {
      if (!wentLive) fail()
    }, 15_000)
    // the <video> element rendering frames is the ground truth for liveness:
    // some streams (e.g. UniFi Protect) play fine without mpegts.js ever
    // emitting MEDIA_INFO, and the watchdog must not kill those
    const goLive = (): void => {
      if (stopped) return
      wentLive = true
      setStatus('live')
    }
    video.addEventListener('playing', goLive)

    ipcInvoke('camera:start', { cameraId })
      .then((res) => {
        if (stopped) {
          void ipcInvoke('camera:stop', { sessionId: res.sessionId })
          return
        }
        sessionId = res.sessionId
        player = mpegts.createPlayer(
          { type: 'mpegts', isLive: true, url: res.wsUrl },
          { enableStashBuffer: false, liveBufferLatencyChasing: true, autoCleanupSourceBuffer: true }
        )
        player.attachMediaElement(video)
        player.on(mpegts.Events.ERROR, fail)
        player.on(mpegts.Events.MEDIA_INFO, goLive)
        player.load()
        void player.play()?.catch(() => undefined)
      })
      .catch(fail)

    return () => {
      stopped = true
      video.removeEventListener('playing', goLive)
      window.clearTimeout(watchdog)
      if (retryTimer) window.clearTimeout(retryTimer)
      try {
        player?.destroy()
      } catch {
        // already torn down
      }
      if (sessionId) void ipcInvoke('camera:stop', { sessionId })
    }
  }, [cameraId, cameraFound, covered, retryKey])

  if (camerasLoading) return <Placeholder>Connecting…</Placeholder>
  if (auto && motion && !motion.configured) {
    return <Placeholder>Connect UniFi Protect in Settings — this tile follows the camera that moved last</Placeholder>
  }
  if (!cameraId) {
    return auto ? (
      <Placeholder>Watching for motion — switches to whichever camera moved last</Placeholder>
    ) : (
      <Placeholder>Connecting…</Placeholder>
    )
  }
  if (!camera) return <Placeholder>Camera not found — re-add this tile</Placeholder>
  if (camera.needsUrl) {
    return <Placeholder>Saved camera address can't be read — remove the camera and add it again</Placeholder>
  }

  return (
    <div className="relative -m-4 h-[calc(100%+2rem)] overflow-hidden bg-black/90">
      <video ref={videoRef} muted autoPlay playsInline className="h-full w-full object-cover" />
      <span className="absolute top-2 left-2 rounded-full bg-black/55 px-2.5 py-1 text-xs font-extrabold text-white/90">
        {camera.name}
        {auto && autoBest && (
          <span className="ml-1.5 font-bold text-white/70">
            · {autoBest.type} {DateTime.fromISO(autoBest.at).toRelative()}
          </span>
        )}
        {status === 'live' && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-[#e5484d] align-middle" />}
      </span>
      {status !== 'live' && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-3 text-center text-sm font-bold text-white/70">
          <span>{status === 'connecting' ? 'Connecting…' : 'Camera unavailable — retrying'}</span>
          {status === 'error' && reason && (
            <span className="line-clamp-2 text-[11px] font-semibold text-white/55">{reason}</span>
          )}
        </span>
      )}
    </div>
  )
}

export function PhotoTile({ tile }: TileProps) {
  const { data: photos = [] } = useQuery({
    queryKey: ['screensaverPhotos'],
    queryFn: () => ipcInvoke('screensaver:listMedia', undefined),
    staleTime: 60_000
  })
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (photos.length < 2) return
    const t = setInterval(() => setIndex((i) => (i + 1) % photos.length), 30_000)
    return () => clearInterval(t)
  }, [photos.length])
  // a home tile is a still: videos belong in the screensaver, where nobody is
  // trying to read a calendar next to them
  const stills = photos.filter((p) => p.kind === 'photo')
  if (stills.length === 0) return <Placeholder>Pick a photo folder in Settings → General</Placeholder>
  const current = stills[(index + tile.id.length) % stills.length]
  return (
    <div className="-m-4 h-[calc(100%+2rem)] overflow-hidden">
      <img
        key={current.url}
        src={current.url}
        alt={current.caption ?? ''}
        className="h-full w-full object-cover"
        style={{ animation: 'fade-in 1s ease backwards' }}
      />
    </div>
  )
}


/** Days-until the next occurrence of MM-DD, read from the given date. */
function daysUntilBirthday(mmdd: string, todayIso: string): number {
  const [m, d] = mmdd.split('-').map(Number)
  const today = DateTime.fromISO(todayIso, { zone: ZONE })
  let next = today.set({ month: m, day: d })
  if (next.startOf('day') < today.startOf('day')) next = next.plus({ years: 1 })
  return Math.round(next.startOf('day').diff(today.startOf('day'), 'days').days)
}

export function BirthdaysTile({ compact }: TileProps) {
  const { data: people = [] } = usePeople()
  const today = useToday()
  const withBirthdays = people
    .filter((p) => p.birthday)
    .map((p) => ({ person: p, days: daysUntilBirthday(p.birthday!, today) }))
    .sort((a, b) => a.days - b.days)
    .slice(0, compact ? 3 : 6)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Birthdays</TileTitle>
      {withBirthdays.length === 0 ? (
        <Placeholder>Add birthdays in Settings → Family</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5 overflow-hidden">
          {withBirthdays.map(({ person, days }) => {
            const isToday = person.birthday === today.slice(5)
            const turning = person.birthYear ? Number(today.slice(0, 4)) - person.birthYear : null
            return (
              <div key={person.id} className="flex items-center gap-2">
                <Avatar person={person} className="h-8 w-8 shrink-0 rounded-full text-[10px]" />
                <span className="min-w-0 flex-1 truncate text-sm font-bold">{person.name}</span>
                <span
                  className={`shrink-0 text-sm font-extrabold ${isToday ? 'text-ember' : 'text-ink-soft'}`}
                >
                  {isToday
                    ? `🎉${turning ? ` turns ${turning}` : ' today'}!`
                    : days === 1
                      ? 'tomorrow'
                      : `${days}d`}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}


export function WhiteboardTile({ compact }: TileProps) {
  const [open, setOpen] = useState(false)
  const strokes = useWhiteboard((st) => st.strokes)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Whiteboard</TileTitle>
      <button type="button" onClick={() => setOpen(true)} className="relative min-h-0 flex-1 text-left">
        <WhiteboardCanvas interactive={false} pen={{ tool: 'pen', color: PEN_COLORS[0], size: PEN_SIZES[1] }} />
        {strokes.length === 0 && (
          <span className="absolute inset-0 flex items-center justify-center gap-2 text-base font-bold text-ink-faint">
            <span aria-hidden className="text-2xl">🖍️</span>
            {compact ? '' : 'Tap to draw'}
          </span>
        )}
      </button>
      <WhiteboardSheet open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

export function WallNoteTile({ compact }: TileProps) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const note = useQuery({
    queryKey: ['wallnote'],
    queryFn: () => ipcInvoke('wallnote:get', undefined),
    staleTime: 60_000
  })
  // live updates when someone edits from the phone
  useEffect(() => {
    return window.osl.on('push:wallnoteChanged', () => {
      void queryClient.invalidateQueries({ queryKey: ['wallnote'] })
    })
  }, [queryClient])
  const save = (): void => {
    void ipcInvoke('wallnote:set', { text: draft }).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['wallnote'] })
      setEditing(false)
    })
  }
  const text = note.data?.text ?? ''
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Note</TileTitle>
      {editing ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="min-h-0 flex-1 w-full resize-none rounded-xl border border-line bg-paper p-2 text-sm font-semibold outline-none focus:border-ember"
            placeholder="Where are the keys?"
          />
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditing(false)} className="pressable rounded-xl bg-paper-deep px-3 py-2 text-sm font-extrabold text-ink-soft">
              Cancel
            </button>
            <button type="button" onClick={save} className="pressable flex-1 rounded-xl bg-ember px-3 py-2 text-sm font-extrabold text-white">
              Save
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft(text)
            setEditing(true)
          }}
          className="pressable min-h-0 flex-1 overflow-hidden text-left"
        >
          {text ? (
            <p className={`whitespace-pre-wrap font-semibold text-ink-soft ${compact ? 'text-sm line-clamp-4' : 'text-base line-clamp-6'}`}>{text}</p>
          ) : (
            <p className="text-sm font-semibold text-ink-faint">Tap to write a note…</p>
          )}
        </button>
      )}
    </div>
  )
}

/** The rewards the stars buy, cheapest first — the shelf a child reads. */
export function RewardsTile({ compact }: TileProps) {
  const { data: rewards = [] } = useRewards()
  const shown = rewards.slice(0, compact ? 3 : 6)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Rewards</TileTitle>
      {shown.length === 0 ? (
        <Placeholder>No rewards yet</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          {shown.map((reward) => (
            <div key={reward.id} className="flex items-center gap-2">
              {reward.icon && (
                <span aria-hidden className="shrink-0 text-lg leading-none">
                  {reward.icon}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate text-sm font-bold">{reward.title}</span>
              <span className="shrink-0 text-sm font-extrabold text-ember-deep">★ {reward.costStars}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** The shopping list, unchecked first — what someone has to go and buy. */
export function GroceriesTile({ compact }: TileProps) {
  const { data: state } = useGroceries()
  const open = (state?.shopping ?? []).filter((i) => !i.checked)
  const shown = open.slice(0, compact ? 4 : 8)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>{open.length > 0 ? `Groceries · ${open.length}` : 'Groceries'}</TileTitle>
      {shown.length === 0 ? (
        <Placeholder>Nothing on the list</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
          {shown.map((item) => (
            <div key={item.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm font-bold">{item.name}</span>
              {item.quantity > 1 && (
                <span className="shrink-0 text-xs font-bold text-ink-faint">×{item.quantity}</span>
              )}
            </div>
          ))}
          {open.length > shown.length && (
            <span className="text-xs font-bold text-ink-faint">+{open.length - shown.length} more</span>
          )}
        </div>
      )}
    </div>
  )
}

/** Everything still open today, whoever it belongs to. */
export function TasksTile({ compact }: TileProps) {
  const today = useToday()
  const { data: tasks = [] } = useChoresTasks(today)
  const open = tasks.filter((t) => !t.completedToday)
  const shown = open.slice(0, compact ? 3 : 6)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>{open.length > 0 ? `Chores left · ${open.length}` : 'Chores left'}</TileTitle>
      {shown.length === 0 ? (
        <Placeholder>All done today 🎉</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
          {shown.map((task) => (
            <div key={task.choreId} className="flex items-center gap-2">
              {task.icon && (
                <span aria-hidden className="shrink-0 text-base leading-none">
                  {task.icon}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate text-sm font-bold">{task.title}</span>
              {task.overdue && (
                <span className="shrink-0 text-xs font-extrabold text-ember-deep">overdue</span>
              )}
            </div>
          ))}
          {open.length > shown.length && (
            <span className="text-xs font-bold text-ink-faint">+{open.length - shown.length} more</span>
          )}
        </div>
      )}
    </div>
  )
}

/** The ask tile: opens the assistant screen, which answers from the configured
 * AI endpoint (a Hermes agent server among others). */
export function AssistantTile({ compact }: TileProps) {
  const status = useQuery({
    queryKey: ['aiStatus'],
    queryFn: () => ipcInvoke('ai:getStatus', undefined),
    staleTime: 60_000
  })
  if (status.data && !status.data.configured) {
    return <Placeholder>Set up the AI endpoint in Settings → AI to ask questions here</Placeholder>
  }
  return (
    <div className="flex h-full flex-col">
      <TileTitle>Ask the assistant</TileTitle>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 text-center">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-8 w-8 text-ink-soft" aria-hidden>
          <path d="M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8Z" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {!compact && (
          <span className="text-sm font-bold text-ink-faint">Chores, stars, meals — tap to ask</span>
        )}
      </div>
    </div>
  )
}
