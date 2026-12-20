import { useState } from 'react'
import type { CalendarDto } from '@shared/types'
import { CALENDAR_COLORS } from '@shared/types'
import { useCalendarMutations, useCalendars, usePeople, useSyncNow, useSyncStatus } from '../../api/hooks'
import { Card, EmptyNote, GhostButton, PrimaryButton, SectionLabel, TextInput, Toggle } from '../../components/ui'

const PROVIDER_LABEL: Record<CalendarDto['provider'], string> = {
  local: 'on this wall',
  ics: 'web link',
  caldav: 'CalDAV'
}

function ColorRow({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      {CALENDAR_COLORS.map((hex) => (
        <button
          key={hex}
          type="button"
          aria-label={`Colour ${hex}`}
          aria-pressed={hex === value}
          onClick={() => onChange(hex)}
          className={`h-10 w-10 rounded-full ${hex === value ? 'ring-4 ring-ink-faint' : ''}`}
          style={{ backgroundColor: hex }}
        />
      ))}
    </div>
  )
}

/** When a calendar last came back, in words short enough for a phone row. */
function since(iso: string | null): string {
  if (!iso) return 'never synced'
  const then = new Date(iso).getTime()
  const minutes = Math.round((Date.now() - then) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return `${Math.round(hours / 24)} d ago`
}

function CalendarRow({ calendar }: { calendar: CalendarDto }) {
  const calendars = useCalendarMutations()
  const { data: people } = usePeople()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(calendar.name)
  const [color, setColor] = useState(calendar.color)

  return (
    <div className="rounded-2xl bg-paper-deep/40 px-3 py-2">
      <div className="flex items-center gap-3">
        <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: calendar.color }} />
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(!open)}>
          <span className="block truncate text-base font-extrabold">{calendar.name}</span>
          <span className="block text-xs font-semibold text-ink-faint">
            {PROVIDER_LABEL[calendar.provider] ?? calendar.provider}
            {calendar.readOnly ? ' · read only' : ''}
            {calendar.visible ? '' : ' · hidden'}
          </span>
        </button>
        <Toggle
          checked={calendar.visible}
          onChange={(visible) => calendars.update.mutate({ id: calendar.id, visible })}
          label={`Show ${calendar.name}`}
        />
      </div>

      {open && (
        <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
          <div>
            <SectionLabel>Name</SectionLabel>
            <TextInput value={name} onChange={setName} placeholder="Calendar name" />
          </div>
          <div>
            <SectionLabel>Colour</SectionLabel>
            <ColorRow value={color} onChange={setColor} />
          </div>
          {calendar.provider === 'caldav' && (
            <div>
              <SectionLabel>Events go to</SectionLabel>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => calendars.setPerson.mutate({ calendarId: calendar.id, personId: null })}
                  className={`pressable min-h-10 rounded-full px-3 text-sm font-extrabold ${
                    calendar.personId === null ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                  }`}
                >
                  Nobody in particular
                </button>
                {(people ?? []).map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => calendars.setPerson.mutate({ calendarId: calendar.id, personId: person.id })}
                    className={`pressable min-h-10 rounded-full px-3 text-sm font-extrabold ${
                      calendar.personId === person.id ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                    }`}
                  >
                    {person.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <PrimaryButton
              disabled={calendars.update.isPending}
              onClick={() =>
                calendars.update.mutate(
                  { id: calendar.id, name: name.trim() || calendar.name, color },
                  { onSuccess: () => setOpen(false) }
                )
              }
            >
              Save
            </PrimaryButton>
            <GhostButton onClick={() => setOpen(false)}>Done</GhostButton>
            <GhostButton
              onClick={() => {
                if (window.confirm(`Remove "${calendar.name}" and its events from this wall? The feed itself is untouched.`))
                  calendars.remove.mutate({ id: calendar.id })
              }}
            >
              Remove
            </GhostButton>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * The calendars themselves, plus the one control the wall had and the phone did
 * not: **Sync now**. Without it a phone could add a feed and then had no way to
 * ask whether it worked or to read the error when it did not.
 */
export function CalendarsCard() {
  const { data: calendars } = useCalendars()
  const { data: status } = useSyncStatus()
  const mutations = useCalendarMutations()
  const syncNow = useSyncNow()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(CALENDAR_COLORS[5])

  const perCalendar = new Map((status?.calendars ?? []).map((c) => [c.id, c]))
  const state = syncNow.isPending || status?.state === 'syncing' ? 'syncing' : (status?.state ?? 'idle')
  const label =
    state === 'syncing'
      ? 'Syncing…'
      : state === 'error'
        ? (status?.lastError ?? 'Last sync failed')
        : `Up to date${status?.calendars.length ? ` · ${status.calendars.length} calendars` : ''}`

  return (
    <Card>
      <SectionLabel>Calendars</SectionLabel>

      <div className="mb-4 flex items-center gap-3 rounded-2xl bg-paper-deep/50 px-3 py-2">
        <span
          className={`h-3.5 w-3.5 shrink-0 rounded-full ${
            state === 'error' ? 'bg-ember' : state === 'syncing' ? 'bg-sun' : 'bg-[#46A758]'
          }`}
        />
        <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink-soft">{label}</span>
        <GhostButton onClick={() => syncNow.mutate(undefined)} disabled={state === 'syncing'}>
          Sync now
        </GhostButton>
      </div>

      {adding ? (
        <div className="rounded-2xl bg-paper-deep/60 p-3">
          <div className="flex flex-col gap-3">
            <div>
              <SectionLabel>Name</SectionLabel>
              <TextInput value={name} onChange={setName} placeholder="Scouts, Work, Birthdays…" autoFocus />
            </div>
            <div>
              <SectionLabel>Colour</SectionLabel>
              <ColorRow value={color} onChange={setColor} />
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <PrimaryButton
              disabled={mutations.create.isPending || !name.trim()}
              onClick={() =>
                mutations.create.mutate(
                  { name: name.trim(), color },
                  {
                    onSuccess: () => {
                      setName('')
                      setAdding(false)
                    }
                  }
                )
              }
            >
              Add
            </PrimaryButton>
            <GhostButton onClick={() => setAdding(false)}>Cancel</GhostButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {(calendars ?? []).map((calendar) => (
            <div key={calendar.id}>
              <CalendarRow calendar={calendar} />
              {perCalendar.get(calendar.id)?.syncError && (
                <p className="mt-1 text-xs font-bold text-ember-deep">
                  {perCalendar.get(calendar.id)?.syncError}
                </p>
              )}
              {perCalendar.get(calendar.id)?.lastSyncedAt && (
                <p className="mt-1 text-xs font-semibold text-ink-faint">
                  synced {since(perCalendar.get(calendar.id)?.lastSyncedAt ?? null)}
                </p>
              )}
            </div>
          ))}
          {(calendars ?? []).length === 0 && <EmptyNote>No calendars yet.</EmptyNote>}
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={() => setAdding(true)}>Add a calendar</GhostButton>
            <GhostButton
              disabled={mutations.addUsHolidays.isPending}
              onClick={() => mutations.addUsHolidays.mutate(undefined)}
            >
              Add US holidays
            </GhostButton>
          </div>
        </div>
      )}
    </Card>
  )
}
