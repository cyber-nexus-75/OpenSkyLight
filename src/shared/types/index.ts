export type PersonRole = 'parent' | 'child'

export interface PersonDto {
  id: string
  name: string
  color: string
  role: PersonRole
  sortOrder: number
  /** osl-avatar:// URL, or null when the person has no photo (renderer falls back to initials) */
  avatarUrl: string | null
  /** birthday as MM-DD; null = not set */
  birthday: string | null
  /** birth year for age display; null = hide age */
  birthYear: number | null
}

export interface PersonCreateInput {
  name: string
  color: string
  role: PersonRole
}

export interface PersonUpdateInput {
  id: string
  name?: string
  color?: string
  role?: PersonRole
  sortOrder?: number
  /** MM-DD or null to clear; undefined = leave unchanged */
  birthday?: string | null
  /** null clears; undefined = leave unchanged */
  birthYear?: number | null
}

/** Raw avatar upload: PNG/JPEG image bytes, base64-encoded. Main resizes to 256x256. */
export interface AvatarSetInput {
  personId: string
  data: string
}

export type CalendarProvider = 'local' | 'ics' | 'caldav'

export interface CalendarDto {
  id: string
  provider: CalendarProvider
  name: string
  color: string
  readOnly: boolean
  visible: boolean
  /** per-person calendar mapping (caldav): events inherit this person's assignment */
  personId: string | null
}

export interface CalendarCreateInput {
  name: string
  color: string
}

export interface CalendarUpdateInput {
  id: string
  name?: string
  color?: string
  visible?: boolean
}

export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly' | 'yearly'

/** Simplified recurrence model used by the UI; converted to/from RRULE strings. */
export interface RecurrenceInput {
  freq: RecurrenceFreq
  interval?: number
  /** 0 = Monday ... 6 = Sunday (rrule convention) */
  byWeekdays?: number[]
  /** ISO date (inclusive last day the rule applies) */
  untilDate?: string
  count?: number
}

export type EventStatus = 'confirmed' | 'cancelled'

export interface EventDto {
  id: string
  calendarId: string
  title: string
  description: string | null
  location: string | null
  /** UTC ISO instant */
  startAt: string
  endAt: string
  /** IANA zone the event was created in */
  tz: string
  allDay: boolean
  rrule: string | null
  recurrence: RecurrenceInput | null
  recurringEventId: string | null
  originalStartAt: string | null
  status: EventStatus
  readOnly: boolean
  personIds: string[]
  /** minutes before start; null = use the family default, -1 = no reminder */
  reminderMinutes: number | null
  countdown: boolean
  /** overrides the guessed emoji; null = guess from the title */
  countdownEmoji: string | null
}

export interface OccurrenceDto {
  /** Unique per occurrence: `${eventId}|${occurrenceStart}` */
  key: string
  /** Row that holds this occurrence's data (exception row id if overridden) */
  eventId: string
  /** Master series row id (= eventId when not an exception) */
  masterId: string
  calendarId: string
  title: string
  location: string | null
  /** UTC ISO instants */
  start: string
  end: string
  allDay: boolean
  isRecurring: boolean
  readOnly: boolean
  /** minutes before start; null = family default, -1 = no reminder */
  reminderMinutes: number | null
  countdown: boolean
  countdownEmoji: string | null
  /** Original (pre-override) start; the key used for `this`/`following` edits */
  occurrenceStart: string
  personIds: string[]
}

export interface EventPatch {
  title?: string
  description?: string | null
  location?: string | null
  start?: string
  end?: string
  tz?: string
  allDay?: boolean
  personIds?: string[]
  /** minutes before start; null = family default, -1 = off */
  reminderMinutes?: number | null
  countdown?: boolean
  countdownEmoji?: string | null
  /** undefined = leave unchanged; null = remove recurrence */
  recurrence?: RecurrenceInput | null
}

export interface EventCreateInput {
  calendarId: string
  title: string
  description?: string | null
  location?: string | null
  start: string
  end: string
  tz: string
  allDay: boolean
  personIds: string[]
  /** minutes before start; null/omitted = family default, -1 = off */
  reminderMinutes?: number | null
  countdown?: boolean
  countdownEmoji?: string | null
  recurrence?: RecurrenceInput | null
}

/** One AI-proposed event, shown on a review screen — never auto-committed. */
export interface AiEventDraft {
  title: string
  /** ISO date (yyyy-MM-dd) the draft lands on */
  date: string
  /** 24h local time, e.g. '16:30'; null = all-day */
  startTime: string | null
  endTime: string | null
  allDay: boolean
  location: string | null
  description: string | null
  /** recurrence freq the model proposed, if any */
  repeat: 'daily' | 'weekly' | 'monthly' | 'yearly' | null
  /** model's own note about what it was unsure of */
  note: string | null
}

export type EditScope = 'this' | 'following' | 'all'

export interface EventUpdateInput {
  id: string
  scope: EditScope
  /** Required when scope is 'this' or 'following' on a recurring event */
  occurrenceStart?: string
  changes: EventPatch
}

export interface EventDeleteInput {
  id: string
  scope: EditScope
  occurrenceStart?: string
}

export type CalendarViewKind =
  | 'home'
  | 'day'
  | 'week'
  | 'month'
  | 'agenda'
  | 'chores'
  | 'tasks'
  | 'lists'
  | 'groceries'
  | 'reminders'
  | 'rewards'
  | 'recipes'
  | 'assistant'

export type HomeTileType =
  | 'todayEvents'
  | 'weekAgenda'
  | 'weather'
  | 'choresProgress'
  | 'starBalances'
  | 'list'
  | 'meals'
  | 'clock'
  | 'photo'
  | 'news'
  | 'camera'
  | 'birdnet'
  | 'timer'
  | 'birthdays'
  | 'wallnote'
  | 'whiteboard'
  | 'reminders'
  | 'rewards'
  | 'groceries'
  | 'tasks'
  | 'assistant'

export interface HomeTileConfig {
  /** 'list' tiles: which list to show */
  listId?: string
  /** 'news' tiles: which preset feed (see shared/rss.ts) */
  feedId?: string
  /** 'camera' tiles: which configured camera to stream */
  cameraId?: string
  /** 'camera' tiles: 'auto' follows the UniFi camera with the newest motion event */
  cameraMode?: string
  /** 'birdnet' tiles: the BirdNET-Go base URL on the LAN */
  birdnetUrl?: string
}

export interface CameraDto {
  id: string
  name: string
  /** the saved stream URL could not be decrypted — the camera must be re-added */
  needsUrl?: boolean
}

export interface HomeTile {
  id: string
  type: HomeTileType
  /** grid cell coords (0-based) and spans */
  x: number
  y: number
  w: number
  h: number
  config?: HomeTileConfig
}

export type ListKind = 'grocery' | 'todo' | 'custom'

export interface ListItemDto {
  id: string
  text: string
  checked: boolean
  sortOrder: number
}

export interface ListDto {
  id: string
  name: string
  color: string
  kind: ListKind
  items: ListItemDto[]
}

export type MealSlotKind = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export const MEAL_SLOTS: MealSlotKind[] = ['breakfast', 'lunch', 'dinner', 'snack']

export interface RecipeDto {
  id: string
  title: string
  ingredients: string[]
  instructions: string | null
  tags: string[]
  /** source URL when imported */
  sourceUrl: string | null
}

export interface RecipeCreateInput {
  title: string
  ingredients?: string[]
  instructions?: string | null
  tags?: string[]
  sourceUrl?: string | null
}

export interface RecipeUpdateInput {
  id: string
  title?: string
  ingredients?: string[]
  instructions?: string | null
  tags?: string[]
  sourceUrl?: string | null
}

export interface MealSlotDto {
  id: string
  /** YYYY-MM-DD */
  date: string
  slot: MealSlotKind
  /** free text, or the recipe title when linked to a recipe */
  text: string
  recipeId: string | null
  /** profiles this meal is assigned to (school lunch, dietary needs) */
  personIds: string[]
  sortOrder: number
}

export type ChoreRoutine = 'morning' | 'afternoon' | 'evening' | null

/** Where the next due date comes from: the schedule, or the last time it was done. */
export type ChoreRecurFrom = 'scheduled' | 'completed'

export interface ChoreDto {
  id: string
  title: string
  icon: string | null
  /** null = up for grabs (anyone may claim it) */
  personId: string | null
  /** 2+ person ids alternating weekly; empty = fixed assignment */
  rotationPersonIds: string[]
  /** 2+ person ids who each owe this chore and check it off separately; empty = not multi-assigned */
  assigneeIds: string[]
  starsValue: number
  /** null = one-time chore on anchorDate */
  recurrence: RecurrenceInput | null
  /** YYYY-MM-DD; first day the chore applies (and the only day for one-offs) */
  anchorDate: string
  routine: ChoreRoutine
  /** claimable by any family member; stars go to whoever checks it off */
  upForGrabs: boolean
  /** one-time chore that is due again every day after its anchor */
  repeatAfter: boolean
  recurFrom: ChoreRecurFrom
  /** days after completion before it comes back; ignored for 'scheduled' */
  recurDelayDays: number
  /** chores that auto-complete together with this one */
  linkedChoreIds: string[]
  active: boolean
  sortOrder: number
}

export interface ChoreCreateInput {
  title: string
  /** one emoji a child can recognise the chore by; null = no picture */
  icon?: string | null
  /** null = up for grabs */
  personId: string | null
  /** 2+ ids = rotate weekly between these people; omit/empty = fixed personId */
  rotationPersonIds?: string[]
  /** 2+ ids = each of these people owes the chore and checks it off separately; mutually exclusive with personId, rotation and upForGrabs */
  assigneeIds?: string[]
  starsValue: number
  recurrence?: RecurrenceInput | null
  anchorDate?: string
  routine?: ChoreRoutine
  upForGrabs?: boolean
  repeatAfter?: boolean
  recurFrom?: ChoreRecurFrom
  recurDelayDays?: number
  linkedChoreIds?: string[]
}

export interface ChoreUpdateInput {
  id: string
  title?: string
  /** one emoji; null clears it, undefined leaves it alone */
  icon?: string | null
  personId?: string | null
  /** empty array clears the rotation; undefined = leave unchanged */
  rotationPersonIds?: string[]
  /** 2+ ids = multi-assign (clears personId/rotation); empty array clears a multi-assign; undefined = leave unchanged */
  assigneeIds?: string[]
  starsValue?: number
  recurrence?: RecurrenceInput | null
  anchorDate?: string
  routine?: ChoreRoutine
  upForGrabs?: boolean
  repeatAfter?: boolean
  recurFrom?: ChoreRecurFrom
  recurDelayDays?: number
  linkedChoreIds?: string[]
  active?: boolean
}

export interface DayChoreDto {
  choreId: string
  title: string
  icon: string | null
  /** null = up for grabs */
  personId: string | null
  upForGrabs: boolean
  /** who claimed an up-for-grabs chore (null when not completed or not a grab) */
  claimerId: string | null
  starsValue: number
  routine: ChoreRoutine
  completed: boolean
}

/** One row of the all-tasks view (chores across people + the up-for-grabs pool). */
export interface TaskItemDto {
  choreId: string
  title: string
  icon: string | null
  personId: string | null
  upForGrabs: boolean
  claimerId: string | null
  starsValue: number
  routine: ChoreRoutine
  recurrence: RecurrenceInput | null
  anchorDate: string
  dueToday: boolean
  completedToday: boolean
  /** one-time chore whose anchor date passed without a completion */
  overdue: boolean
}

export interface StarBalanceDto {
  personId: string
  balance: number
}

export interface RewardCreateInput {
  title: string
  /** one emoji a child can recognise the reward by; null = no picture */
  icon?: string | null
  costStars: number
}

export interface RewardUpdateInput {
  id: string
  title?: string
  /** one emoji; null clears it, undefined leaves it alone */
  icon?: string | null
  costStars?: number
  active?: boolean
}

export interface RewardDto {
  id: string
  title: string
  icon: string | null
  costStars: number
  active: boolean
}

export interface RedemptionDto {
  id: string
  rewardId: string
  rewardTitle: string
  personId: string
  starsSpent: number
  redeemedAt: string
  status: 'pending' | 'granted'
}

export interface ReminderDto {
  id: string
  title: string
  /** null = a reminder for the whole family */
  personId: string | null
  /** YYYY-MM-DD: first day it applies, and the only day for a one-off */
  anchorDate: string
  /** HH:MM wall-clock time in the device zone */
  atTime: string
  /** null = one-off on anchorDate */
  recurrence: RecurrenceInput | null
  active: boolean
}

export interface ReminderCreateInput {
  title: string
  personId?: string | null
  /** defaults to today in the device zone */
  anchorDate?: string
  atTime: string
  recurrence?: RecurrenceInput | null
}

export interface ReminderUpdateInput {
  id: string
  title?: string
  personId?: string | null
  anchorDate?: string
  atTime?: string
  recurrence?: RecurrenceInput | null
  active?: boolean
}

/** One occurrence of a reminder, resolved to the instant it should alert. */
export interface DueReminderDto {
  reminderId: string
  title: string
  personId: string | null
  /** UTC ISO instant the occurrence was scheduled for */
  occurrenceStart: string
  /** UTC ISO instant it is alerting now — equals occurrenceStart unless snoozed */
  dueAt: string
  snoozed: boolean
}

/**
 * A habit streak: consecutive days a person finished a whole routine.
 *
 * A day with nothing due is neither counted nor breaking — a Tuesday-only
 * routine does not lose six days a week.
 */
export interface StreakDto {
  personId: string
  routine: 'morning' | 'afternoon' | 'evening'
  /** consecutive completed days, walking back from the most recent one */
  days: number
  /** today's share of the routine is already finished */
  todayDone: boolean
  /** set when today's completion lands on a milestone worth celebrating */
  milestone: number | null
}

/** One file in the screensaver rotation. */
export interface ScreensaverItemDto {
  /** osl-photo:// URL (rewritten to /media/... in a browser) */
  url: string
  name: string
  /** subfolder it came from; null = the root folder */
  album: string | null
  kind: 'photo' | 'video'
  /** from a sidecar .txt next to the file; null = no caption */
  caption: string | null
}

/** The answer to "is there a newer version?", for the button that asks. */
export interface UpdateCheckDto {
  status: 'current' | 'available' | 'downloading' | 'error' | 'unsupported'
  /** the version found, or the running one when already current */
  version: string | null
  message?: string
}

/** What happened when "Restart now" was pressed. */
export interface UpdateInstallDto {
  /** 'restarting' = the file is in place and the app is about to quit */
  status: 'restarting' | 'nothing' | 'error'
  message?: string
}

/** A note one person leaves for the whole house, shown full screen. */
export interface MessageDto {
  id: string
  body: string
  /** who it is from; null = the house */
  personId: string | null
  /** UTC ISO instant to start showing it; null = as soon as it is sent */
  scheduledFor: string | null
  createdAt: string
  /** set once someone taps OK */
  dismissedAt: string | null
}

export interface MessageCreateInput {
  body: string
  personId?: string | null
  scheduledFor?: string | null
}

/** One event shown as a countdown: emoji, arrival day and distance. */
export interface CountdownDto {
  eventId: string
  masterId: string
  title: string
  /** UTC ISO instant of the next occurrence */
  start: string
  /** whole days until it arrives, in the device zone */
  days: number
  /** "Today", "Tomorrow", "in 9 days" */
  label: string
  emoji: string
}

/** An event whose lead-time reminder has come round and not been answered. */
export interface DueEventReminderDto {
  /** `${eventId}|${occurrenceStart}` — the occurrence identity */
  key: string
  eventId: string
  occurrenceStart: string
  title: string
  location: string | null
  /** UTC ISO instant the event starts */
  start: string
  /** minutes before the start that this reminder used */
  minutesBefore: number
  /** UTC ISO instant it is alerting now — the fire time unless snoozed */
  dueAt: string
  snoozed: boolean
}

export interface EventReminderAckInput {
  eventId: string
  occurrenceStart: string
  status: 'dismissed' | 'snoozed'
  /** minutes to wait before it comes back; only for 'snoozed' */
  snoozeMinutes?: number
}

/**
 * Something the assistant proposes but never does on its own. The renderer
 * applies an action through the same IPC channel a person tapping a form would
 * use, so every write is still validated and PIN-gated by the normal pipeline.
 */
export type AssistantAction =
  | {
      kind: 'event'
      title: string
      /** YYYY-MM-DD in the device zone */
      date: string
      /** HH:MM, or null for an all-day event */
      startTime: string | null
      endTime: string | null
      personIds: string[]
    }
  | { kind: 'chore'; title: string; personId: string | null; starsValue: number }
  | { kind: 'reward'; title: string; costStars: number }
  | { kind: 'reminder'; title: string; anchorDate: string; atTime: string }
  | { kind: 'listItem'; listId: string; text: string }

export interface AssistantReply {
  /** what the assistant says, in plain prose */
  reply: string
  actions: AssistantAction[]
}

export interface AssistantTurn {
  role: 'user' | 'assistant'
  text: string
}

export interface AssistantAskInput {
  question: string
  /** earlier turns, oldest first — the display keeps them */
  history?: AssistantTurn[]
}

export type ReminderAckStatus = 'done' | 'dismissed' | 'snoozed'

export interface ReminderAckInput {
  reminderId: string
  occurrenceStart: string
  status: ReminderAckStatus
  /** only for status 'snoozed' */
  snoozeMinutes?: number
}

export type PantrySource = 'manual' | 'receipt' | 'voice'

export interface PantryItemDto {
  id: string
  name: string
  category: string | null
  unit: string | null
  quantity: number
  minQuantity: number
  source: PantrySource
  updatedAt: string
  createdAt: string
}

export interface ShoppingItemDto {
  id: string
  name: string
  quantity: number
  unit: string | null
  note: string | null
  checked: boolean
  sortOrder: number
  createdAt: string
}

export interface ReceiptScanDto {
  id: string
  store: string | null
  total: number | null
  itemCount: number
  applied: boolean
  scannedAt: string
}

/** One scan's OCR result, returned right after scanning for review before applying. */
export interface ReceiptScanResultDto {
  scan: ReceiptScanDto
  rawText: string
  parsed: { store: string | null; total: number | null; items: ParsedReceiptItem[] }
}

export interface GroceriesStateDto {
  pantry: PantryItemDto[]
  shopping: ShoppingItemDto[]
  lowStock: PantryItemDto[]
}

export interface AppSettings {
  /** 0 = Sunday, 1 = Monday */
  weekStartsOn: 0 | 1
  defaultView: CalendarViewKind
  timeFormat: '12h' | '24h'
  temperatureUnit: 'f' | 'c'
  /** 'auto' = dark from sunset to sunrise (sun times from the weather location) */
  theme: 'light' | 'dark' | 'auto'
  /** colours under the light/dark mode; 'auto' follows the seasonal windows */
  palette: PaletteSetting
  /** event reminders: how long before a timed event the display speaks up */
  eventReminders: { enabled: boolean; minutesBefore: number; chime: boolean }
  /** countdowns: how far ahead one starts showing; null = as soon as it exists */
  countdowns: { leadDays: number | null }
  /** messages: read them out loud when they arrive, or leave that to a tap */
  messages: { speakOnArrival: boolean }
  /** How big everything is: one number scales every view. */
  display: {
    textScale: 'small' | 'medium' | 'large'
  }
  /** install updates automatically (checks every 6h, installs at 03:30) */
  updates: { auto: boolean }
  weather: { lat: number; lon: number; label: string } | null
  sleep: { enabled: boolean; start: string; end: string }
  /** dim the screen during these hours (independent of sleep) */
  nightDimming: { enabled: boolean; start: string; end: string; level: number }
  screensaver: {
    folder: string | null
    idleMinutes: number
    /** album (subfolder) names to include; empty = every album */
    albums: string[]
  }
  launchOnStartup: boolean
  homeLayout: HomeTile[]
  /** LAN companion web app (phones editing lists/meals/chores) */
  companion: { enabled: boolean; port: number }
  /** background sync cadence for calendar providers, in minutes */
  syncIntervalMinutes: number
  /** chore board: 'all' shows every routine, 'current' only the current part of day */
  routinesDisplay: 'all' | 'current'
  /** grocery store used for order handoff links (Fry's/Kroger by default) */
  groceries: { storeBaseUrl: string }
}

import { DEFAULT_HOME_LAYOUT } from '../home'
import { DEFAULT_PALETTE, type PaletteSetting } from '../themes'
import { DEFAULT_STORE_BASE_URL } from '../groceries/frys'
import type { ParsedReceiptItem } from '../groceries/receiptParse'
import { WALL_COMPANION_PORT } from '../wall.generated'

export const DEFAULT_SETTINGS: AppSettings = {
  weekStartsOn: 0,
  defaultView: 'home',
  timeFormat: '12h',
  temperatureUnit: 'f',
  theme: 'auto',
  palette: DEFAULT_PALETTE,
  eventReminders: { enabled: false, minutesBefore: 30, chime: true },
  countdowns: { leadDays: 90 },
  messages: { speakOnArrival: false },
  display: { textScale: 'medium' },
  updates: { auto: true },
  weather: null,
  sleep: { enabled: false, start: '21:30', end: '06:30' },
  nightDimming: { enabled: false, start: '21:00', end: '06:30', level: 40 },
  screensaver: { folder: null, idleMinutes: 10, albums: [] },
  launchOnStartup: false,
  homeLayout: DEFAULT_HOME_LAYOUT,
  companion: { enabled: false, port: WALL_COMPANION_PORT },
  syncIntervalMinutes: 15,
  routinesDisplay: 'all',
  groceries: { storeBaseUrl: DEFAULT_STORE_BASE_URL }
}

/** Touch-friendly person color palette (Skylight-style) */
export const PERSON_COLORS = [
  '#E5484D', // red
  '#F76B15', // orange
  '#FFB224', // amber
  '#46A758', // green
  '#12A594', // teal
  '#0091FF', // blue
  '#6E56CF', // violet
  '#D6409F', // pink
  '#8E4EC6', // purple
  '#00749E' // deep cyan
] as const

export const CALENDAR_COLORS = PERSON_COLORS

/** One forecast day, from Open-Meteo via the weather service. */
export interface WeatherDaily {
  date: string
  code: number
  high: number
  low: number
  precipProb: number | null
}

export interface WeatherDto {
  temperature: number
  code: number
  isDay: boolean
  unit: 'f' | 'c'
  label: string
  daily: WeatherDaily[]
  fetchedAt: string
}

/**
 * The ambient feed: one read-only summary of the family day for
 * non-interactive screens (TV screensavers). Everything is pre-joined — names,
 * colors, times — so a native client renders without extra round trips.
 */
export interface AmbientAgendaItem {
  key: string
  title: string
  /** UTC ISO instants */
  start: string
  end: string
  allDay: boolean
  /** calendar color, so a native client needs no calendar list of its own */
  color: string
  /** display names of the people the event belongs to */
  people: string[]
}

export interface AmbientDay {
  /** YYYY-MM-DD in the device zone */
  date: string
  items: AmbientAgendaItem[]
}

export interface AmbientChoreItem {
  choreId: string
  title: string
  icon: string | null
  /** null for an unclaimed up-for-grabs chore */
  personName: string | null
  upForGrabs: boolean
  completed: boolean
  starsValue: number
}

export interface AmbientPhoto {
  source: 'webdav' | 'immich'
  name: string
}

export interface AmbientDto {
  /** ISO instant the feed was composed */
  generatedAt: string
  zone: string
  /** YYYY-MM-DD in the device zone */
  today: string
  weather: WeatherDto | null
  people: { id: string; name: string; color: string }[]
  /** today and tomorrow */
  agenda: AmbientDay[]
  chores: { total: number; done: number; items: AmbientChoreItem[] } | null
  balances: { name: string; color: string; balance: number }[]
  countdowns: CountdownDto[]
  photos: AmbientPhoto[]
}

/** The feed as sent over HTTP: photo entries become ready-to-use URLs. */
export type AmbientWireDto = Omit<AmbientDto, 'photos'> & { photos: string[] }
