import { useState } from 'react'
import { DateTime } from 'luxon'
import type { DueReminderDto, ReminderDto, RecurrenceInput } from '@shared/types'
import { describeRecurrence } from '@shared/recurrence/build'
import {
  useDueReminders,
  usePeople,
  useReminderMutations,
  useReminders,
  useSettings,
  useUpcomingReminders
} from '../../api/hooks'
import { ZONE } from '../../stores/uiStore'
import { useToasts } from '../../stores/toastStore'
import { Avatar } from '../../components/Avatar'
import { DateField, TimeField } from '../../components/DateTimePickers'
import { OskInput } from '../../components/Osk'
import { BigButton, Dialog, FieldLabel, SegmentedControl } from '../../components/ui'
import { CheckIcon, PlusIcon, RepeatIcon, TrashIcon } from '../../components/icons'
import { textOn } from '../../lib/format'

type ScheduleKind = 'once' | 'daily' | 'weekly'

const WEEKDAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

function scheduleOf(recurrence: RecurrenceInput | null): ScheduleKind {
  if (!recurrence) return 'once'
  return recurrence.freq === 'weekly' ? 'weekly' : 'daily'
}

function parseClock(atTime: string): number {
  const [h, m] = atTime.split(':').map(Number)
  return h * 60 + m
}

function clockOf(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function formatClock(atTime: string, timeFormat: '12h' | '24h'): string {
  const d = DateTime.fromISO(`2000-01-01T${atTime}`, { zone: ZONE })
  return timeFormat === '24h' ? d.toFormat('HH:mm') : d.toFormat('h:mm a').toLowerCase()
}

/** "Today", "Tomorrow", or a short date — for the next occurrence of a reminder. */
function dayLabel(isoUtc: string): string {
  const when = DateTime.fromISO(isoUtc, { zone: 'utc' }).setZone(ZONE)
  const today = DateTime.now().setZone(ZONE)
  if (when.hasSame(today, 'day')) return 'Today'
  if (when.hasSame(today.plus({ days: 1 }), 'day')) return 'Tomorrow'
  return when.toFormat('ccc, LLL d')
}

export function RemindersView() {
  const { data: settings } = useSettings()
  const { data: people = [] } = usePeople()
  const { data: reminders = [] } = useReminders()
  const { data: due = [] } = useDueReminders()
  const { data: upcoming = [] } = useUpcomingReminders(7)
  const mutations = useReminderMutations()
  const pushToast = useToasts((s) => s.push)

  const timeFormat = settings?.timeFormat ?? '12h'
  const weekStartsOn = settings?.weekStartsOn ?? 0

  const [editing, setEditing] = useState<ReminderDto | 'new' | null>(null)
  const [title, setTitle] = useState('')
  const [personId, setPersonId] = useState<string | null>(null)
  const [anchorDate, setAnchorDate] = useState(DateTime.now().setZone(ZONE).toISODate()!)
  const [minutes, setMinutes] = useState(9 * 60)
  const [schedule, setSchedule] = useState<ScheduleKind>('once')
  const [weekdays, setWeekdays] = useState<number[]>([])

  const personOf = (id: string | null): (typeof people)[number] | undefined =>
    id ? people.find((p) => p.id === id) : undefined
  const nextOf = (reminderId: string): DueReminderDto | undefined =>
    upcoming.find((u) => u.reminderId === reminderId)

  const openEditor = (reminder: ReminderDto | 'new'): void => {
    setEditing(reminder)
    if (reminder === 'new') {
      setTitle('')
      setPersonId(null)
      setAnchorDate(DateTime.now().setZone(ZONE).toISODate()!)
      setMinutes(9 * 60)
      setSchedule('once')
      setWeekdays([])
      return
    }
    setTitle(reminder.title)
    setPersonId(reminder.personId)
    setAnchorDate(reminder.anchorDate)
    setMinutes(parseClock(reminder.atTime))
    setSchedule(scheduleOf(reminder.recurrence))
    setWeekdays(reminder.recurrence?.byWeekdays ?? [])
  }

  const save = (): void => {
    if (!title.trim()) return
    const recurrence: RecurrenceInput | null =
      schedule === 'once'
        ? null
        : schedule === 'daily'
          ? { freq: 'daily' }
          : { freq: 'weekly', byWeekdays: weekdays.length > 0 ? weekdays : [0] }
    const common = { title: title.trim(), personId, anchorDate, atTime: clockOf(minutes), recurrence }
    if (editing === 'new') mutations.create.mutate(common)
    else if (editing) mutations.update.mutate({ id: editing.id, ...common })
    setEditing(null)
  }

  const answer = (item: DueReminderDto, status: 'done' | 'dismissed' | 'snoozed'): void => {
    mutations.ack.mutate(
      { reminderId: item.reminderId, occurrenceStart: item.occurrenceStart, status, snoozeMinutes: 10 },
      { onSuccess: () => status === 'snoozed' && pushToast(`Snoozed ${item.title} for 10 minutes`) }
    )
  }

  return (
    <div className="flex h-full flex-col px-6 pb-6">
      <div className="animate-rise mb-4 flex items-end gap-4">
        <div className="flex-1">
          <div className="font-display text-4xl">Reminders</div>
          <div className="text-base font-semibold text-ink-soft">
            {reminders.length === 0
              ? 'Nothing set yet'
              : `${reminders.length} ${reminders.length === 1 ? 'reminder' : 'reminders'}`}
          </div>
        </div>
        <BigButton onClick={() => openEditor('new')}>
          <span className="flex items-center gap-2">
            <PlusIcon className="h-5 w-5" /> New reminder
          </span>
        </BigButton>
      </div>

      <div className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
        {due.length > 0 && (
          <section className="animate-rise mb-6">
            <h2 className="mb-2 text-sm font-extrabold tracking-wide text-ember-deep uppercase">Due now</h2>
            <div className="flex flex-col gap-2">
              {due.map((item) => (
                <div
                  key={`${item.reminderId}-${item.occurrenceStart}`}
                  className="flex items-center gap-3 rounded-2xl border-2 border-ember-soft bg-ember-soft/20 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xl font-bold">{item.title}</div>
                    <div className="text-sm font-semibold text-ink-soft">
                      {formatClock(
                        DateTime.fromISO(item.dueAt, { zone: 'utc' }).setZone(ZONE).toFormat('HH:mm'),
                        timeFormat
                      )}
                      {item.snoozed && ' · snoozed'}
                      {personOf(item.personId) && ` · ${personOf(item.personId)!.name}`}
                    </div>
                  </div>
                  <BigButton variant="ghost" onClick={() => answer(item, 'snoozed')}>
                    Snooze 10m
                  </BigButton>
                  <BigButton onClick={() => answer(item, 'done')}>Done</BigButton>
                </div>
              ))}
            </div>
          </section>
        )}

        {reminders.length === 0 ? (
          <div className="animate-rise mt-16 flex flex-col items-center gap-4 text-center">
            <div className="font-display text-3xl text-ink-faint">No reminders</div>
            <p className="max-w-md text-base font-semibold text-ink-soft">
              A reminder rings the display at a time you choose — “take out the bins at 7pm”, every Monday if you
              like.
            </p>
            <BigButton variant="ghost" onClick={() => openEditor('new')}>
              Add the first one
            </BigButton>
          </div>
        ) : (
          <section className="flex flex-col gap-2">
            {reminders.map((reminder) => {
              const person = personOf(reminder.personId)
              const next = nextOf(reminder.id)
              return (
                <button
                  key={reminder.id}
                  type="button"
                  onClick={() => openEditor(reminder)}
                  className={`pressable flex min-h-16 items-center gap-3 rounded-2xl bg-card p-3 text-left shadow-card ${
                    reminder.active ? '' : 'opacity-50'
                  }`}
                >
                  <div className="w-20 shrink-0 font-display text-2xl">
                    {formatClock(reminder.atTime, timeFormat)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xl font-bold">{reminder.title}</div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
                      {reminder.recurrence ? (
                        <span className="flex items-center gap-1">
                          <RepeatIcon className="h-4 w-4" />
                          {describeRecurrence(reminder.recurrence)}
                        </span>
                      ) : (
                        <span>One time</span>
                      )}
                      {next && <span>· next {dayLabel(next.dueAt)}</span>}
                      {!reminder.active && <span>· paused</span>}
                    </div>
                  </div>
                  {person ? (
                    <span
                      className="flex items-center gap-2 rounded-full py-1 pr-3.5 pl-1 text-sm font-bold"
                      style={{ backgroundColor: `${person.color}22`, color: textOn(person.color) }}
                    >
                      <Avatar person={person} className="h-8 w-8 rounded-full" textClassName="text-xs" />
                      {person.name}
                    </span>
                  ) : (
                    <span className="rounded-full bg-paper-deep px-3 py-1 text-sm font-bold text-ink-soft">
                      Family
                    </span>
                  )}
                </button>
              )
            })}
          </section>
        )}
      </div>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'New reminder' : 'Edit reminder'}
      >
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>What</FieldLabel>
            <OskInput value={title} onChange={setTitle} placeholder="Take out the bins" autoFocus />
          </div>

          <div>
            <FieldLabel>Who</FieldLabel>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPersonId(null)}
                className={`pressable rounded-full px-4 py-2 text-base font-bold ${
                  personId === null ? 'bg-ink text-paper' : 'bg-paper-deep text-ink-soft'
                }`}
              >
                Family
              </button>
              {people.map((p) => {
                const on = personId === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPersonId(p.id)}
                    className={`pressable flex items-center gap-2 rounded-full py-1 pr-3.5 pl-1 text-base font-bold ${
                      on ? 'shadow-card' : 'bg-paper-deep text-ink-soft'
                    }`}
                    style={on ? { backgroundColor: p.color, color: textOn(p.color) } : undefined}
                  >
                    <Avatar person={p} className="h-8 w-8 rounded-full" textClassName="text-xs" />
                    {p.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <DateField label="Starting" value={anchorDate} onChange={setAnchorDate} weekStartsOn={weekStartsOn as 0 | 1} />
            <TimeField label="At" minutes={minutes} onChange={setMinutes} timeFormat={timeFormat} />
          </div>

          <div>
            <FieldLabel>Repeat</FieldLabel>
            <SegmentedControl<ScheduleKind>
              value={schedule}
              onChange={setSchedule}
              options={[
                { value: 'once', label: 'Once' },
                { value: 'daily', label: 'Daily' },
                { value: 'weekly', label: 'Weekly' }
              ]}
            />
            {schedule === 'weekly' && (
              <div className="mt-3 flex gap-1">
                {WEEKDAY_LABELS.map((label, i) => {
                  const on = weekdays.includes(i)
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        const next = on ? weekdays.filter((d) => d !== i) : [...weekdays, i]
                        setWeekdays(next.length > 0 ? next : [i])
                      }}
                      className={`pressable h-11 flex-1 rounded-xl text-base font-bold ${
                        on ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                      }`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="mt-2 flex items-center gap-3">
            <BigButton onClick={save} disabled={!title.trim()}>
              <span className="flex items-center gap-2">
                <CheckIcon className="h-5 w-5" /> Save
              </span>
            </BigButton>
            {editing && editing !== 'new' && (
              <>
                <BigButton
                  variant="ghost"
                  onClick={() =>
                    mutations.update.mutate({ id: editing.id, active: !editing.active }, { onSuccess: () => setEditing(null) })
                  }
                >
                  {editing.active ? 'Pause' : 'Resume'}
                </BigButton>
                <BigButton
                  variant="danger"
                  onClick={() => mutations.remove.mutate({ id: editing.id }, { onSuccess: () => setEditing(null) })}
                >
                  <span className="flex items-center gap-2">
                    <TrashIcon className="h-5 w-5" /> Delete
                  </span>
                </BigButton>
              </>
            )}
          </div>
        </div>
      </Dialog>
    </div>
  )
}
