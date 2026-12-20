import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AiEventDraft, CalendarDto, ChoreDto, PersonDto, PersonRole, RecurrenceInput, RecipeDto, RewardDto } from '@shared/types'
import { PERSON_COLORS } from '@shared/types'
import { describeRecurrence } from '@shared/recurrence/build'
import { UnifiSection } from './UnifiSection'
import { THEMES, type PaletteTheme } from '@shared/themes'
import { useActivePalette } from '../../lib/useTheme'
import { normalizeStoreBaseUrl } from '@shared/groceries/frys'
import {
  useAuthMutations,
  useAuthStatus,
  useCalendarMutations,
  useCalendars,
  useCompanionMutations,
  useCompanionStatus,
  useChoreMutations,
  useChores,
  useAvatarMutations,
  useCaldavMutations,
  useCaldavRemoteCalendars,
  useCaldavStatus,
  useCitySearch,
  useRedemptions,
  useRewardMutations,
  useRewards,
  useGoogleMutations,
  useGoogleStatus,
  useIcsMutations,
  usePeople,
  usePeopleMutations,
  useRecipeMutations,
  useRecipes,
  useRemoteCalendars,
  useSettings,
  useSettingsMutation,
  useMessages,
  useMessageMutations,
  useSyncNow,
  useSyncStatus,
  useAiImport,
  useWebdavMutations,
  useImmichMutations,
  useAppInfo
} from '../../api/hooks'
import { PinDialog } from '../../components/PinDialog'
import { TimeField } from '../../components/DateTimePickers'
import { ipcInvoke } from '../../api/client'
import { useUi } from '../../stores/uiStore'
import { useToasts } from '../../stores/toastStore'
import { BigButton, Dialog, FieldLabel, SegmentedControl, Sheet, Toggle } from '../../components/ui'
import { OskInput } from '../../components/Osk'
import { CameraIcon, PlusIcon } from '../../components/icons'
import { EmojiField } from '../../components/EmojiField'
import { CHORE_EMOJI, REWARD_EMOJI } from '@shared/emoji'
import { VIEWS } from '@shared/views'
import { Avatar } from '../../components/Avatar'
import { textOn } from '../../lib/format'
import { copyText } from '../../lib/clipboard'
import QRCode from 'qrcode'

type Tab = 'family' | 'calendars' | 'chores' | 'meals' | 'general'

export function SettingsSheet() {
  const open = useUi((s) => s.settingsOpen)
  const setOpen = useUi((s) => s.setSettingsOpen)
  const [tab, setTab] = useState<Tab>('family')
  const [pinError, setPinError] = useState<string | null>(null)
  const { data: auth } = useAuthStatus()
  const authMutations = useAuthMutations()

  const close = (): void => {
    setOpen(false)
    setPinError(null)
    // closing settings re-arms the parental lock immediately
    if (auth?.pinSet) authMutations.lock.mutate(undefined)
  }

  // The PIN gate guards EVERY way into settings (main-side IPC gating is the
  // actual security boundary; this is the matching UX).
  const locked = (auth?.pinSet ?? false) && !(auth?.unlocked ?? false)
  if (open && locked) {
    return (
      <PinDialog
        open
        title="Enter parent PIN"
        error={pinError}
        onClose={close}
        onSubmit={(pin) =>
          authMutations.verifyPin.mutate(
            { pin },
            {
              onSuccess: (res) => {
                if (!res.valid) setPinError('Wrong PIN — try again')
                else setPinError(null)
              }
            }
          )
        }
      />
    )
  }

  return (
    <Sheet open={open} onClose={close} title="Settings" wide>
      <div className="mb-5">
        <SegmentedControl
          value={tab}
          onChange={setTab}
          options={[
            { value: 'family', label: 'Family' },
            { value: 'calendars', label: 'Calendars' },
            { value: 'chores', label: 'Chores' },
            { value: 'meals', label: 'Meals' },
            { value: 'general', label: 'General' }
          ]}
        />
      </div>
      {/* Linux without a keyring: secrets are stored unencrypted — say so on every tab */}
      <PlaintextSecretsNotice />
      {tab === 'family' && <FamilyTab />}
      {tab === 'calendars' && <CalendarsTab />}
      {tab === 'chores' && <ChoresTab />}
      {tab === 'meals' && <MealsTab />}
      {tab === 'general' && <GeneralTab />}
    </Sheet>
  )
}

function ColorGrid({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {PERSON_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          className={`pressable h-12 w-12 rounded-full ${value === c ? 'ring-4 ring-ink ring-offset-2 ring-offset-card' : ''}`}
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
  )
}

/** Square-crops the picked photo to 256x256 via canvas, then uploads it as base64 PNG. */
async function processAvatarFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256)
  bitmap.close()
  return canvas.toDataURL('image/png').split(',')[1]!
}

/** The photo affordance, so the family row and the editor share one behaviour. */
function useAvatarPicker() {
  const mutations = useAvatarMutations()
  return {
    pick(person: PersonDto): void {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/png,image/jpeg'
      input.onchange = () => {
        const file = input.files?.[0]
        if (!file) return
        void processAvatarFile(file)
          .then((data) => mutations.set.mutate({ personId: person.id, data }))
          .catch(() => undefined)
      }
      input.click()
    },
    remove(person: PersonDto): void {
      mutations.remove.mutate({ id: person.id })
    }
  }
}

function AvatarPicker({ person }: { person: PersonDto }) {
  const avatar = useAvatarPicker()
  return (
    <div className="flex items-center gap-4">
      <Avatar person={person} className="h-20 w-20 shrink-0 rounded-full text-2xl" />
      <div className="flex flex-col gap-2">
        <BigButton variant="ghost" onClick={() => avatar.pick(person)}>
          Change photo
        </BigButton>
        {person.avatarUrl && (
          <BigButton variant="ghost" onClick={() => avatar.remove(person)}>
            Remove photo
          </BigButton>
        )}
      </div>
    </div>
  )
}

function FamilyTab() {
  const { data: people = [] } = usePeople()
  const mutations = usePeopleMutations()
  const avatar = useAvatarPicker()
  const [editing, setEditing] = useState<PersonDto | 'new' | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PERSON_COLORS[0])
  const [role, setRole] = useState<PersonRole>('child')
  const [birthday, setBirthday] = useState('')
  const [birthYear, setBirthYear] = useState('')

  const openEditor = (p: PersonDto | 'new'): void => {
    setEditing(p)
    if (p === 'new') {
      setName('')
      setColor(PERSON_COLORS[people.length % PERSON_COLORS.length])
      setRole('child')
      setBirthday('')
      setBirthYear('')
    } else {
      setName(p.name)
      setColor(p.color)
      setRole(p.role)
      setBirthday(p.birthday ?? '')
      setBirthYear(p.birthYear ? String(p.birthYear) : '')
    }
  }

  const save = (): void => {
    if (!name.trim()) return
    if (editing === 'new') mutations.create.mutate({ name: name.trim(), color, role })
    else if (editing)
      mutations.update.mutate({
        id: editing.id,
        name: name.trim(),
        color,
        role,
        birthday: birthday || null,
        birthYear: birthYear ? Number(birthYear) : null
      })
    setEditing(null)
  }

  return (
    <div className="flex flex-col gap-3">
      {people.map((p) => (
        <div
          key={p.id}
          className="flex items-center gap-4 rounded-2xl bg-paper-deep/50 p-3 hover:bg-paper-deep"
        >
          {/* the photo is its own target: one tap to change a face, no dialog first */}
          <button
            type="button"
            onClick={() => avatar.pick(p)}
            aria-label={`Change ${p.name}'s photo`}
            className="pressable relative shrink-0"
          >
            <Avatar person={p} className="h-14 w-14 rounded-full text-lg" />
            <span className="absolute -right-1 -bottom-1 flex h-6 w-6 items-center justify-center rounded-full bg-card text-ink-soft shadow-card">
              <CameraIcon size={14} />
            </span>
          </button>
          <button
            type="button"
            onClick={() => openEditor(p)}
            className="pressable min-w-0 flex-1 text-left"
          >
            <span className="block truncate text-xl font-bold">{p.name}</span>
            <span className="block text-sm font-bold text-ink-faint capitalize">{p.role}</span>
          </button>
        </div>
      ))}
      {people.length > 0 && (
        <p className="text-sm font-semibold text-ink-faint">
          Tap a face to change that person's photo — or a name to edit the rest.
        </p>
      )}
      <BigButton variant="ghost" onClick={() => openEditor('new')}>
        <span className="flex items-center justify-center gap-2">
          <PlusIcon size={20} /> Add family member
        </span>
      </BigButton>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add family member' : 'Edit family member'}
      >
        <div className="flex flex-col gap-4">
          {editing !== 'new' && editing && <AvatarPicker person={editing} />}
          <div>
            <FieldLabel>Name</FieldLabel>
            <OskInput value={name} onChange={setName} placeholder="Name" autoFocus={editing === 'new'} />
          </div>
          <div>
            <FieldLabel>Color</FieldLabel>
            <ColorGrid value={color} onChange={setColor} />
          </div>
          <div>
            <FieldLabel>Role</FieldLabel>
            <SegmentedControl
              value={role}
              onChange={setRole}
              options={[
                { value: 'parent', label: 'Parent' },
                { value: 'child', label: 'Child' }
              ]}
            />
          </div>
          <div className="flex items-end gap-3">
            <div className="flex-1">
              <FieldLabel>Birthday</FieldLabel>
              <input
                type="text"
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                placeholder="MM-DD"
                className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 text-base font-semibold outline-none placeholder:text-ink-faint focus:border-ember"
              />
            </div>
            <div className="w-28">
              <FieldLabel>Year</FieldLabel>
              <input
                type="text"
                value={birthYear}
                onChange={(e) => setBirthYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="optional"
                className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 text-base font-semibold outline-none placeholder:text-ink-faint focus:border-ember"
              />
            </div>
          </div>
          <div className="mt-2 flex gap-3">
            {editing !== 'new' && editing && (
              <BigButton
                variant="danger"
                onClick={() => {
                  mutations.remove.mutate({ id: editing.id })
                  setEditing(null)
                }}
              >
                Remove
              </BigButton>
            )}
            <div className="flex-1" />
            <BigButton variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </BigButton>
            <BigButton onClick={save} disabled={!name.trim()}>
              Save
            </BigButton>
          </div>
        </div>
      </Dialog>
    </div>
  )
}

/** Linux without a keyring: the user chose to allow unencrypted secrets, with this warning. */
function PlaintextSecretsNotice() {
  const { data: info } = useAppInfo()
  if (!info?.plaintextSecrets) return null
  return (
    <p className="mb-5 rounded-2xl border-2 border-ember-soft bg-paper-deep/50 px-4 py-3 text-sm font-bold text-ember-deep">
      No system keyring found, so Google sign-ins, camera passwords and the UniFi API key are saved unencrypted on
      this device. Anyone with access to this computer's files could read them.
    </p>
  )
}

function SyncStatusRow() {
  const { data: status } = useSyncStatus()
  const syncNow = useSyncNow()
  if (!status) return null
  const dot = status.state === 'error' ? 'bg-ember' : status.state === 'syncing' ? 'bg-sun' : 'bg-[#46A758]'
  const label =
    status.state === 'syncing' ? 'Syncing…' : status.state === 'error' ? (status.lastError ?? 'Sync error') : 'Up to date'
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-paper-deep/50 px-4 py-3">
      <span className={`h-3.5 w-3.5 rounded-full ${dot}`} />
      <span className="min-w-0 flex-1 truncate text-base font-bold text-ink-soft">{label}</span>
      <button
        type="button"
        onClick={() => syncNow.mutate(undefined)}
        className="pressable rounded-full border-2 border-line bg-card px-4 py-1.5 text-sm font-bold text-ink-soft"
      >
        Sync now
      </button>
    </div>
  )
}

function CalDavSection() {
  const { data: status } = useCaldavStatus()
  const caldav = useCaldavMutations()
  const { data: people = [] } = usePeople()
  const [baseUrl, setBaseUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [expandedAccount, setExpandedAccount] = useState<string | null>(null)
  const { data: remoteCals = [], isLoading: remoteLoading } = useCaldavRemoteCalendars(expandedAccount)
  if (!status) return null
  const personOptions = [
    { value: '', label: 'Shared (family)' },
    ...people.map((p) => ({ value: p.id, label: p.name }))
  ]
  return (
    <div>
      <FieldLabel>Nextcloud / CalDAV</FieldLabel>
      {status.accounts.length === 0 ? (
        <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
          <p className="text-base font-semibold text-ink-soft">
            Two-way sync with your Nextcloud (or any CalDAV server). Use a Nextcloud app
            password (Settings → Security → Devices &amp; sessions) — not your login password.
          </p>
          <OskInput value={baseUrl} onChange={setBaseUrl} placeholder="https://cloud.example.com/remote.php/dav/" />
          <OskInput value={username} onChange={setUsername} placeholder="Username" />
          <OskInput value={password} onChange={setPassword} placeholder="App password" />
          <BigButton
            onClick={() =>
              caldav.connect.mutate(
                { baseUrl: baseUrl.trim(), username: username.trim(), password },
                {
                  onSuccess: () => {
                    setBaseUrl('')
                    setUsername('')
                    setPassword('')
                  }
                }
              )
            }
            disabled={!baseUrl.trim() || !username.trim() || !password}
          >
            {caldav.connect.isPending ? 'Connecting…' : 'Add CalDAV account'}
          </BigButton>
          {caldav.connect.isError && (
            <p className="text-sm font-bold text-ember-deep">{caldav.connect.error.message}</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {status.accounts.map((account) => (
            <div key={account.id} className="rounded-2xl bg-paper-deep/50 p-3">
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-bold">{account.username}</span>
                  <span className="block truncate text-sm font-bold text-ink-faint">{account.baseUrl}</span>
                  {account.error && <span className="block text-sm font-bold text-ember-deep">{account.error}</span>}
                </span>
                <button
                  type="button"
                  onClick={() => setExpandedAccount(expandedAccount === account.id ? null : account.id)}
                  className="pressable rounded-full border-2 border-line bg-card px-4 py-1.5 text-sm font-bold text-ink-soft"
                >
                  {expandedAccount === account.id ? 'Hide calendars' : 'Choose calendars'}
                </button>
                <button
                  type="button"
                  onClick={() => caldav.disconnect.mutate({ accountId: account.id })}
                  className="pressable rounded-full border-2 border-ember-soft px-4 py-1.5 text-sm font-bold text-ember-deep"
                >
                  Disconnect
                </button>
              </div>
              {expandedAccount === account.id && (
                <div className="mt-3 flex flex-col gap-2">
                  {remoteLoading && <p className="text-sm font-bold text-ink-faint">Loading calendars…</p>}
                  {remoteCals.map((rc) => (
                    <div key={rc.url} className="flex items-center gap-3 rounded-xl bg-card px-3 py-2">
                      <span className="h-5 w-5 shrink-0 rounded-full" style={{ backgroundColor: rc.color }} />
                      <span className="min-w-0 flex-1 truncate text-base font-bold">{rc.name}</span>
                      <select
                        className="rounded-xl border-2 border-line bg-card px-2 py-1 text-sm font-bold text-ink-soft"
                        value={rc.personId ?? ''}
                        onChange={(e) => {
                          const personId = e.target.value || null
                          caldav.setCalendarSelected.mutate({
                            accountId: account.id,
                            calendarUrl: rc.url,
                            name: rc.name,
                            color: rc.color,
                            readOnly: rc.readOnly,
                            selected: true,
                            personId
                          })
                        }}
                        aria-label={`Map ${rc.name} to a person`}
                      >
                        {personOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <Toggle
                        checked={rc.selected}
                        onChange={(selected) =>
                          caldav.setCalendarSelected.mutate({
                            accountId: account.id,
                            calendarUrl: rc.url,
                            name: rc.name,
                            color: rc.color,
                            readOnly: rc.readOnly,
                            selected,
                            personId: rc.personId
                          })
                        }
                        label={`Sync ${rc.name}`}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function GoogleSection() {
  const { data: status } = useGoogleStatus()
  const google = useGoogleMutations()
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [expandedAccount, setExpandedAccount] = useState<string | null>(null)
  const { data: remoteCals = [], isLoading: remoteLoading } = useRemoteCalendars(expandedAccount)

  if (!status) return null

  const saveAndConnect = (): void => {
    google.setCredentials.mutate(
      { clientId, clientSecret },
      { onSuccess: () => google.connect.mutate(undefined) }
    )
  }

  return (
    <div>
      <FieldLabel>Google Calendar</FieldLabel>
      {!status.configured ? (
        <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
          {status.notice && <p className="text-base font-bold text-ember-deep">{status.notice}</p>}
          <p className="text-base font-semibold text-ink-soft">
            Two-way sync uses your own (free) Google Cloud project. Create a{' '}
            <span className="font-extrabold">Desktop app</span> OAuth client in the Google Cloud console, enable the
            Calendar API, and paste the credentials here.
          </p>
          <OskInput value={clientId} onChange={setClientId} placeholder="OAuth client ID" />
          <OskInput value={clientSecret} onChange={setClientSecret} placeholder="OAuth client secret" />
          <BigButton onClick={saveAndConnect} disabled={clientId.trim().length < 10 || clientSecret.trim().length < 5}>
            {google.connect.isPending ? 'Waiting for browser sign-in…' : 'Save & connect Google'}
          </BigButton>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {status.accounts.map((account) => (
            <div key={account.id} className="rounded-2xl bg-paper-deep/50 p-3">
              <div className="flex items-center gap-3">
                <span className="flex-1">
                  <span className="block text-lg font-bold">{account.email}</span>
                  {account.error && <span className="block text-sm font-bold text-ember-deep">{account.error}</span>}
                </span>
                <button
                  type="button"
                  onClick={() => setExpandedAccount(expandedAccount === account.id ? null : account.id)}
                  className="pressable rounded-full border-2 border-line bg-card px-4 py-1.5 text-sm font-bold text-ink-soft"
                >
                  {expandedAccount === account.id ? 'Hide calendars' : 'Choose calendars'}
                </button>
                <button
                  type="button"
                  onClick={() => google.disconnect.mutate({ accountId: account.id })}
                  className="pressable rounded-full border-2 border-ember-soft px-4 py-1.5 text-sm font-bold text-ember-deep"
                >
                  Disconnect
                </button>
              </div>
              {expandedAccount === account.id && (
                <div className="mt-3 flex flex-col gap-2">
                  {remoteLoading && <p className="text-sm font-bold text-ink-faint">Loading calendars…</p>}
                  {remoteCals.map((rc) => (
                    <div key={rc.id} className="flex items-center gap-3 rounded-xl bg-card px-3 py-2">
                      <span className="h-5 w-5 rounded-full" style={{ backgroundColor: rc.color }} />
                      <span className="min-w-0 flex-1 truncate text-base font-bold">
                        {rc.name}
                        {rc.readOnly && <span className="ml-2 text-xs font-extrabold text-ink-faint">READ-ONLY</span>}
                      </span>
                      <Toggle
                        checked={rc.selected}
                        onChange={(selected) =>
                          google.setCalendarSelected.mutate({
                            accountId: account.id,
                            googleCalendarId: rc.id,
                            name: rc.name,
                            color: rc.color,
                            readOnly: rc.readOnly,
                            selected
                          })
                        }
                        label={`Sync ${rc.name}`}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          <BigButton variant="ghost" onClick={() => google.connect.mutate(undefined)} disabled={google.connect.isPending}>
            {google.connect.isPending ? 'Waiting for browser sign-in…' : 'Add Google account'}
          </BigButton>
        </div>
      )}
    </div>
  )
}

function IcsSection() {
  const { data: calendars = [] } = useCalendars()
  const calendarMutations = useCalendarMutations()
  const ics = useIcsMutations()
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const feeds = calendars.filter((c) => c.provider === 'ics')

  const add = (): void => {
    ics.add.mutate(
      { url: url.trim(), name: name.trim() || 'Subscribed calendar', color: PERSON_COLORS[9] },
      {
        onSuccess: () => {
          setUrl('')
          setName('')
        }
      }
    )
  }

  return (
    <div>
      <FieldLabel>Subscribed feeds (ICS)</FieldLabel>
      <div className="flex flex-col gap-2">
        {feeds.map((c) => (
          <div key={c.id} className="flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-3">
            <span className="h-6 w-6 rounded-full" style={{ backgroundColor: c.color }} />
            <span className="min-w-0 flex-1 truncate text-lg font-bold">{c.name}</span>
            <Toggle
              checked={c.visible}
              onChange={(visible) => calendarMutations.update.mutate({ id: c.id, visible })}
              label="Visible"
            />
            <button
              type="button"
              onClick={() => calendarMutations.remove.mutate({ id: c.id })}
              className="pressable rounded-full border-2 border-ember-soft px-4 py-1.5 text-sm font-bold text-ember-deep"
            >
              Remove
            </button>
          </div>
        ))}
        <div className="flex flex-col gap-2 rounded-2xl bg-paper-deep/50 p-3 sm:flex-row">
          <OskInput value={url} onChange={setUrl} placeholder="https://… .ics feed URL" className="flex-[2]" />
          <OskInput value={name} onChange={setName} placeholder="Name" className="flex-1" />
          <BigButton variant="ghost" onClick={add} disabled={!/^https?:\/\/.+/.test(url.trim()) || ics.add.isPending}>
            Add
          </BigButton>
        </div>
      </div>
    </div>
  )
}

function CalendarsTab() {
  const { data: calendars = [] } = useCalendars()
  const mutations = useCalendarMutations()
  const [editing, setEditing] = useState<CalendarDto | 'new' | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PERSON_COLORS[5])
  const manageable = calendars.filter((c) => c.provider !== 'ics')

  const openEditor = (c: CalendarDto | 'new'): void => {
    setEditing(c)
    setName(c === 'new' ? '' : c.name)
    setColor(c === 'new' ? PERSON_COLORS[5] : c.color)
  }

  const save = (): void => {
    if (!name.trim()) return
    if (editing === 'new') mutations.create.mutate({ name: name.trim(), color })
    else if (editing) mutations.update.mutate({ id: editing.id, name: name.trim(), color })
    setEditing(null)
  }

  return (
    <div className="flex flex-col gap-6">
      <SyncStatusRow />
      <GoogleSection />
      <CalDavSection />
      <IcsSection />
      <div>
        <FieldLabel>Calendars on this display</FieldLabel>
        <div className="flex flex-col gap-2">
          {manageable.map((c) => (
            <div key={c.id} className="flex items-center gap-4 rounded-2xl bg-paper-deep/50 p-3">
              <button
                type="button"
                onClick={() => openEditor(c)}
                className="pressable flex flex-1 items-center gap-4 text-left"
              >
                <span className="h-8 w-8 rounded-full" style={{ backgroundColor: c.color }} />
                <span className="flex-1">
                  <span className="block text-xl font-bold">{c.name}</span>
                  <span className="block text-sm font-bold text-ink-faint capitalize">{c.provider}</span>
                </span>
              </button>
              <Toggle
                checked={c.visible}
                onChange={(visible) => mutations.update.mutate({ id: c.id, visible })}
                label="Visible"
              />
            </div>
          ))}
          <BigButton variant="ghost" onClick={() => openEditor('new')}>
            <span className="flex items-center justify-center gap-2">
              <PlusIcon size={20} /> Add local calendar
            </span>
          </BigButton>
        </div>
      </div>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add calendar' : 'Edit calendar'}>
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>Name</FieldLabel>
            <OskInput value={name} onChange={setName} placeholder="Calendar name" autoFocus={editing === 'new'} />
          </div>
          <div>
            <FieldLabel>Color</FieldLabel>
            <ColorGrid value={color} onChange={setColor} />
          </div>
          <div className="mt-2 flex gap-3">
            {editing !== 'new' && editing && (
              <BigButton
                variant="danger"
                onClick={() => {
                  mutations.remove.mutate({ id: editing.id })
                  setEditing(null)
                }}
              >
                Delete
              </BigButton>
            )}
            <div className="flex-1" />
            <BigButton variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </BigButton>
            <BigButton onClick={save} disabled={!name.trim()}>
              Save
            </BigButton>
          </div>
        </div>
      </Dialog>
    </div>
  )
}

function Stepper({ value, onChange, min = 0, max = 99 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-paper-deep text-2xl font-bold"
      >
        −
      </button>
      <span className="w-12 text-center text-2xl font-extrabold">{value}</span>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-paper-deep text-2xl font-bold"
      >
        +
      </button>
    </div>
  )
}

const WEEKDAY_SHORT = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
type ScheduleKind = 'daily' | 'weekly' | 'once'

function scheduleOf(recurrence: RecurrenceInput | null): ScheduleKind {
  if (!recurrence) return 'once'
  return recurrence.freq === 'weekly' ? 'weekly' : 'daily'
}

function MealsTab() {
  const { data: recipes = [] } = useRecipes()
  const recipeMutations = useRecipeMutations()
  const [editing, setEditing] = useState<RecipeDto | 'new' | null>(null)
  const [title, setTitle] = useState('')
  const [ingredients, setIngredients] = useState('')
  const [instructions, setInstructions] = useState('')
  const [tags, setTags] = useState('')

  const openEditor = (r: RecipeDto | 'new'): void => {
    setEditing(r)
    if (r === 'new') {
      setTitle('')
      setIngredients('')
      setInstructions('')
      setTags('')
    } else {
      setTitle(r.title)
      setIngredients(r.ingredients.join(', '))
      setInstructions(r.instructions ?? '')
      setTags(r.tags.join(', '))
    }
  }

  const save = (): void => {
    if (!title.trim()) return
    const payload = {
      title: title.trim(),
      ingredients: ingredients.split(',').map((s) => s.trim()).filter(Boolean),
      instructions: instructions.trim() || null,
      tags: tags.split(',').map((s) => s.trim()).filter(Boolean)
    }
    if (editing === 'new') recipeMutations.create.mutate(payload)
    else if (editing) recipeMutations.update.mutate({ id: editing.id, ...payload })
    setEditing(null)
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <FieldLabel>Recipes</FieldLabel>
        <p className="mb-2 text-sm font-semibold text-ink-faint">
          Link a meal to a recipe to assign it to family members and add its ingredients to a grocery list.
        </p>
        <div className="flex flex-col gap-2">
          {recipes.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => openEditor(r)}
              className="pressable flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-3 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-lg font-bold">{r.title}</span>
                <span className="block text-sm font-bold text-ink-faint">
                  {r.ingredients.length} ingredients{r.tags.length > 0 ? ` · ${r.tags.join(', ')}` : ''}
                </span>
              </span>
            </button>
          ))}
          <BigButton variant="ghost" onClick={() => openEditor('new')}>
            <span className="flex items-center justify-center gap-2">
              <PlusIcon size={20} /> Add recipe
            </span>
          </BigButton>
        </div>
      </div>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add recipe' : 'Edit recipe'}>
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>Title</FieldLabel>
            <OskInput value={title} onChange={setTitle} placeholder="e.g. Tacos" autoFocus={editing === 'new'} />
          </div>
          <div>
            <FieldLabel>Ingredients (comma-separated)</FieldLabel>
            <OskInput value={ingredients} onChange={setIngredients} placeholder="e.g. Tortillas, cheese, salsa" />
          </div>
          <div>
            <FieldLabel>Instructions</FieldLabel>
            <OskInput value={instructions} onChange={setInstructions} placeholder="Optional" />
          </div>
          <div>
            <FieldLabel>Tags (comma-separated)</FieldLabel>
            <OskInput value={tags} onChange={setTags} placeholder="e.g. dinner, kid-friendly" />
          </div>
          <div className="mt-1 flex gap-3">
            {editing !== 'new' && editing !== null && (
              <BigButton
                variant="danger"
                onClick={() => {
                  recipeMutations.remove.mutate({ id: editing.id })
                  setEditing(null)
                }}
              >
                Delete
              </BigButton>
            )}
            <div className="flex-1" />
            <BigButton variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </BigButton>
            <BigButton onClick={save} disabled={!title.trim()}>
              Save
            </BigButton>
          </div>
        </div>
      </Dialog>
    </div>
  )
}

function RoutinesDisplaySetting() {
  const { data: settings } = useSettings()
  const settingsMutation = useSettingsMutation()
  const value = settings?.routinesDisplay ?? 'all'
  return (
    <div className="flex items-center gap-4">
      <div className="flex-1">
        <FieldLabel>Display routines</FieldLabel>
        <p className="text-sm font-semibold text-ink-faint">Show all routines, or only the current part of day on the board.</p>
      </div>
      <SegmentedControl
        value={value}
        onChange={(v) => settingsMutation.mutate({ routinesDisplay: v })}
        options={[
          { value: 'all', label: 'All' },
          { value: 'current', label: 'Current part of day' }
        ]}
      />
    </div>
  )
}

function ChoresTab() {
  const { data: people = [] } = usePeople()
  const { data: chores = [] } = useChores()
  // the management list must include paused rewards, or one can never be resumed
  const { data: rewards = [] } = useRewards(true)
  const { data: redemptions = [] } = useRedemptions()
  const choreMutations = useChoreMutations()
  const rewardMutations = useRewardMutations()
  const peopleById = new Map(people.map((p) => [p.id, p]))

  const [editingChore, setEditingChore] = useState<ChoreDto | 'new' | null>(null)
  const [choreTitle, setChoreTitle] = useState('')
  const [choreIcon, setChoreIcon] = useState<string | null>(null)
  const [chorePerson, setChorePerson] = useState<string | null>(null)
  const [choreGrabs, setChoreGrabs] = useState(false)
  const [choreRepeat, setChoreRepeat] = useState(false)
  const [choreLinks, setChoreLinks] = useState<string[]>([])
  const [choreRotation, setChoreRotation] = useState<string[]>([])
  /** 2+ ids = shared chore: each of these people owes it and checks it off separately */
  const [choreAssignees, setChoreAssignees] = useState<string[]>([])
  const [choreStars, setChoreStars] = useState(1)
  const [schedule, setSchedule] = useState<ScheduleKind>('daily')
  const [recurFrom, setRecurFrom] = useState<'scheduled' | 'completed'>('scheduled')
  const [recurDelay, setRecurDelay] = useState(3)
  const [weekdays, setWeekdays] = useState<number[]>([])
  const [routine, setRoutine] = useState<'any' | 'morning' | 'afternoon' | 'evening'>('any')

  const [editingReward, setEditingReward] = useState<RewardDto | 'new' | null>(null)
  const [rewardTitle, setRewardTitle] = useState('')
  const [rewardIcon, setRewardIcon] = useState<string | null>(null)
  const [rewardCost, setRewardCost] = useState(10)

  const openChoreEditor = (c: ChoreDto | 'new'): void => {
    setEditingChore(c)
    if (c === 'new') {
      setChoreTitle('')
      setChoreIcon(null)
      setChorePerson(people[0]?.id ?? null)
      setChoreGrabs(false)
      setChoreRepeat(false)
      setChoreLinks([])
      setChoreStars(1)
      setSchedule('daily')
      setRecurFrom('scheduled')
      setRecurDelay(3)
      setWeekdays([])
      setRoutine('any')
      setChoreRotation([])
      setChoreAssignees([])
    } else {
      setChoreTitle(c.title)
      setChoreIcon(c.icon)
      setChorePerson(c.personId)
      setChoreGrabs(c.upForGrabs)
      setChoreRepeat(c.repeatAfter)
      setChoreLinks(c.linkedChoreIds)
      setChoreRotation(c.rotationPersonIds ?? [])
      setChoreAssignees(c.assigneeIds ?? [])
      setChoreStars(c.starsValue)
      setSchedule(scheduleOf(c.recurrence))
      setRecurFrom(c.recurFrom)
      setRecurDelay(c.recurDelayDays)
      setWeekdays(c.recurrence?.byWeekdays ?? [])
      setRoutine(c.routine ?? 'any')
    }
  }

  const saveChore = (): void => {
    const multi = choreAssignees.length >= 2 ? choreAssignees : []
    if (!choreTitle.trim() || (!choreGrabs && !chorePerson && multi.length === 0)) return
    const recurrence: RecurrenceInput | null =
      schedule === 'once'
        ? null
        : schedule === 'daily'
          ? { freq: 'daily' }
          : { freq: 'weekly', byWeekdays: weekdays.length > 0 ? weekdays : [0] }
    const common = {
      title: choreTitle.trim(),
      icon: choreIcon,
      personId: choreGrabs || multi.length > 0 ? null : chorePerson,
      rotationPersonIds: multi.length > 0 ? [] : choreRotation.length >= 2 ? choreRotation : [],
      assigneeIds: multi,
      starsValue: choreStars,
      recurrence,
      routine: routine === 'any' ? null : routine,
      upForGrabs: choreGrabs,
      repeatAfter: schedule === 'once' ? choreRepeat : false,
      // a shared chore cannot recur from completion — the service refuses it too
      recurFrom: multi.length > 0 ? 'scheduled' : recurFrom,
      recurDelayDays: recurDelay,
      linkedChoreIds: choreLinks
    }
    if (editingChore === 'new') choreMutations.create.mutate(common)
    else if (editingChore) choreMutations.update.mutate({ id: editingChore.id, ...common })
    setEditingChore(null)
  }

  const saveReward = (): void => {
    if (!rewardTitle.trim()) return
    const common = { title: rewardTitle.trim(), icon: rewardIcon, costStars: rewardCost }
    if (editingReward === 'new') rewardMutations.create.mutate(common)
    else if (editingReward) rewardMutations.update.mutate({ id: editingReward.id, ...common })
    setEditingReward(null)
  }

  return (
    <div className="flex flex-col gap-6">
      <RoutinesDisplaySetting />
      {redemptions.length > 0 && (
        <div>
          <FieldLabel>Waiting for approval</FieldLabel>
          <div className="flex flex-col gap-2">
            {redemptions.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-2xl bg-sun-soft p-3">
                <span className="min-w-0 flex-1 truncate text-lg font-bold">
                  {peopleById.get(r.personId)?.name ?? 'Someone'} → {r.rewardTitle}
                </span>
                <span className="text-base font-extrabold text-ember-deep">★ {r.starsSpent}</span>
                <BigButton onClick={() => rewardMutations.grant.mutate({ redemptionId: r.id })}>Grant</BigButton>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <FieldLabel>Chores & routines</FieldLabel>
        <div className="flex flex-col gap-2">
          {chores.map((c) => {
            const person = c.personId ? peopleById.get(c.personId) : undefined
            const assignees = (c.assigneeIds ?? [])
              .map((id) => peopleById.get(id))
              .filter((p): p is NonNullable<typeof p> => p !== undefined)
            const ownerLabel = c.upForGrabs
              ? 'Up for grabs'
              : assignees.length > 0
                ? assignees.map((p) => p.name).join(' + ')
                : (person?.name ?? '—')
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => openChoreEditor(c)}
                className="pressable flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-3 text-left"
              >
                <span
                  className="h-6 w-6 shrink-0 rounded-full"
                  style={{ backgroundColor: (assignees[0] ?? person)?.color ?? '#8E4EC6' }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-bold">
                    {c.icon && (
                      <span aria-hidden className="mr-1.5 text-xl">
                        {c.icon}
                      </span>
                    )}
                    {c.title}
                  </span>
                  <span className="block text-sm font-bold text-ink-faint">
                    {ownerLabel} ·{' '}
                    {c.recurFrom === 'completed'
                      ? `Every ${c.recurDelayDays}d after done`
                      : c.recurrence
                        ? describeRecurrence(c.recurrence)
                        : c.repeatAfter
                          ? 'Every day (after done)'
                          : 'One time'}
                    {c.routine ? ` · ${c.routine}` : ''}
                    {c.linkedChoreIds.length > 0 ? ` · linked ×${c.linkedChoreIds.length}` : ''}
                  </span>
                </span>
                {c.starsValue > 0 && <span className="text-base font-extrabold text-ember-deep">★ {c.starsValue}</span>}
              </button>
            )
          })}
          <BigButton variant="ghost" onClick={() => openChoreEditor('new')} disabled={people.length === 0}>
            <span className="flex items-center justify-center gap-2">
              <PlusIcon size={20} /> Add chore
            </span>
          </BigButton>
          {people.length === 0 && (
            <p className="text-sm font-semibold text-ink-faint">Add family members first — chores belong to a person.</p>
          )}
        </div>
      </div>

      <div>
        <FieldLabel>Rewards</FieldLabel>
        <div className="flex flex-col gap-2">
          {rewards.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setEditingReward(r)
                setRewardTitle(r.title)
                setRewardIcon(r.icon)
                setRewardCost(r.costStars)
              }}
              className="pressable flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-3 text-left"
            >
              {r.icon && (
                <span aria-hidden className="shrink-0 text-2xl">
                  {r.icon}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate text-lg font-bold">{r.title}</span>
              <span className="text-base font-extrabold text-ember-deep">★ {r.costStars}</span>
            </button>
          ))}
          <BigButton
            variant="ghost"
            onClick={() => {
              setEditingReward('new')
              setRewardTitle('')
              setRewardIcon(null)
              setRewardCost(10)
            }}
          >
            <span className="flex items-center justify-center gap-2">
              <PlusIcon size={20} /> Add reward
            </span>
          </BigButton>
        </div>
      </div>

      <Dialog
        open={editingChore !== null}
        onClose={() => setEditingChore(null)}
        title={editingChore === 'new' ? 'Add chore' : 'Edit chore'}
        footer={
          <>
            {editingChore !== 'new' && editingChore && (
              <BigButton
                variant="danger"
                onClick={() => {
                  choreMutations.remove.mutate({ id: editingChore.id })
                  setEditingChore(null)
                }}
              >
                Delete
              </BigButton>
            )}
            <div className="flex-1" />
            <BigButton variant="ghost" onClick={() => setEditingChore(null)}>
              Cancel
            </BigButton>
            <BigButton
              onClick={saveChore}
              disabled={!choreTitle.trim() || (!choreGrabs && !chorePerson && choreAssignees.length < 2)}
            >
              Save
            </BigButton>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>Chore</FieldLabel>
            <OskInput value={choreTitle} onChange={setChoreTitle} placeholder="e.g. Make your bed" autoFocus={editingChore === 'new'} />
          </div>
          <EmojiField
            label="Picture — for the ones who read with their eyes"
            value={choreIcon}
            onChange={setChoreIcon}
            choices={CHORE_EMOJI}
          />
          <div>
            <FieldLabel>Who</FieldLabel>
            <div className="mb-2">
              <Toggle
                checked={choreGrabs}
                onChange={(v) => {
                  setChoreGrabs(v)
                  if (v) {
                    setChorePerson(null)
                    setChoreAssignees([])
                  }
                }}
                label="Up for grabs — anyone can claim it"
              />
            </div>
            {!choreGrabs && (
              <div className="flex flex-wrap gap-2">
                {people.map((p) => {
                  const on = chorePerson === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setChorePerson(p.id)
                        setChoreAssignees([])
                      }}
                      className={`pressable rounded-full border-2 px-4 py-2 text-base font-bold ${
                        on ? 'border-transparent' : 'border-line bg-card text-ink-soft'
                      }`}
                      style={on ? { backgroundColor: p.color, color: textOn(p.color) } : undefined}
                    >
                      {p.name}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          <div>
            <FieldLabel>Rotate between (optional)</FieldLabel>
            <p className="mb-2 text-sm font-semibold text-ink-faint">
              Pick 2+ people to alternate this chore weekly — overrides "Who".
            </p>
            <div className="flex flex-wrap gap-2">
              {people.map((p) => {
                const on = choreRotation.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setChoreRotation((prev) => {
                        const next = prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                        // a weekly rotation and a shared chore are different modes
                        if (next.length >= 2) setChoreAssignees([])
                        return next
                      })
                    }
                    aria-pressed={on}
                    className={`pressable rounded-full border-2 px-4 py-2 text-base font-bold ${
                      on ? 'border-transparent' : 'border-line bg-card text-ink-soft'
                    }`}
                    style={on ? { backgroundColor: p.color, color: textOn(p.color) } : undefined}
                  >
                    {p.name}
                  </button>
                )
              })}
            </div>
          </div>
          <div>
            <FieldLabel>Shared — each of these people does it (optional)</FieldLabel>
            <p className="mb-2 text-sm font-semibold text-ink-faint">
              Pick 2+ people: the chore appears on each of their days and each checks it off for themselves,
              earning their own stars. Overrides "Who" and "Rotate between". Shared chores use a schedule or
              an every-day repeat, not "after done".
            </p>
            <div className="flex flex-wrap gap-2">
              {people.map((p) => {
                const on = choreAssignees.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setChoreAssignees((prev) => {
                        const next = prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                        if (next.length >= 2) {
                          setChorePerson(null)
                          setChoreRotation([])
                        }
                        return next
                      })
                    }
                    aria-pressed={on}
                    className={`pressable rounded-full border-2 px-4 py-2 text-base font-bold ${
                      on ? 'border-transparent' : 'border-line bg-card text-ink-soft'
                    }`}
                    style={on ? { backgroundColor: p.color, color: textOn(p.color) } : undefined}
                  >
                    {p.name}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="flex items-end gap-6">
            <div>
              <FieldLabel>Stars</FieldLabel>
              <Stepper value={choreStars} onChange={setChoreStars} max={20} />
            </div>
            <div className="flex-1">
              <FieldLabel>Routine</FieldLabel>
              <SegmentedControl
                value={routine}
                onChange={setRoutine}
                options={[
                  { value: 'any', label: 'Anytime' },
                  { value: 'morning', label: 'Morning' },
                  { value: 'afternoon', label: 'Afternoon' },
                  { value: 'evening', label: 'Evening' }
                ]}
              />
            </div>
          </div>
          <div>
            <FieldLabel>Repeats</FieldLabel>
            <SegmentedControl
              value={schedule}
              onChange={setSchedule}
              options={[
                { value: 'daily', label: 'Every day' },
                { value: 'weekly', label: 'Weekly' },
                { value: 'once', label: 'One time' }
              ]}
            />
            {schedule === 'weekly' && (
              <div className="mt-3 flex gap-2">
                {WEEKDAY_SHORT.map((label, i) => {
                  const on = weekdays.includes(i)
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setWeekdays(on ? weekdays.filter((d) => d !== i) : [...weekdays, i])}
                      className={`pressable flex h-11 w-11 items-center justify-center rounded-full text-base font-extrabold ${
                        on ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                      }`}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            )}
            <div className="mt-4">
              <FieldLabel>Next one due</FieldLabel>
              <SegmentedControl
                value={recurFrom}
                onChange={(v) => setRecurFrom(v)}
                options={[
                  { value: 'scheduled', label: 'On schedule' },
                  { value: 'completed', label: 'After it is done' }
                ]}
              />
              {recurFrom === 'completed' && (
                <div className="mt-3 flex items-end gap-3">
                  <div>
                    <FieldLabel>Days after finishing</FieldLabel>
                    <Stepper value={recurDelay} min={0} max={30} onChange={setRecurDelay} />
                  </div>
                  <p className="mb-1 flex-1 text-sm font-semibold text-ink-faint">
                    Skip a week and it waits instead of piling up missed days.
                  </p>
                </div>
              )}
            </div>
            {schedule === 'once' && (
              <div className="mt-3">
                <Toggle
                  checked={choreRepeat}
                  onChange={setChoreRepeat}
                  label="Repeat after completion (comes back every day)"
                />
              </div>
            )}
          </div>
          {editingChore !== 'new' && editingChore !== null && chores.length > 1 && (
            <div>
              <FieldLabel>Linked chores (complete together)</FieldLabel>
              <div className="flex flex-wrap gap-2">
                {chores
                  .filter((c) => c.id !== editingChore.id)
                  .map((c) => {
                    const on = choreLinks.includes(c.id)
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setChoreLinks(on ? choreLinks.filter((id) => id !== c.id) : [...choreLinks, c.id])
                        }
                        className={`pressable rounded-full border-2 px-4 py-2 text-base font-bold ${
                          on ? 'border-ember bg-ember/10 text-ember-deep' : 'border-line bg-card text-ink-soft'
                        }`}
                      >
                        {c.title}
                      </button>
                    )
                  })}
              </div>
            </div>
          )}
        </div>
      </Dialog>

      <Dialog
        open={editingReward !== null}
        onClose={() => setEditingReward(null)}
        title={editingReward === 'new' ? 'Add reward' : 'Edit reward'}
        footer={
          <>
            {editingReward !== 'new' && editingReward && (
              <BigButton
                variant="danger"
                onClick={() => {
                  rewardMutations.remove.mutate({ id: editingReward.id })
                  setEditingReward(null)
                }}
              >
                Delete
              </BigButton>
            )}
            <div className="flex-1" />
            <BigButton variant="ghost" onClick={() => setEditingReward(null)}>
              Cancel
            </BigButton>
            <BigButton onClick={saveReward} disabled={!rewardTitle.trim()}>
              Save
            </BigButton>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>Reward</FieldLabel>
            <OskInput value={rewardTitle} onChange={setRewardTitle} placeholder="e.g. Movie night pick" autoFocus={editingReward === 'new'} />
          </div>
          <EmojiField
            label="Picture — for the ones who read with their eyes"
            value={rewardIcon}
            onChange={setRewardIcon}
            choices={REWARD_EMOJI}
          />
          <div>
            <FieldLabel>Cost in stars</FieldLabel>
            <Stepper value={rewardCost} onChange={setRewardCost} min={1} max={999} />
          </div>
        </div>
      </Dialog>
    </div>
  )
}

function WeatherSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const search = useCitySearch()
  const [query, setQuery] = useState('')
  if (!settings) return null

  return (
    <div>
      <FieldLabel>Weather</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        {settings.weather ? (
          <div className="flex items-center gap-3">
            <span className="flex-1 text-lg font-bold">{settings.weather.label}</span>
            <button
              type="button"
              onClick={() => mutation.mutate({ weather: null })}
              className="pressable rounded-full border-2 border-ember-soft px-4 py-1.5 text-sm font-bold text-ember-deep"
            >
              Remove
            </button>
          </div>
        ) : (
          <p className="text-base font-semibold text-ink-soft">Pick a location to show the forecast in the header.</p>
        )}
        <div className="flex gap-2">
          <OskInput value={query} onChange={setQuery} placeholder="Search city…" className="flex-1" />
          <BigButton variant="ghost" onClick={() => search.mutate(query)} disabled={query.trim().length < 2 || search.isPending}>
            Search
          </BigButton>
        </div>
        {search.data && (
          <div className="flex flex-col gap-1.5">
            {search.data.length === 0 && <p className="text-sm font-bold text-ink-faint">No places found</p>}
            {search.data.map((city) => (
              <button
                key={`${city.lat},${city.lon}`}
                type="button"
                onClick={() => {
                  mutation.mutate({ weather: city })
                  search.reset()
                  setQuery('')
                }}
                className="pressable rounded-xl bg-card px-4 py-2.5 text-left text-base font-bold hover:bg-sun-soft"
              >
                {city.label}
              </button>
            ))}
          </div>
        )}
        <div>
          <FieldLabel>Units</FieldLabel>
          <SegmentedControl
            value={settings.temperatureUnit}
            onChange={(temperatureUnit) => mutation.mutate({ temperatureUnit })}
            options={[
              { value: 'f', label: '°F' },
              { value: 'c', label: '°C' }
            ]}
          />
        </div>
      </div>
    </div>
  )
}

function ParentalLockSection() {
  const { data: auth } = useAuthStatus()
  const authMutations = useAuthMutations()
  const [step, setStep] = useState<null | 'new' | 'confirm'>(null)
  const [firstPin, setFirstPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!auth) return null

  return (
    <div>
      <FieldLabel>Parental lock</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <p className="text-base font-semibold text-ink-soft">
          {auth.pinSet
            ? 'A PIN is required to open settings and manage calendars, people, and sync.'
            : 'Set a PIN so kids can use the calendar but not change settings.'}
        </p>
        <div className="flex gap-3">
          <BigButton
            variant="ghost"
            onClick={() => {
              setError(null)
              setStep('new')
            }}
          >
            {auth.pinSet ? 'Change PIN' : 'Set PIN'}
          </BigButton>
          {auth.pinSet && (
            <BigButton variant="danger" onClick={() => authMutations.setPin.mutate({ pin: null })}>
              Remove PIN
            </BigButton>
          )}
        </div>
      </div>

      <PinDialog
        open={step !== null}
        title={step === 'confirm' ? 'Enter it once more' : 'Choose a PIN (4–8 digits)'}
        error={error}
        onClose={() => setStep(null)}
        onSubmit={(pin) => {
          if (step === 'new') {
            setFirstPin(pin)
            setError(null)
            setStep('confirm')
          } else if (pin === firstPin) {
            authMutations.setPin.mutate({ pin })
            setStep(null)
          } else {
            setError("PINs didn't match — start again")
            setStep('new')
          }
        }}
      />
    </div>
  )
}

function CompanionSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const { data: status } = useCompanionStatus()
  const companionMutations = useCompanionMutations()
  const { data: appInfo } = useAppInfo()
  const [qr, setQr] = useState<{ url: string; dataUrl: string } | null>(null)
  const [code, setCode] = useState<{ code: string; expiresAt: string; urls: string[] } | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [portDraft, setPortDraft] = useState<string | null>(null)
  if (!settings) return null
  const companion = settings.companion

  const pair = async (): Promise<void> => {
    const { url } = await companionMutations.issueToken.mutateAsync(undefined)
    const dataUrl = await QRCode.toDataURL(url, { width: 480, margin: 1 })
    setQr({ url, dataUrl })
  }

  const pairComputer = async (): Promise<void> => {
    setCode(await companionMutations.pairCode.mutateAsync(undefined))
    setNow(Date.now())
  }

  // the digits on screen are only good for five minutes; count them down
  const secondsLeft = code === null ? 0 : Math.max(0, Math.round((Date.parse(code.expiresAt) - now) / 1000))
  useEffect(() => {
    if (code === null) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [code])

  const draftPort = portDraft === null ? companion.port : Number(portDraft)
  const portValid = Number.isInteger(draftPort) && draftPort >= 1024 && draftPort <= 65535

  return (
    <div>
      <FieldLabel>Companion app</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center gap-3">
          <span className="flex-1 text-base font-semibold text-ink-soft">
            Let phones on your home Wi-Fi edit lists, meals, and chores
          </span>
          <Toggle
            checked={companion.enabled}
            onChange={(enabled) => mutation.mutate({ companion: { ...companion, enabled } })}
            label="Companion app"
          />
        </div>

        {companion.enabled && (
          <>
            <div className="flex items-center gap-3">
              <span className="text-base font-bold text-ink-soft">Port</span>
              <div className="w-28">
                <OskInput
                  value={portDraft ?? String(companion.port)}
                  onChange={(v) => setPortDraft(v.replace(/\D/g, '').slice(0, 5))}
                  placeholder="8420"
                />
              </div>
              {portDraft !== null && draftPort !== companion.port && (
                <BigButton
                  variant="ghost"
                  disabled={!portValid}
                  onClick={() => {
                    mutation.mutate({ companion: { ...companion, port: draftPort } })
                    setPortDraft(null)
                  }}
                >
                  Apply
                </BigButton>
              )}
              <span className="flex-1 text-right text-sm font-semibold text-ink-faint">
                {status?.running
                  ? `Serving${status.urls[0] ? ` at ${status.urls[0]}` : ''}`
                  : (status?.lastError ?? 'Starting…')}
              </span>
            </div>

            <div className="flex gap-3">
              <BigButton onClick={() => void pair()} disabled={!status?.running}>
                Pair a phone
              </BigButton>
              <BigButton variant="ghost" onClick={() => void pairComputer()} disabled={!status?.running}>
                Pair a computer
              </BigButton>
              {(status?.pairedCount ?? 0) > 0 && (
                <BigButton variant="danger" onClick={() => companionMutations.unpairAll.mutate(undefined)}>
                  Unpair all devices ({status?.pairedCount})
                </BigButton>
              )}
            </div>
            <p className="text-sm font-semibold text-ink-faint">
              {appInfo?.platform === 'linux' ? (
                <>
                  If phones can't connect, open the port in the firewall:{' '}
                  <span className="font-mono font-bold">sudo ufw allow {companion.port}/tcp</span>
                </>
              ) : (
                "If phones can't connect, allow OpenSkyLight through Windows Firewall (Private networks)."
              )}
            </p>
          </>
        )}
      </div>

      <Dialog
        open={code !== null}
        onClose={() => setCode(null)}
        title="Pair a computer"
        footer={<BigButton onClick={() => setCode(null)}>Done</BigButton>}
      >
        {code && secondsLeft > 0 ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="max-w-sm text-base font-semibold text-ink-soft">
              On that computer, open{' '}
              <span className="font-extrabold break-all text-ink">{code.urls[0] ?? 'the display’s address'}</span>{' '}
              and type this code:
            </p>
            <div className="font-display text-6xl font-semibold tracking-[0.25em] tabular-nums">{code.code}</div>
            <p className="text-sm font-bold text-ink-faint">
              Good for {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')} — one device, used once.
            </p>
            {(code.urls.length ?? 0) > 1 && (
              <p className="max-w-sm text-xs font-semibold text-ink-faint">
                Wrong network? That computer may also reach the display at{' '}
                {code.urls.slice(1).map((u) => new URL(u).hostname).join(', ')}
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="max-w-sm text-base font-semibold text-ink-soft">
              That code has expired. Close this and ask for a new one.
            </p>
          </div>
        )}
      </Dialog>

      <Dialog open={qr !== null} onClose={() => setQr(null)} title="Scan with the phone's camera">
        {qr && (
          <div className="flex flex-col items-center gap-3">
            <img src={qr.dataUrl} alt="Pairing QR code" className="h-64 w-64 rounded-xl bg-white p-2" />
            <p className="max-w-sm text-center text-sm font-semibold break-all text-ink-faint">{qr.url}</p>
            {(status?.urls.length ?? 0) > 1 && (
              <p className="max-w-sm text-center text-xs font-semibold text-ink-faint">
                Wrong network? This computer is also reachable at{' '}
                {status?.urls.slice(1).map((u) => new URL(u).hostname).join(', ')}
              </p>
            )}
            <p className="max-w-sm text-center text-sm font-semibold text-ink-soft">
              Then use the phone browser's “Add to Home Screen” to keep it like an app. Each scan pairs one
              device — close this and pair again for the next phone.
            </p>
            <BigButton onClick={() => setQr(null)}>Done</BigButton>
          </div>
        )}
      </Dialog>
    </div>
  )
}

function minutesToHhMm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function hhMmToMinutes(s: string): number {
  const [h, m] = s.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

function BackupSection() {
  const queryClient = useQueryClient()
  const pushToast = useToasts((s) => s.push)
  const status = useQuery({
    queryKey: ['backupStatus'],
    queryFn: () => ipcInvoke('backup:getStatus', undefined)
  })
  const remote = useQuery({
    queryKey: ['backupRemote'],
    queryFn: () => ipcInvoke('backup:listRemote', undefined),
    staleTime: 60_000
  })
  const run = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: (_data, fn) => {
      void queryClient.invalidateQueries({ queryKey: ['backupStatus'] })
      void queryClient.invalidateQueries({ queryKey: ['backupRemote'] })
      void queryClient.invalidateQueries({ queryKey: ['people'] })
      void queryClient.invalidateQueries({ queryKey: ['calendars'] })
      void queryClient.invalidateQueries({ queryKey: ['occurrences'] })
      void queryClient.invalidateQueries({ queryKey: ['settings'] })
      fn === undefined // no-op to keep ts happy about the unused arg
    },
    onError: (err: Error) => pushToast(err.message)
  })
  const st = status.data
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
      <FieldLabel>Backup &amp; restore</FieldLabel>
      <p className="text-sm font-semibold text-ink-faint">
        Backs up the whole family dataset (people, events, chores, stars, lists, meals,
        and settings) as one JSON file. Credentials are never included — re-enter them on
        a new system. Automatic backups go to your WebDAV photo folder (backups/
        subfolder) once a day when it's connected.
      </p>
      {st?.lastAutoBackupAt && (
        <p className="text-sm font-bold text-ink-faint">
          Last auto-backup: {new Date(st.lastAutoBackupAt).toLocaleString()}
          {st.lastAutoBackupError ? ` · error: ${st.lastAutoBackupError}` : ''}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <BigButton
          variant="ghost"
          onClick={() => run.mutate(() => ipcInvoke('backup:exportToFile', undefined))}
          disabled={run.isPending}
        >
          Save backup to a file
        </BigButton>
        <BigButton
          variant="ghost"
          onClick={() => run.mutate(() => ipcInvoke('backup:uploadNow', undefined))}
          disabled={run.isPending}
        >
          Back up to Nextcloud now
        </BigButton>
        <BigButton
          variant="ghost"
          onClick={() => run.mutate(() => ipcInvoke('backup:restoreFromFile', undefined))}
          disabled={run.isPending}
        >
          Restore from a file
        </BigButton>
      </div>
      {remote.data && remote.data.length > 0 && (
        <div>
          <span className="mb-1 block text-xs font-extrabold text-ink-faint">
            BACKUPS ON NEXTCLOUD (newest first, max 30)
          </span>
          <div className="flex max-h-44 flex-col gap-1 overflow-y-auto">
            {remote.data.slice(0, 30).map((b) => (
              <div key={b.name} className="flex items-center gap-2 rounded-xl bg-card px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate text-sm font-bold">{b.name}</span>
                <span className="text-xs font-bold text-ink-faint">
                  {(b.size / 1024).toFixed(0)} KB
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm(`Restore ${b.name}? This replaces all current data.`)) {
                      run.mutate(() => ipcInvoke('backup:restoreFromRemote', { name: b.name }))
                    }
                  }}
                  className="pressable rounded-lg bg-ember px-3 py-1 text-sm font-extrabold text-white"
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Updates: the switch that decides whether a release may land on its own, and a
 * button for the person who would rather ask. A kiosk on a public wall is not
 * always somewhere a 3:30am install belongs, so the timer skips its checks when
 * the switch is off and the record keeps what it was asked.
 */
function UpdatesSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const { data: info } = useAppInfo()
  const pushToast = useToasts((s) => s.push)
  const [busy, setBusy] = useState(false)
  if (!settings) return null
  const updates = settings.updates

  const report = (res: Awaited<ReturnType<typeof ipcInvoke<'app:checkForUpdates'>>>): void => {
    switch (res.status) {
      case 'current':
        pushToast(`You are on the latest version (v${res.version ?? info?.version ?? '?'})`)
        break
      case 'available':
        pushToast(`v${res.version} is out. Turn on automatic updates to install it.`)
        break
      case 'downloading':
        pushToast(`v${res.version} is downloading; it installs overnight unless you restart now`)
        break
      case 'unsupported':
        pushToast('Updates arrive through the installed build, not a dev run')
        break
      default:
        pushToast(res.message ?? 'Could not reach GitHub')
    }
  }

  const checkNow = (): void => {
    setBusy(true)
    void ipcInvoke('app:checkForUpdates', undefined)
      .then(report)
      .catch((err: Error) => pushToast(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <div>
      <FieldLabel>Updates</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center gap-3">
          <span className="flex-1 text-base font-semibold text-ink-soft">
            Check every six hours and install overnight at 3:30am. Off means nothing is
            downloaded or installed unless you press the button.
          </span>
          <Toggle
            checked={updates.auto}
            onChange={(auto) => {
              mutation.mutate({ updates: { ...updates, auto } })
              if (auto) checkNow()
            }}
            label="Automatic updates"
          />
        </div>
        <div className="flex items-center gap-3">
          <span className="flex-1 text-sm font-bold text-ink-faint">
            {info ? `Running v${info.version}` : 'Version unknown'}
          </span>
          <BigButton variant="ghost" onClick={checkNow} disabled={busy}>
            {busy ? 'Checking…' : 'Check for updates'}
          </BigButton>
        </div>
      </div>
    </div>
  )
}

function DoorbellSection() {
  const pushToast = useToasts((s) => s.push)
  const queryClient = useQueryClient()
  const { data: cameras = [] } = useQuery({ queryKey: ['cameras'], queryFn: () => ipcInvoke('camera:list', undefined) })
  const status = useQuery({ queryKey: ['doorbellStatus'], queryFn: () => ipcInvoke('doorbell:getStatus', undefined) })
  const refresh = (): void => void queryClient.invalidateQueries({ queryKey: ['doorbellStatus'] })
  const setCamera = useMutation({
    mutationFn: (input: { cameraId: string | null }) => ipcInvoke('doorbell:setCamera', input),
    onSuccess: refresh
  })
  const rotate = useMutation({
    mutationFn: () => ipcInvoke('doorbell:rotateToken', undefined),
    onSuccess: refresh
  })
  const st = status.data
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
      <FieldLabel>Doorbell</FieldLabel>
      <p className="text-sm font-semibold text-ink-faint">
        When your UniFi doorbell rings, this display chimes and shows the door camera
        full-screen. In UniFi Protect: Alarm Manager → create an alarm → activity "Ring" →
        custom webhook, and paste the URL below. Requires the companion server to be running.
      </p>
      <div>
        <span className="mb-1 block text-xs font-extrabold text-ink-faint">DOORBELL CAMERA</span>
        <select
          value={st?.cameraId ?? ''}
          onChange={(e) => setCamera.mutate({ cameraId: e.target.value || null })}
          className="min-h-11 w-full rounded-xl border-2 border-line bg-card px-3 text-base font-bold"
          aria-label="Doorbell camera"
        >
          <option value="">None</option>
          {cameras.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {st?.webhookUrl ? (
        <div>
          <span className="mb-1 block text-xs font-extrabold text-ink-faint">WEBHOOK URL (paste into Protect)</span>
          <div className="flex items-center gap-2">
            <code
              data-selectable
              className="min-w-0 flex-1 overflow-x-auto rounded-xl bg-card p-3 text-sm font-bold"
            >
              {st.webhookUrl}
            </code>
            <BigButton
              variant="ghost"
              onClick={() => {
                // through main: the renderer's own clipboard write is a
                // permission the kiosk window does not grant, and it fails quietly
                void copyText(st.webhookUrl!)
                  .then(() => pushToast('Webhook URL copied'))
                  .catch(() => pushToast('Could not copy the URL'))
              }}
            >
              Copy
            </BigButton>
          </div>
        </div>
      ) : (
        <p className="text-sm font-semibold text-ink-faint">
          Only a token minted in this session can be shown again — a URL you pasted into Protect earlier keeps
          working. Create a new one to see it here; the old URL stops working when you do.
        </p>
      )}
      <BigButton variant="ghost" onClick={() => rotate.mutate(undefined)} disabled={rotate.isPending}>
        {st?.webhookUrl ? 'Rotate webhook URL (invalidates the old one)' : 'Create webhook URL'}
      </BigButton>
    </div>
  )
}

function AiImportSection() {
  const queryClient = useQueryClient()
  const ai = useAiImport()
  const { data: calendars = [] } = useCalendars()
  const status = useQuery({ queryKey: ['aiStatus'], queryFn: () => ipcInvoke('ai:getStatus', undefined) })
  const [endpointUrl, setEndpointUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [text, setText] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [drafts, setDrafts] = useState<AiEventDraft[] | null>(null)
  const writable = calendars.filter((c) => !c.readOnly)
  const pending = useQuery({
    queryKey: ['aiScanPending'],
    queryFn: () => ipcInvoke('aiScan:getPending', undefined),
    refetchInterval: 60_000
  })

  const attach = (): void => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/png,image/jpeg,image/webp,application/pdf'
    input.multiple = true
    input.onchange = async () => {
      const files = [...(input.files ?? [])].slice(0, 5 - images.length)
      const encoded: string[] = []
      for (const f of files) {
        const buf = await f.arrayBuffer()
        let bin = ''
        const bytes = new Uint8Array(buf)
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
        encoded.push(btoa(bin))
      }
      setImages((prev) => [...prev, ...encoded].slice(0, 5))
    }
    input.click()
  }

  const runImport = (): void => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    ai.importEvents.mutate(
      { text, images, tz },
      {
        onSuccess: (res) => {
          setDrafts(res.drafts)
          setText('')
          setImages([])
        }
      }
    )
  }

  const confirmDraft = (draft: AiEventDraft, keep: boolean): void => {
    if (!keep) {
      setDrafts((d) => (d ?? []).filter((x) => x !== draft))
      return
    }
    const cal = writable[0]
    if (!cal) return
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const start = draft.allDay
      ? new Date(`${draft.date}T00:00:00`).toISOString()
      : new Date(`${draft.date}T${draft.startTime}:00`).toISOString()
    const end = draft.allDay
      ? new Date(new Date(`${draft.date}T00:00:00`).getTime() + 86400000).toISOString()
      : draft.endTime
        ? new Date(`${draft.date}T${draft.endTime}:00`).toISOString()
        : new Date(new Date(`${draft.date}T${draft.startTime}:00`).getTime() + 3600000).toISOString()
    void ipcInvoke('events:create', {
      calendarId: cal.id,
      title: draft.title,
      location: draft.location,
      description: draft.description,
      start,
      end,
      tz: zone,
      allDay: draft.allDay,
      personIds: [],
      recurrence: draft.repeat ? { freq: draft.repeat } : null
    }).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['occurrences'] })
      setDrafts((d) => (d ?? []).filter((x) => x !== draft))
    })
  }

  const st = status.data
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
      <FieldLabel>AI import</FieldLabel>
      {st?.configured ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold text-ink-faint">
            {st.endpointUrl} · model {st.model}
          </p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste an email, schedule text, or add photos of flyers…"
            className="min-h-24 w-full rounded-xl border border-line bg-paper p-3 text-base font-semibold outline-none placeholder:text-ink-faint focus:border-ember"
          />
          <div className="flex items-center gap-3">
            <BigButton variant="ghost" onClick={attach} disabled={images.length >= 5}>
              Attach ({images.length}/5)
            </BigButton>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => ai.clearConfig.mutate(undefined)}
              className="pressable rounded-full border-2 border-ember-soft px-3 py-1 text-sm font-bold text-ember-deep"
            >
              Forget AI settings
            </button>
          </div>
          <BigButton
            onClick={runImport}
            disabled={(!text.trim() && images.length === 0) || ai.importEvents.isPending}
          >
            {ai.importEvents.isPending ? 'Thinking…' : 'Find events'}
          </BigButton>
          {ai.importEvents.isError && (
            <p className="text-sm font-bold text-ember-deep">{ai.importEvents.error.message}</p>
          )}
          {(pending.data ?? []).length > 0 && (
            <div className="rounded-xl bg-card p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="flex-1 text-sm font-extrabold text-ink-faint">
                  SCANNED FROM NEXTCLOUD ({(pending.data ?? []).reduce((n, p) => n + p.drafts.length, 0)} drafts)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void ipcInvoke('aiScan:clear', undefined).then(() =>
                      queryClient.invalidateQueries({ queryKey: ['aiScanPending'] })
                    )
                  }}
                  className="pressable rounded-lg px-2 py-1 text-sm font-extrabold text-ink-faint"
                >
                  Clear all
                </button>
              </div>
              {(pending.data ?? []).map((batch, bi) =>
                batch.drafts.map((d, di) => (
                  <div key={`${bi}-${di}`} className="flex items-center gap-2 border-b border-line/60 py-1.5 last:border-0">
                    <span className="min-w-0 flex-1 truncate text-sm font-bold">
                      {d.title}
                      <span className="ml-2 text-xs font-bold text-ink-faint">{batch.source}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void ipcInvoke('events:create', {
                          calendarId: writable[0].id,
                          title: d.title,
                          location: d.location,
                          description: d.description,
                          start: d.allDay
                            ? new Date(`${d.date}T00:00:00`).toISOString()
                            : new Date(`${d.date}T${d.startTime}:00`).toISOString(),
                          end: d.allDay
                            ? new Date(new Date(`${d.date}T00:00:00`).getTime() + 86400000).toISOString()
                            : d.endTime
                              ? new Date(`${d.date}T${d.endTime}:00`).toISOString()
                              : new Date(new Date(`${d.date}T${d.startTime}:00`).getTime() + 3600000).toISOString(),
                          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
                          allDay: d.allDay,
                          personIds: [],
                          recurrence: d.repeat ? { freq: d.repeat } : null
                        }).then(() => {
                          void ipcInvoke('aiScan:removeDraft', { batch: bi, index: di }).then(() => {
                            void queryClient.invalidateQueries({ queryKey: ['aiScanPending'] })
                          })
                          void queryClient.invalidateQueries({ queryKey: ['occurrences'] })
                        })
                      }}
                      disabled={writable.length === 0}
                      className="pressable rounded-lg bg-ember px-3 py-1 text-sm font-extrabold text-white disabled:opacity-40"
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void ipcInvoke('aiScan:removeDraft', { batch: bi, index: di }).then(() => {
                          void queryClient.invalidateQueries({ queryKey: ['aiScanPending'] })
                        })
                      }}
                      className="pressable rounded-lg bg-paper-deep px-3 py-1 text-sm font-extrabold text-ink-faint"
                    >
                      Discard
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-ink-faint">
            Any OpenAI-compatible endpoint works — your Mistral API key, or a LAN-hosted server
            (e.g. Ollama behind a reverse proxy). The key is stored encrypted on this device.
            Image and PDF inputs need a vision-capable model.
          </p>
          <OskInput value={endpointUrl} onChange={setEndpointUrl} placeholder="https://api.mistral.ai/v1/chat/completions" />
          <OskInput value={model} onChange={setModel} placeholder="Model (e.g. mistral-small-latest)" />
          <OskInput value={apiKey} onChange={setApiKey} placeholder="API key" />
          <BigButton
            onClick={() => ai.setConfig.mutate({ endpointUrl: endpointUrl.trim(), model: model.trim(), apiKey: apiKey.trim() })}
            disabled={!endpointUrl.trim() || !model.trim() || ai.setConfig.isPending}
          >
            {ai.setConfig.isPending ? 'Saving…' : 'Save AI settings'}
          </BigButton>
          {ai.setConfig.isError && <p className="text-sm font-bold text-ember-deep">{ai.setConfig.error.message}</p>}
        </div>
      )}

      <Dialog open={drafts !== null} onClose={() => setDrafts(null)} title="Review proposed events">
        <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
          {(drafts ?? []).length === 0 && <p>Nothing left to review.</p>}
          {(drafts ?? []).map((d, i) => (
            <div key={i} className="rounded-2xl bg-paper-deep/50 p-3">
              <div className="text-lg font-bold">{d.title}</div>
              <div className="text-sm font-bold text-ink-faint">
                {d.date}
                {d.allDay ? ' · all day' : ` · ${d.startTime ?? ''}–${d.endTime ?? ''}`}
                {d.repeat ? ` · repeats ${d.repeat}` : ''}
                {d.location ? ` · ${d.location}` : ''}
              </div>
              {d.note && <div className="mt-1 text-sm font-semibold text-ember-deep">⚠ {d.note}</div>}
              <div className="mt-2 flex gap-2">
                <BigButton variant="ghost" onClick={() => confirmDraft(d, false)}>Discard</BigButton>
                <span className="flex-1" />
                <BigButton onClick={() => confirmDraft(d, true)} disabled={writable.length === 0}>
                  Add to calendar
                </BigButton>
              </div>
            </div>
          ))}
        </div>
      </Dialog>
    </div>
  )
}

function WebdavPhotosSection() {
  const queryClient = useQueryClient()
  const { data: settings } = useSettings()
  const webdav = useWebdavMutations()
  const status = useQuery({
    queryKey: ['webdavStatus'],
    queryFn: () => ipcInvoke('webdav:getStatus', undefined),
    refetchInterval: 30_000
  })
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  if (!settings) return null
  const st = status.data
  const connect = (): void => {
    webdav.connect.mutate(
      { url: url.trim(), username: username.trim(), password },
      {
        onSuccess: () => {
          setUrl('')
          setUsername('')
          setPassword('')
          void queryClient.invalidateQueries({ queryKey: ['webdavStatus'] })
        }
      }
    )
  }
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
      <div className="flex items-center gap-2">
        <FieldLabel>Photos from Nextcloud (WebDAV)</FieldLabel>
        <span className="flex-1" />
        {st?.configured && (
          <button
            type="button"
            onClick={() => {
              webdav.disconnect.mutate(undefined, {
                onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['webdavStatus'] })
              })
            }}
            className="pressable rounded-full border-2 border-ember-soft px-3 py-1 text-sm font-bold text-ember-deep"
          >
            Disconnect
          </button>
        )}
      </div>
      {st?.configured ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-ink-faint">
            {st.url} · {st.cachedCount} photo{st.cachedCount === 1 ? '' : 's'} on the display
            {st.lastSyncedAt ? ` · synced ${new Date(st.lastSyncedAt).toLocaleString()}` : ''}
          </p>
          {st.lastError && <p className="text-sm font-bold text-ember-deep">{st.lastError}</p>}
          <div>
            <BigButton
              variant="ghost"
              onClick={() => {
                webdav.syncNow.mutate(undefined, {
                  onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['webdavStatus'] })
                })
              }}
              disabled={webdav.syncNow.isPending}
            >
              {webdav.syncNow.isPending ? 'Syncing…' : 'Sync photos now'}
            </BigButton>
          </div>
          <p className="text-sm font-semibold text-ink-faint">
            Photos land on the screensaver automatically. The paired phone can add photos from its Calendar tab.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-ink-faint">
            Point the screensaver at a folder on your Nextcloud (e.g.
            https://cloud.example.com/remote.php/dav/files/user/Photos). Use an app password.
            The kiosk pulls new photos automatically; phones upload through this connection.
          </p>
          <OskInput value={url} onChange={setUrl} placeholder="https://cloud.example.com/remote.php/dav/files/alice/Photos" />
          <OskInput value={username} onChange={setUsername} placeholder="Username" />
          <OskInput value={password} onChange={setPassword} placeholder="App password" />
          <BigButton onClick={connect} disabled={!url.trim() || !username.trim() || !password || webdav.connect.isPending}>
            {webdav.connect.isPending ? 'Connecting…' : 'Connect photo folder'}
          </BigButton>
          {webdav.connect.isError && (
            <p className="text-sm font-bold text-ember-deep">{webdav.connect.error.message}</p>
          )}
        </div>
      )}
    </div>
  )
}

/** Photos from an Immich server — the newest previews pull into the screensaver rotation. */
function ImmichPhotosSection() {
  const queryClient = useQueryClient()
  const { data: settings } = useSettings()
  const immich = useImmichMutations()
  const status = useQuery({
    queryKey: ['immichStatus'],
    queryFn: () => ipcInvoke('immich:getStatus', undefined),
    refetchInterval: 30_000
  })
  const [url, setUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  if (!settings) return null
  const st = status.data
  const connect = (): void => {
    immich.connect.mutate(
      { url: url.trim(), apiKey: apiKey.trim() },
      {
        onSuccess: () => {
          setUrl('')
          setApiKey('')
          void queryClient.invalidateQueries({ queryKey: ['immichStatus'] })
        }
      }
    )
  }
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
      <div className="flex items-center gap-2">
        <FieldLabel>Photos from Immich</FieldLabel>
        <span className="flex-1" />
        {st?.configured && (
          <button
            type="button"
            onClick={() => {
              immich.disconnect.mutate(undefined, {
                onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['immichStatus'] })
              })
            }}
            className="pressable rounded-full border-2 border-ember-soft px-3 py-1 text-sm font-bold text-ember-deep"
          >
            Disconnect
          </button>
        )}
      </div>
      {st?.configured ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-ink-faint">
            {st.url} · {st.cachedCount} photo{st.cachedCount === 1 ? '' : 's'} on the display
            {st.lastSyncedAt ? ` · synced ${new Date(st.lastSyncedAt).toLocaleString()}` : ''}
          </p>
          {st.lastError && <p className="text-sm font-bold text-ember-deep">{st.lastError}</p>}
          <div>
            <BigButton
              variant="ghost"
              onClick={() => {
                immich.syncNow.mutate(undefined, {
                  onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['immichStatus'] })
                })
              }}
              disabled={immich.syncNow.isPending}
            >
              {immich.syncNow.isPending ? 'Syncing…' : 'Sync photos now'}
            </BigButton>
          </div>
          <p className="text-sm font-semibold text-ink-faint">
            The newest photos pull automatically and rotate in next to the WebDAV and folder photos.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold text-ink-faint">
            Point the screensaver at your Immich server (e.g. http://10.0.1.230:2283) with an API key
            from Immich's user settings. The newest photos pull automatically; videos stay on Immich.
          </p>
          <OskInput value={url} onChange={setUrl} placeholder="http://immich.example.com:2283" />
          <OskInput value={apiKey} onChange={setApiKey} placeholder="API key" />
          <BigButton onClick={connect} disabled={!url.trim() || !apiKey.trim() || immich.connect.isPending}>
            {immich.connect.isPending ? 'Connecting…' : 'Connect Immich'}
          </BigButton>
          {immich.connect.isError && (
            <p className="text-sm font-bold text-ember-deep">{immich.connect.error.message}</p>
          )}
        </div>
      )}
    </div>
  )
}

/** Albums (subfolders) to include, and a caption for each file — sidecar-written. */
function ScreensaverMediaSection({ folder }: { folder: string | null }) {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const queryClient = useQueryClient()
  const { data: albums = [] } = useQuery({
    queryKey: ['screensaverAlbums'],
    queryFn: () => ipcInvoke('screensaver:listAlbums', undefined),
    enabled: folder !== null
  })
  const { data: media = [] } = useQuery({
    queryKey: ['screensaverPhotos'],
    queryFn: () => ipcInvoke('screensaver:listMedia', undefined),
    enabled: folder !== null
  })
  if (!settings || folder === null) return null
  const enabled = settings.screensaver.albums

  const saveCaption = (name: string, caption: string): void => {
    void ipcInvoke('screensaver:setCaption', { name, caption }).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['screensaverPhotos'] })
    })
  }

  if (media.length === 0) {
    return (
      <p className="text-sm font-semibold text-ink-faint">
        No photos or videos in that folder yet. Subfolders become albums; a caption is saved in a
        text file beside the photo.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {albums.length > 0 && (
        <div>
          <FieldLabel>Albums</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {albums.map((album) => {
              const on = enabled.length === 0 || enabled.includes(album)
              return (
                <button
                  key={album}
                  type="button"
                  onClick={() => {
                    const next = on
                      ? // switching one off from "all" means listing the others
                        albums.filter((a) => a !== album && (enabled.length === 0 || enabled.includes(a)))
                      : [...enabled, album]
                    mutation.mutate({ screensaver: { ...settings.screensaver, albums: next } })
                  }}
                  className={`pressable min-h-11 rounded-full px-4 text-sm font-extrabold ${
                    on ? 'bg-ink text-paper' : 'bg-paper-deep text-ink-soft'
                  }`}
                >
                  {album}
                </button>
              )
            })}
          </div>
        </div>
      )}
      <div>
        <FieldLabel>Captions</FieldLabel>
        <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
          {media.slice(0, 12).map((item) => (
            <div key={item.url} className="flex items-center gap-3 rounded-2xl bg-paper-deep/40 p-2">
              <span className="w-40 shrink-0 truncate text-xs font-bold text-ink-faint">
                {item.album ? `${item.album}/` : ''}
                {item.name}
                {item.kind === 'video' ? ' · video' : ''}
              </span>
              <input
                defaultValue={item.caption ?? ''}
                placeholder="Add a caption"
                onBlur={(event) => saveCaption(item.album ? `${item.album}/${item.name}` : item.name, event.target.value)}
                className="min-h-10 min-w-0 flex-1 rounded-xl bg-card px-3 text-sm font-semibold text-ink ring-1 ring-line"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function ScreensaverSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  if (!settings) return null
  const ss = settings.screensaver

  const pickFolder = async (): Promise<void> => {
    await ipcInvoke('screensaver:pickFolder', undefined)
    // folder is stored main-side; refresh settings
    mutation.mutate({})
  }

  return (
    <div>
      <FieldLabel>Photo screensaver</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-base font-bold text-ink-soft">
            {ss.folder ?? 'No photo folder chosen'}
          </span>
          <button
            type="button"
            onClick={() => void pickFolder()}
            className="pressable rounded-full border-2 border-line bg-card px-4 py-1.5 text-sm font-bold text-ink-soft"
          >
            Choose folder
          </button>
        </div>
        <div className="flex items-end gap-6">
          <div>
            <FieldLabel>Starts after (minutes idle)</FieldLabel>
            <Stepper
              value={ss.idleMinutes}
              min={1}
              max={120}
              onChange={(idleMinutes) => mutation.mutate({ screensaver: { ...ss, idleMinutes } })}
            />
          </div>
          <div className="flex-1" />
          <BigButton
            variant="ghost"
            disabled={!ss.folder}
            onClick={() => void ipcInvoke('kiosk:previewScreensaver', undefined)}
          >
            Preview
          </BigButton>
        </div>
        <ScreensaverMediaSection folder={ss.folder} />
      </div>
    </div>
  )
}

function SleepSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  if (!settings) return null
  const sleep = settings.sleep
  return (
    <div>
      <FieldLabel>Sleep schedule</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center gap-3">
          <span className="flex-1 text-base font-semibold text-ink-soft">
            Turn the screen dark overnight; tap to wake.
          </span>
          <Toggle checked={sleep.enabled} onChange={(enabled) => mutation.mutate({ sleep: { ...sleep, enabled } })} label="Sleep mode" />
        </div>
        {sleep.enabled && (
          <div className="grid grid-cols-2 gap-4">
            <TimeField
              label="Sleep at"
              minutes={hhMmToMinutes(sleep.start)}
              timeFormat={settings.timeFormat}
              onChange={(m) => mutation.mutate({ sleep: { ...sleep, start: minutesToHhMm(m) } })}
            />
            <TimeField
              label="Wake at"
              minutes={hhMmToMinutes(sleep.end)}
              timeFormat={settings.timeFormat}
              onChange={(m) => mutation.mutate({ sleep: { ...sleep, end: minutesToHhMm(m) } })}
            />
          </div>
        )}
      </div>
    </div>
  )
}

function GroceriesSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (settings) setUrl(settings.groceries.storeBaseUrl)
  }, [settings])
  if (!settings) return null
  return (
    <div>
      <FieldLabel>Groceries — order handoff store</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <p className="text-sm font-semibold text-ink-faint">
          The Groceries screen prepares the weekly order and hands it off to your store's site (Fry's runs on
          Kroger). Items are never placed into a cart automatically — you finish the order in the store app or
          site through the per-item search links.
        </p>
        <div className="flex gap-2">
          <OskInput value={url} onChange={setUrl} placeholder="https://www.kroger.com" className="flex-1" />
          <BigButton
            variant="ghost"
            disabled={!url.trim()}
            onClick={() => mutation.mutate({ groceries: { storeBaseUrl: normalizeStoreBaseUrl(url) } })}
          >
            Save
          </BigButton>
        </div>
      </div>
    </div>
  )
}

function NightDimmingSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  if (!settings) return null
  const nd = settings.nightDimming
  return (
    <div>
      <FieldLabel>Night dimming</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center gap-3">
          <span className="flex-1 text-base font-semibold text-ink-soft">
            Dim the screen during these hours — softer than full sleep, still readable.
          </span>
          <Toggle checked={nd.enabled} onChange={(enabled) => mutation.mutate({ nightDimming: { ...nd, enabled } })} label="Night dimming" />
        </div>
        {nd.enabled && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <TimeField
                label="Dim at"
                minutes={hhMmToMinutes(nd.start)}
                timeFormat={settings.timeFormat}
                onChange={(m) => mutation.mutate({ nightDimming: { ...nd, start: minutesToHhMm(m) } })}
              />
              <TimeField
                label="Brighten at"
                minutes={hhMmToMinutes(nd.end)}
                timeFormat={settings.timeFormat}
                onChange={(m) => mutation.mutate({ nightDimming: { ...nd, end: minutesToHhMm(m) } })}
              />
            </div>
            <div>
              <FieldLabel>Brightness ({nd.level}%)</FieldLabel>
              <input
                type="range"
                min={10}
                max={90}
                step={5}
                value={nd.level}
                onChange={(e) => mutation.mutate({ nightDimming: { ...nd, level: Number(e.target.value) } })}
                className="w-full accent-[var(--color-ember)]"
                aria-label="Dimming level"
              />
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** One palette as two halves — light on the left, dark on the right. */
function PaletteSwatch({ theme }: { theme: PaletteTheme }) {
  return (
    <div className="flex h-12 overflow-hidden rounded-xl ring-1 ring-black/10" aria-hidden>
      {([theme.light, theme.dark] as const).map((c, i) => (
        <div key={i} className="flex flex-1 items-center gap-1.5 p-2" style={{ background: c.paper }}>
          <span className="h-4 w-4 rounded-full" style={{ background: c.ember }} />
          <span className="h-4 w-4 rounded-full" style={{ background: c.sun }} />
          <span className="h-4 flex-1 rounded" style={{ background: c.card }} />
        </div>
      ))}
    </div>
  )
}

function PaletteOption({
  theme,
  selected,
  name,
  hint,
  onClick
}: {
  theme: PaletteTheme
  selected: boolean
  name: string
  hint: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`pressable rounded-2xl border-2 p-2 text-left transition-colors ${
        selected ? 'border-ember' : 'border-line'
      }`}
    >
      <PaletteSwatch theme={theme} />
      <div className="mt-1.5 px-0.5">
        <div className="text-sm font-extrabold text-ink">{name}</div>
        <div className="text-xs font-semibold text-ink-faint">{hint}</div>
      </div>
    </button>
  )
}

/** Lead times offered for event nudges, in minutes (0 = as it starts). */
const LEAD_OPTIONS = [0, 5, 10, 15, 30, 60, 120]

/** Text size, seasonal trimmings, and the built-in holiday calendar. */
function DisplaySection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const queryClient = useQueryClient()
  const pushToast = useToasts((st) => st.push)
  const [busy, setBusy] = useState(false)
  if (!settings) return null
  const display = settings.display

  const addHolidays = (): void => {
    setBusy(true)
    void ipcInvoke('calendars:addUsHolidays', undefined)
      .then((res) => {
        pushToast(
          res.created > 0
            ? `Added ${res.created} US holidays to your calendar`
            : 'US holidays are already up to date'
        )
        void queryClient.invalidateQueries({ queryKey: ['occurrences'] })
        void queryClient.invalidateQueries({ queryKey: ['calendars'] })
      })
      .finally(() => setBusy(false))
  }

  return (
    <div>
      <FieldLabel>Display</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div>
          <FieldLabel>Text size</FieldLabel>
          <SegmentedControl
            value={display.textScale}
            onChange={(textScale) => mutation.mutate({ display: { ...display, textScale } })}
            options={[
              { value: 'small', label: 'Small' },
              { value: 'medium', label: 'Medium' },
              { value: 'large', label: 'Large' }
            ]}
          />
        </div>
        <div className="flex items-center gap-3">
          <span className="flex-1 text-base font-semibold text-ink-soft">
            A US holidays calendar you can hide like any other — no download, no account.
          </span>
          <BigButton variant="ghost" onClick={addHolidays} disabled={busy}>
            {busy ? 'Adding…' : 'Add US holidays'}
          </BigButton>
        </div>
      </div>
    </div>
  )
}

/** How far ahead a countdown starts showing; null = immediately. */
const COUNTDOWN_LEADS: Array<{ value: number | null; label: string }> = [
  { value: 90, label: '3 months' },
  { value: 30, label: '1 month' },
  { value: null, label: 'Always' }
]

/**
 * Messages: leave a note for the whole house and it takes over the display
 * until someone taps OK. The phone app is the usual way in; this is for when
 * you are standing at the calendar.
 */
function MessagesSection() {
  const { data: settings } = useSettings()
  const settingsMutation = useSettingsMutation()
  const { data: messages = [] } = useMessages()
  const { data: people = [] } = usePeople()
  const mutations = useMessageMutations()
  const [body, setBody] = useState('')
  const [personId, setPersonId] = useState<string | null>(null)

  if (!settings) return null
  const send = (): void => {
    if (body.trim().length === 0) return
    mutations.create.mutate({ body: body.trim(), personId }, { onSuccess: () => setBody('') })
  }

  return (
    <div>
      <FieldLabel>Messages</FieldLabel>
      <div className="flex flex-col gap-3">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Leftovers are in the fridge — home by seven"
          className="min-h-24 w-full rounded-2xl bg-card p-4 text-base font-semibold text-ink ring-1 ring-line"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPersonId(null)}
            className={`pressable min-h-11 rounded-full px-4 text-sm font-extrabold ${
              personId === null ? 'bg-ink text-paper' : 'bg-paper-deep text-ink-soft'
            }`}
          >
            From the house
          </button>
          {people.map((person) => (
            <button
              key={person.id}
              type="button"
              onClick={() => setPersonId(person.id)}
              className={`pressable min-h-11 rounded-full px-4 text-sm font-extrabold ${
                personId === person.id ? 'text-white' : 'bg-paper-deep text-ink-soft'
              }`}
              style={personId === person.id ? { backgroundColor: person.color } : undefined}
            >
              {person.name}
            </button>
          ))}
          <BigButton onClick={send} disabled={body.trim().length === 0}>
            Show it now
          </BigButton>
        </div>
        <Toggle
          checked={settings.messages.speakOnArrival}
          onChange={(speakOnArrival) => settingsMutation.mutate({ messages: { speakOnArrival } })}
          label="Read messages out loud when they arrive"
        />
        {messages.length > 0 && (
          <div className="flex flex-col gap-2">
            {messages.slice(0, 6).map((message) => {
              const from = people.find((p) => p.id === message.personId)
              return (
                <div key={message.id} className="flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-bold text-ink">{message.body}</div>
                    <div className="text-xs font-bold text-ink-faint">
                      {from ? `${from.name} · ` : ''}
                      {message.dismissedAt ? 'seen' : 'waiting'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => mutations.remove.mutate({ id: message.id })}
                    className="pressable min-h-10 rounded-xl px-3 text-sm font-extrabold text-ink-soft"
                  >
                    Delete
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

function CountdownSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  if (!settings) return null
  const lead = settings.countdowns.leadDays
  return (
    <div>
      <FieldLabel>Countdowns</FieldLabel>
      <div className="flex flex-wrap gap-2">
        {COUNTDOWN_LEADS.map((opt) => (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => mutation.mutate({ countdowns: { leadDays: opt.value } })}
            className={`pressable min-h-11 rounded-full px-4 text-sm font-extrabold ${
              lead === opt.value ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-sm font-semibold text-ink-faint">
        Tap the countdown strip under the header for the full list. An event becomes a countdown in its editor.
      </p>
    </div>
  )
}

function EventReminderSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  if (!settings) return null
  const config = settings.eventReminders
  return (
    <div>
      <FieldLabel>Event reminders</FieldLabel>
      {/* Two switches, named. Unlabelled, the pair read as one control and the
          right one looked dead — it is the chime, which only speaks when a nudge
          fires, so with nudges off it has nothing to do. */}
      <div className="flex flex-col gap-2 rounded-2xl bg-paper-deep/50 p-3">
        <Toggle
          checked={config.enabled}
          onChange={(enabled) => mutation.mutate({ eventReminders: { ...config, enabled } })}
          caption="Nudge before an event"
          hint="The display says what is coming up, before it starts."
        />
        <Toggle
          checked={config.chime}
          disabled={!config.enabled}
          onChange={(chime) => mutation.mutate({ eventReminders: { ...config, chime } })}
          caption="Chime with the nudge"
          hint={config.enabled ? 'A sound as the nudge appears.' : 'Needs nudges on.'}
        />
      </div>
      {config.enabled && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            {LEAD_OPTIONS.map((minutes) => {
              const on = config.minutesBefore === minutes
              return (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => mutation.mutate({ eventReminders: { ...config, minutesBefore: minutes } })}
                  className={`pressable min-h-11 rounded-full px-4 text-sm font-extrabold ${
                    on ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                  }`}
                >
                  {minutes === 0 ? 'At start' : `${minutes} min`}
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-sm font-semibold text-ink-faint">
            The family default. Any single event can override it or turn it off.
          </p>
        </>
      )}
    </div>
  )
}

/**
 * The colours under light/dark. 'Automatic' follows the seasons in
 * @shared/themes, so October is pumpkin without anyone remembering to switch.
 */
function PaletteSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const active = useActivePalette()
  if (!settings || !active) return null
  return (
    <div>
      <FieldLabel>Theme</FieldLabel>
      <div className="grid grid-cols-2 gap-3 min-[1500px]:grid-cols-3">
        <PaletteOption
          theme={active}
          selected={settings.palette === 'auto'}
          name="Automatic"
          hint={`Match the season — ${active.name.toLowerCase()} right now`}
          onClick={() => mutation.mutate({ palette: 'auto' })}
        />
        {THEMES.map((theme) => (
          <PaletteOption
            key={theme.id}
            theme={theme}
            selected={settings.palette === theme.id}
            name={theme.name}
            hint={theme.hint}
            onClick={() => mutation.mutate({ palette: theme.id })}
          />
        ))}
      </div>
    </div>
  )
}

function GeneralTab() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  if (!settings) return null
  return (
    <div className="flex max-w-xl flex-col gap-6">
      <div>
        <FieldLabel>Appearance</FieldLabel>
        <SegmentedControl
          value={settings.theme}
          onChange={(theme) => mutation.mutate({ theme })}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'auto', label: 'Sunset to sunrise' }
          ]}
        />
        {settings.theme === 'auto' && (
          <p className="mt-2 text-sm font-semibold text-ink-faint">
            {settings.weather
              ? `Sun times computed for ${settings.weather.label}.`
              : 'No location set — using 7:00 pm to 7:00 am. Pick a weather location below for real sun times.'}
          </p>
        )}
      </div>
      <PaletteSection />
      <EventReminderSection />
      <CountdownSection />
      <MessagesSection />
      <DisplaySection />
      <WeatherSection />
      <ScreensaverSection />
      <WebdavPhotosSection />
      <ImmichPhotosSection />
      <UnifiSection />
      <AiImportSection />
      <DoorbellSection />
      <BackupSection />
      <UpdatesSection />
      <SleepSection />
      <NightDimmingSection />
      <ParentalLockSection />
      <CompanionSection />
      <GroceriesSection />
      <div>
        <FieldLabel>Main screen — where the display wakes up</FieldLabel>
        <div className="flex flex-wrap gap-2">
          {VIEWS.map((screen) => {
            const on = settings.defaultView === screen.value
            return (
              <button
                key={screen.value}
                type="button"
                aria-pressed={on}
                onClick={() => mutation.mutate({ defaultView: screen.value })}
                className={`pressable rounded-full px-3 py-2 text-sm font-extrabold ${
                  on ? 'bg-ember text-white' : 'bg-card text-ink-soft'
                }`}
              >
                {screen.label}
              </button>
            )
          })}
        </div>
      </div>
      <div>
        <FieldLabel>Week starts on</FieldLabel>
        <SegmentedControl
          value={String(settings.weekStartsOn) as '0' | '1'}
          onChange={(v) => mutation.mutate({ weekStartsOn: Number(v) as 0 | 1 })}
          options={[
            { value: '0', label: 'Sunday' },
            { value: '1', label: 'Monday' }
          ]}
        />
      </div>
      <div>
        <FieldLabel>Calendar sync interval</FieldLabel>
        <SegmentedControl
          value={String(settings.syncIntervalMinutes) as '5' | '15' | '30' | '60'}
          onChange={(v) => mutation.mutate({ syncIntervalMinutes: Number(v) })}
          options={[
            { value: '5', label: '5 min' },
            { value: '15', label: '15 min' },
            { value: '30', label: '30 min' },
            { value: '60', label: '1 hour' }
          ]}
        />
      </div>
      <div>
        <FieldLabel>Time format</FieldLabel>
        <SegmentedControl
          value={settings.timeFormat}
          onChange={(timeFormat) => mutation.mutate({ timeFormat })}
          options={[
            { value: '12h', label: '12-hour' },
            { value: '24h', label: '24-hour' }
          ]}
        />
      </div>
      <div className="flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <span className="flex-1 text-base font-semibold text-ink-soft">
          Launch OpenSkyLight when the computer starts (installed app only)
        </span>
        <Toggle
          checked={settings.launchOnStartup}
          onChange={(launchOnStartup) => mutation.mutate({ launchOnStartup })}
          label="Launch on startup"
        />
      </div>
    </div>
  )
}
