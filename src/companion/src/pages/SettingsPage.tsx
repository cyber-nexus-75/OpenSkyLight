import { useState } from 'react'
import { DateTime } from 'luxon'
import type { AppSettings } from '@shared/types'
import { THEMES } from '@shared/themes'
import { VIEWS } from '@shared/views'
import { HOLIDAYS, dressingWindowLabel } from '@shared/decorations'
import { useSettings, useSettingsPatch } from '../api/hooks'
import { rpc } from '../api/client'
import { Card, ChipRow, GhostButton, PrimaryButton, SectionLabel, TextInput, TimeInput, Toggle } from '../components/ui'
import {
  AiCard,
  BackupCard,
  CaldavCard,
  CamerasCard,
  GoogleCard,
  IcsCard,
  UnifiCard,
  WebdavCard
} from './settings/Integrations'

/**
 * The kiosk's settings, from the sofa.
 *
 * Same surface as the display's own Settings sheet, minus what only makes sense
 * standing in front of it: the screensaver folder is a path on the kiosk's disk,
 * and an update install happens on the wall. Everything else writes straight
 * through — `settings:set` is a patch, so each control sends its own field and a
 * phone and the wall cannot clobber each other's edits.
 */
export function SettingsPage() {
  const { data: settings } = useSettings()
  const patch = useSettingsPatch()
  const [pin, setPin] = useState('')
  const [pinNote, setPinNote] = useState<string | null>(null)
  if (!settings) return <p className="py-6 text-center text-base font-semibold text-ink-faint">Loading…</p>

  const set = (next: Partial<AppSettings>): void => patch.mutate(next)
  const display = settings.display
  // the same window the wall uses, so the phone says which days it will show
  const year = DateTime.now().year

  const savePin = (value: string | null): void => {
    setPinNote(null)
    rpc('auth:setPin', { pin: value })
      .then(() => {
        setPin('')
        setPinNote(value ? 'PIN saved — the wall now asks for it before Settings.' : 'PIN cleared.')
      })
      .catch((err: Error) => setPinNote(err.message))
  }

  return (
    <div className="flex flex-col gap-4 pb-6">
      <Card>
        <SectionLabel>Look</SectionLabel>
        <div className="flex flex-col gap-3">
          <ChipRow
            value={settings.theme}
            onChange={(theme) => set({ theme })}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'auto', label: 'Sunset to sunrise' }
            ]}
          />
          <ChipRow
            value={settings.palette}
            onChange={(palette) => set({ palette })}
            options={[
              { value: 'auto', label: 'In season' },
              ...THEMES.map((t) => ({ value: t.id, label: t.name }))
            ]}
          />
          <div>
            <SectionLabel>Text size</SectionLabel>
            <ChipRow
              value={display.textScale}
              onChange={(textScale) => set({ display: { ...display, textScale } })}
              options={[
                { value: 'small', label: 'Small' },
                { value: 'medium', label: 'Medium' },
                { value: 'large', label: 'Large' }
              ]}
            />
          </div>
        </div>
      </Card>

      <Card>
        <SectionLabel>Holiday frame</SectionLabel>
        <Toggle
          checked={display.decorations}
          onChange={(decorations) => set({ display: { ...display, decorations } })}
          label="Dress the wall for the season"
          hint="A garland above and below the screens, and a hat on every face, for the days
            around each holiday."
        />
        {display.decorations && (
          <div className="mt-3 flex flex-wrap gap-2">
            {HOLIDAYS.map((holiday) => {
              const on = display.holidays.includes(holiday.id)
              return (
                <button
                  key={holiday.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    set({
                      display: {
                        ...display,
                        holidays: on
                          ? display.holidays.filter((id) => id !== holiday.id)
                          : [...display.holidays, holiday.id]
                      }
                    })
                  }
                  className={`pressable flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-extrabold ${
                    on ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                  }`}
                >
                  <span aria-hidden>{holiday.motif}</span>
                  {holiday.title}
                  {/* the days it actually appears: a bare wall mid-month is not a bug */}
                  <span className={`font-bold ${on ? 'text-white/70' : 'text-ink-faint'}`}>
                    {dressingWindowLabel(holiday, year)}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </Card>

      <Card>
        <SectionLabel>Where the display wakes up</SectionLabel>
        <ChipRow
          value={settings.defaultView}
          onChange={(defaultView) => set({ defaultView })}
          options={VIEWS.map((v) => ({ value: v.value, label: v.label }))}
        />
        <div className="mt-4 flex flex-col gap-3">
          <div>
            <SectionLabel>Week starts on</SectionLabel>
            <ChipRow
              value={settings.weekStartsOn}
              onChange={(weekStartsOn) => set({ weekStartsOn })}
              options={[
                { value: 0, label: 'Sunday' },
                { value: 1, label: 'Monday' }
              ]}
            />
          </div>
          <div>
            <SectionLabel>Clock</SectionLabel>
            <ChipRow
              value={settings.timeFormat}
              onChange={(timeFormat) => set({ timeFormat })}
              options={[
                { value: '12h', label: '12-hour' },
                { value: '24h', label: '24-hour' }
              ]}
            />
          </div>
          <div>
            <SectionLabel>Temperature</SectionLabel>
            <ChipRow
              value={settings.temperatureUnit}
              onChange={(temperatureUnit) => set({ temperatureUnit })}
              options={[
                { value: 'f', label: '°F' },
                { value: 'c', label: '°C' }
              ]}
            />
          </div>
        </div>
      </Card>

      <Card>
        <SectionLabel>Quiet hours</SectionLabel>
        <Toggle
          checked={settings.sleep.enabled}
          onChange={(enabled) => set({ sleep: { ...settings.sleep, enabled } })}
          label="Sleep the screen"
          hint="Black between these times, so the wall is not a nightlight."
        />
        <div className="mt-2 flex items-center gap-3">
          <TimeInput
            value={settings.sleep.start}
            onChange={(start) => set({ sleep: { ...settings.sleep, start } })}
          />
          <span className="text-sm font-bold text-ink-faint">to</span>
          <TimeInput value={settings.sleep.end} onChange={(end) => set({ sleep: { ...settings.sleep, end } })} />
        </div>
        <div className="mt-4">
          <Toggle
            checked={settings.nightDimming.enabled}
            onChange={(enabled) => set({ nightDimming: { ...settings.nightDimming, enabled } })}
            label="Dim overnight"
            hint="Not as dark as sleeping: the calendar stays readable."
          />
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <TimeInput
              value={settings.nightDimming.start}
              onChange={(start) => set({ nightDimming: { ...settings.nightDimming, start } })}
            />
            <span className="text-sm font-bold text-ink-faint">to</span>
            <TimeInput
              value={settings.nightDimming.end}
              onChange={(end) => set({ nightDimming: { ...settings.nightDimming, end } })}
            />
            <ChipRow
              value={settings.nightDimming.level}
              onChange={(level) => set({ nightDimming: { ...settings.nightDimming, level } })}
              options={[
                { value: 1, label: 'Light' },
                { value: 2, label: 'Medium' },
                { value: 3, label: 'Deep' }
              ]}
            />
          </div>
        </div>
      </Card>

      <Card>
        <SectionLabel>Reminders and countdowns</SectionLabel>
        <Toggle
          checked={settings.eventReminders.enabled}
          onChange={(enabled) => set({ eventReminders: { ...settings.eventReminders, enabled } })}
          label="Speak up before an event"
        />
        <div className="mt-2">
          <SectionLabel>How long before</SectionLabel>
          <ChipRow
            value={settings.eventReminders.minutesBefore}
            onChange={(minutesBefore) => set({ eventReminders: { ...settings.eventReminders, minutesBefore } })}
            options={[5, 10, 15, 30, 60].map((m) => ({ value: m, label: `${m} min` }))}
          />
        </div>
        <div className="mt-3">
          <Toggle
            checked={settings.eventReminders.chime}
            onChange={(chime) => set({ eventReminders: { ...settings.eventReminders, chime } })}
            label="Chime with it"
          />
        </div>
        <div className="mt-3">
          <SectionLabel>Countdowns start showing</SectionLabel>
          <ChipRow
            value={settings.countdowns.leadDays}
            onChange={(leadDays) => set({ countdowns: { ...settings.countdowns, leadDays } })}
            options={[
              { value: 90, label: '3 months out' },
              { value: 30, label: '1 month out' },
              { value: null, label: 'Always' }
            ]}
          />
        </div>
      </Card>

      <Card>
        <SectionLabel>The house</SectionLabel>
        <div className="flex flex-col gap-3">
          <div>
            <SectionLabel>Routines shown</SectionLabel>
            <ChipRow
              value={settings.routinesDisplay}
              onChange={(routinesDisplay) => set({ routinesDisplay })}
              options={[
                { value: 'all', label: 'All day' },
                { value: 'current', label: 'Just now' }
              ]}
            />
          </div>
          <div>
            <SectionLabel>Calendar sync every</SectionLabel>
            <ChipRow
              value={settings.syncIntervalMinutes}
              onChange={(syncIntervalMinutes) => set({ syncIntervalMinutes })}
              options={[5, 15, 30, 60].map((m) => ({ value: m, label: `${m} min` }))}
            />
          </div>
          <div>
            <SectionLabel>Store link for the shopping list</SectionLabel>
            <TextInput
              value={settings.groceries.storeBaseUrl}
              onChange={(storeBaseUrl) => set({ groceries: { ...settings.groceries, storeBaseUrl } })}
              placeholder="https://www.frysfood.com"
              inputMode="text"
            />
          </div>
          <Toggle
            checked={settings.updates.auto}
            onChange={(auto) => set({ updates: { auto } })}
            label="Install updates overnight"
            hint="Checks every six hours and installs at 3:30am."
          />
        </div>
      </Card>

      <Card>
        <SectionLabel>Screensaver</SectionLabel>
        <p className="text-sm font-semibold text-ink-faint">
          {settings.screensaver.folder ?? 'No folder chosen yet — pick one on the wall, then it starts here.'}
        </p>
        <div className="mt-3">
          <SectionLabel>Start after</SectionLabel>
          <ChipRow
            value={settings.screensaver.idleMinutes}
            onChange={(idleMinutes) => set({ screensaver: { ...settings.screensaver, idleMinutes } })}
            options={[1, 5, 10, 20, 30, 60].map((m) => ({ value: m, label: `${m} min` }))}
          />
        </div>
        <div className="mt-3">
          <Toggle
            checked={settings.messages.speakOnArrival}
            onChange={(speakOnArrival) => set({ messages: { speakOnArrival } })}
            label="Read new messages out loud"
          />
        </div>
      </Card>

      <GoogleCard />
      <CaldavCard />
      <IcsCard />
      <CamerasCard />
      <UnifiCard />
      <AiCard />
      <WebdavCard />
      <BackupCard />

      <Card>
        <SectionLabel>Parental lock</SectionLabel>
        <p className="mb-2 text-sm font-semibold text-ink-faint">
          The PIN the wall asks for before Settings and before the home screen can be edited.
        </p>
        <div className="flex items-center gap-2">
          <TextInput value={pin} onChange={setPin} placeholder="4–8 digits" inputMode="numeric" />
          <PrimaryButton onClick={() => savePin(pin.trim())} disabled={pin.trim().length < 4}>
            Set
          </PrimaryButton>
          <GhostButton onClick={() => savePin(null)}>Clear</GhostButton>
        </div>
        {pinNote && <p className="mt-2 text-sm font-bold text-ember-deep">{pinNote}</p>}
      </Card>
    </div>
  )
}
