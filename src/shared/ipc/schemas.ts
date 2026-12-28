import { z } from 'zod'
import { PALETTE_SETTINGS, type PaletteSetting } from '../themes'
import { HOME_COLS, HOME_ROWS, HOME_TILE_TYPES, TILE_SPECS } from '../home'
import {
  CALENDAR_VIEW_KINDS,
  CHORE_RECUR_FROM,
  CHORE_ROUTINES,
  EDIT_SCOPES,
  EVENT_REMINDER_ACK_STATUSES,
  LIST_KINDS,
  MEAL_SLOTS,
  PERSON_ROLES,
  RECURRENCE_FREQS,
  REMINDER_ACK_STATUSES
} from '../types'
import { isEmoji } from '../emoji'

const isoInstant = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'invalid ISO datetime')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid ISO date')
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'invalid color')
const id = z.string().min(1)

export const personCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: hexColor,
  role: z.enum(PERSON_ROLES)
})

export const personUpdateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(60).optional(),
  color: hexColor.optional(),
  role: z.enum(PERSON_ROLES).optional(),
  sortOrder: z.number().int().optional(),
  birthday: z
    .string()
    .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Birthday must be MM-DD')
    .nullable()
    .optional(),
  birthYear: z.number().int().min(1900).max(2100).nullable().optional()
})
export const avatarSetSchema = z.object({
  personId: id,
  // base64-encoded PNG/JPEG image bytes — cap at ~2.9 MB base64 (2 MB decoded)
  data: z.string().min(1).max(3_000_000)
})

export const calendarCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: hexColor
})

export const calendarUpdateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80).optional(),
  color: hexColor.optional(),
  visible: z.boolean().optional()
})

export const recurrenceSchema = z.object({
  freq: z.enum(RECURRENCE_FREQS),
  interval: z.number().int().min(1).max(99).optional(),
  byWeekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  untilDate: isoDate.optional(),
  count: z.number().int().min(1).max(999).optional()
})

export const eventCreateSchema = z.object({
  calendarId: id,
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullish(),
  location: z.string().max(300).nullish(),
  start: isoInstant,
  end: isoInstant,
  tz: z.string().min(1),
  allDay: z.boolean(),
  personIds: z.array(id).max(20),
  /** minutes before start; null = family default, -1 = off */
  reminderMinutes: z.number().int().min(-1).max(120).nullish(),
  countdown: z.boolean().optional(),
  countdownEmoji: z.string().trim().max(8).nullish(),
  recurrence: recurrenceSchema.nullish()
})

export const eventPatchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  location: z.string().max(300).nullable().optional(),
  start: isoInstant.optional(),
  end: isoInstant.optional(),
  tz: z.string().min(1).optional(),
  allDay: z.boolean().optional(),
  personIds: z.array(id).max(20).optional(),
  reminderMinutes: z.number().int().min(-1).max(120).nullable().optional(),
  countdown: z.boolean().optional(),
  countdownEmoji: z.string().trim().max(8).nullable().optional(),
  recurrence: recurrenceSchema.nullable().optional()
})

export const eventUpdateSchema = z.object({
  id,
  scope: z.enum(EDIT_SCOPES),
  occurrenceStart: isoInstant.optional(),
  changes: eventPatchSchema
})

export const eventDeleteSchema = z.object({
  id,
  scope: z.enum(EDIT_SCOPES),
  occurrenceStart: isoInstant.optional()
})

export const screensaverCaptionSchema = z.object({
  name: z.string().trim().min(1).max(300),
  caption: z.string().trim().max(200)
})

export const screensaverSavePhotoSchema = z.object({
  /** Base64-encoded JPEG data (no data URL prefix). */
  data: z.string().min(1).max(20 * 1024 * 1024),
  /** Optional caption shown on the screensaver. */
  caption: z.string().trim().max(200).optional()
})

export const messageCreateSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  personId: id.nullish(),
  scheduledFor: isoInstant.nullish()
})

export const eventReminderAckSchema = z.object({
  eventId: id,
  occurrenceStart: isoInstant,
  status: z.enum(EVENT_REMINDER_ACK_STATUSES),
  snoozeMinutes: z.number().int().min(1).max(120).optional()
})

export const occurrenceQuerySchema = z.object({
  start: isoInstant,
  end: isoInstant
})

// Every config key any tile type declares in TILE_SPECS, so a key the wall
// can draw is a key it can save — the per-type restriction itself stays in
// sanitizeLayout (home.ts), which reads the same TILE_SPECS.
const HOME_TILE_CONFIG_KEYS = [
  ...new Set(Object.values(TILE_SPECS).flatMap((spec) => spec.configKeys))
]

export const homeTileSchema = z.object({
  id: z.string().min(1).max(80),
  // every type TILE_SPECS knows, so a tile the wall can draw is a tile it can
  // save — the two lists drifting apart silently dropped whole layouts
  type: z.enum(HOME_TILE_TYPES),
  // grid bounds derive from the same constants the renderer lays out with
  x: z.number().int().min(0).max(HOME_COLS - 1),
  y: z.number().int().min(0).max(HOME_ROWS - 1),
  w: z.number().int().min(1).max(HOME_COLS),
  h: z.number().int().min(1).max(HOME_ROWS),
  // value bounds must be >= what sanitizeLayout keeps (1..200), or a renderable
  // layout could be unsaveable
  config: z
    .object(
      Object.fromEntries(
        HOME_TILE_CONFIG_KEYS.map((key) => [key, z.string().min(1).max(200).optional()])
      )
    )
    .optional()
})

export const rssFeedSchema = z.object({ feedId: z.string().min(1).max(40) })

export const birdnetUrlSchema = z.object({
  url: z
    .string()
    .trim()
    .max(500)
    .regex(/^https?:\/\/.+/i, 'Must be an http:// or https:// URL')
})

export const cameraAddSchema = z.object({
  name: z.string().trim().min(1).max(60),
  url: z
    .string()
    .trim()
    .max(500)
    .regex(/^rtsps?:\/\/.+/i, 'Must be an rtsp:// or rtsps:// URL')
})

export const cameraIdSchema = z.object({ cameraId: id })
export const cameraSessionSchema = z.object({ sessionId: id })

export const settingsPatchSchema = z.object({
  patch: z
    .object({
      weekStartsOn: z.union([z.literal(0), z.literal(1)]).optional(),
      defaultView: z
        .enum(CALENDAR_VIEW_KINDS)
        .optional(),
      homeLayout: z.array(homeTileSchema).max(24).optional(),
      timeFormat: z.enum(['12h', '24h']).optional(),
      temperatureUnit: z.enum(['f', 'c']).optional(),
      theme: z.enum(['light', 'dark', 'auto']).optional(),
      palette: z.enum([...PALETTE_SETTINGS] as [PaletteSetting, ...PaletteSetting[]]).optional(),
      countdowns: z.object({ leadDays: z.number().int().min(0).max(365).nullable() }).optional(),
      messages: z.object({ speakOnArrival: z.boolean() }).optional(),
      display: z.object({ textScale: z.enum(['small', 'medium', 'large']) }).optional(),
      updates: z.object({ auto: z.boolean() }).optional(),
      eventReminders: z
        .object({
          enabled: z.boolean(),
          minutesBefore: z.number().int().min(0).max(120),
          chime: z.boolean()
        })
        .optional(),
      weather: z.object({ lat: z.number(), lon: z.number(), label: z.string() }).nullable().optional(),
      sleep: z.object({ enabled: z.boolean(), start: z.string(), end: z.string() }).optional(),
      nightDimming: z.object({ enabled: z.boolean(), start: z.string(), end: z.string(), level: z.number().int().min(10).max(90) }).optional(),
      screensaver: z
        .object({
          folder: z.string().nullable(),
          idleMinutes: z.number().int().min(1).max(120),
          albums: z.array(z.string().trim().min(1).max(120)).max(100)
        })
        .optional(),
      launchOnStartup: z.boolean().optional(),
      companion: z.object({ enabled: z.boolean(), port: z.number().int().min(1024).max(65535) }).optional(),
      syncIntervalMinutes: z.number().int().min(5).max(1440).optional(),
      routinesDisplay: z.enum(['all', 'current']).optional(),
      groceries: z.object({ storeBaseUrl: z.string().trim().max(500) }).optional()
    })
    .strict()
})

export const idSchema = z.object({ id })

export const accountIdSchema = z.object({ accountId: id })


export const icsAddSchema = z.object({
  url: z.string().trim().url().max(2000),
  name: z.string().trim().min(1).max(80),
  color: hexColor
})
export const backupRestoreSchema = z.object({ name: z.string().trim().min(1).max(200) })
export const wallnoteSetSchema = z.object({ text: z.string().max(2000) })
export const recipeImportSchema = z.object({
  url: z.string().trim().url().max(2000)
})
export const aiScanRemoveSchema = z.object({
  batch: z.number().int().min(0),
  index: z.number().int().min(0)
})
export const doorbellCameraSchema = z.object({
  cameraId: id.nullable()
})
export const aiConfigSchema = z.object({
  endpointUrl: z.string().trim().min(8).max(2000),
  model: z.string().trim().min(1).max(200),
  apiKey: z.string().max(400)
})
export const aiImportSchema = z.object({
  text: z.string().max(20_000),
  // base64 attachments — 10 MB each keeps vision photos usable without unbounded buffering
  images: z.array(z.string().min(1).max(14_000_000)).max(5),
  tz: z.string().min(1).max(64)
})
export const aiEventDraftSchema = z.object({
  title: z.string().min(1),
  date: z.string().min(1),
  startTime: z.string().nullable(),
  endTime: z.string().nullable(),
  allDay: z.boolean(),
  location: z.string().nullable(),
  description: z.string().nullable(),
  repeat: z.enum(RECURRENCE_FREQS).nullable(),
  note: z.string().nullable()
})
export const aiCommitDraftSchema = z.object({
  calendarId: id,
  draft: aiEventDraftSchema,
  tz: z.string().min(1).max(64),
  source: z.object({ batch: z.number().int().min(0), index: z.number().int().min(0) }).optional()
})
export const webdavConnectSchema = z.object({
  url: z.string().trim().min(8).max(2000),
  username: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(400)
})
export const immichConnectSchema = z.object({
  url: z.string().trim().min(8).max(2000),
  apiKey: z.string().min(1).max(400)
})
export const unifiConnectSchema = z.object({
  host: z.string().trim().min(1).max(200),
  apiKey: z.string().trim().min(10).max(400)
})
export const unifiImportSchema = z.object({ unifiCameraId: id })
export const unifiRecentMotionSchema = z.object({
  withinMinutes: z.number().int().min(1).max(1440).optional()
})
export const caldavConnectSchema = z.object({
  baseUrl: z.string().trim().url().max(2000).refine((u) => u.startsWith('https://') || u.startsWith('http://'), 'Server URL must be http(s)'),
  username: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(400)
})
export const caldavCalendarSelectSchema = z.object({
  accountId: id,
  calendarUrl: z.string().trim().url().max(2000),
  name: z.string().trim().min(1).max(120),
  color: hexColor,
  readOnly: z.boolean(),
  selected: z.boolean(),
  personId: id.nullable()
})
export const caldavCalendarPersonSchema = z.object({
  calendarId: id,
  personId: id.nullable()
})

const routine = z.enum(CHORE_ROUTINES).nullable()

/**
 * One picture, checked by the rule the renderer draws it with: a chore or a
 * reward with a word in this column would read as a second, smaller title.
 */
const emoji = z
  .string()
  .trim()
  .max(32)
  .refine((value) => isEmoji(value), 'must be a single emoji')
  .nullable()

export const choreCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  icon: emoji.optional(),
  /** null = up for grabs */
  personId: id.nullable(),
  rotationPersonIds: z.array(id).max(10).optional(),
  /** 2+ ids = each of these people owes the chore and checks it off separately */
  assigneeIds: z.array(id).max(10).optional(),
  starsValue: z.number().int().min(0).max(99),
  recurrence: recurrenceSchema.nullish(),
  anchorDate: isoDate.optional(),
  routine: routine.optional(),
  upForGrabs: z.boolean().optional(),
  repeatAfter: z.boolean().optional(),
  recurFrom: z.enum(CHORE_RECUR_FROM).optional(),
  recurDelayDays: z.number().int().min(0).max(30).optional(),
  linkedChoreIds: z.array(id).max(20).optional()
})

export const choreUpdateSchema = z.object({
  id,
  title: z.string().trim().min(1).max(120).optional(),
  icon: emoji.optional(),
  personId: id.nullable().optional(),
  rotationPersonIds: z.array(id).max(10).optional(),
  /** 2+ ids = multi-assign (clears personId/rotation); empty clears a multi-assign */
  assigneeIds: z.array(id).max(10).optional(),
  starsValue: z.number().int().min(0).max(99).optional(),
  recurrence: recurrenceSchema.nullable().optional(),
  anchorDate: isoDate.optional(),
  routine: routine.optional(),
  upForGrabs: z.boolean().optional(),
  repeatAfter: z.boolean().optional(),
  recurFrom: z.enum(CHORE_RECUR_FROM).optional(),
  recurDelayDays: z.number().int().min(0).max(30).optional(),
  linkedChoreIds: z.array(id).max(20).optional(),
  active: z.boolean().optional()
})

export const choreDaySchema = z.object({ date: isoDate })
export const choreCheckSchema = z.object({
  choreId: id,
  date: isoDate,
  /** claimer for up-for-grabs; the assignee checking their own row for multi-assign; ignored for fixed/rotation */
  personId: id.optional()
})

export const rewardCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  icon: emoji.optional(),
  costStars: z.number().int().min(1).max(9999)
})

export const rewardUpdateSchema = z.object({
  id,
  title: z.string().trim().min(1).max(120).optional(),
  icon: emoji.optional(),
  costStars: z.number().int().min(1).max(9999).optional(),
  active: z.boolean().optional()
})

export const rewardListSchema = z.object({ includeInactive: z.boolean().optional() })
export const rewardHistorySchema = z.object({ limit: z.number().int().min(1).max(500).optional() })
export const redeemSchema = z.object({ rewardId: id, personId: id })
export const grantSchema = z.object({ redemptionId: id })

/** HH:MM wall-clock time in the device zone. */
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'invalid time of day')

export const reminderCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  personId: id.nullable().optional(),
  anchorDate: isoDate.optional(),
  atTime: clockTime,
  recurrence: recurrenceSchema.nullish()
})

export const reminderUpdateSchema = z.object({
  id,
  title: z.string().trim().min(1).max(120).optional(),
  personId: id.nullable().optional(),
  anchorDate: isoDate.optional(),
  atTime: clockTime.optional(),
  recurrence: recurrenceSchema.nullish(),
  active: z.boolean().optional()
})

export const reminderAckSchema = z.object({
  reminderId: id,
  occurrenceStart: isoInstant,
  status: z.enum(REMINDER_ACK_STATUSES),
  snoozeMinutes: z.number().int().min(1).max(1440).optional()
})

export const reminderDueSchema = z.object({
  /** how far back to catch up on occurrences that fired while nobody looked */
  lookbackMinutes: z.number().int().min(0).max(1440).optional()
})

export const assistantTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().max(2000)
})

export const assistantAskSchema = z.object({
  question: z.string().trim().min(1).max(500),
  history: z.array(assistantTurnSchema).max(12).optional()
})

export const reminderUpcomingSchema = z.object({
  days: z.number().int().min(1).max(30).optional()
})

export const listCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: hexColor,
  kind: z.enum(LIST_KINDS)
})

export const listUpdateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(80).optional(),
  color: hexColor.optional()
})

export const listItemAddSchema = z.object({ listId: id, text: z.string().trim().min(1).max(300) })
export const listIdSchema = z.object({ listId: id })

export const mealsRangeSchema = z.object({ start: isoDate, end: isoDate })
export const mealSetSchema = z.object({
  date: isoDate,
  slot: z.enum(MEAL_SLOTS),
  text: z.string().trim().max(200).nullable(),
  recipeId: id.nullable().optional(),
  personIds: z.array(id).max(20).optional()
})
export const mealMoveSchema = z.object({
  id,
  date: isoDate,
  slot: z.enum(MEAL_SLOTS)
})
export const mealAddIngredientsSchema = z.object({ mealSlotId: id })

export const nutritionSchema = z.object({
  calories: z.number().min(0).max(100000),
  fatG: z.number().min(0).max(100000),
  carbsG: z.number().min(0).max(100000),
  proteinG: z.number().min(0).max(100000),
  estimated: z.boolean()
})

export const provenanceSchema = z.object({
  country: z.string().trim().min(1).max(60),
  summary: z.string().max(2000).nullable()
})

const recipeTimesFields = {
  servings: z.number().int().min(1).max(1000).nullable().optional(),
  prepMinutes: z.number().int().min(0).max(100000).nullable().optional(),
  cookMinutes: z.number().int().min(0).max(100000).nullable().optional(),
  otherMinutes: z.number().int().min(0).max(100000).nullable().optional(),
  nutrition: nutritionSchema.nullable().optional(),
  provenance: provenanceSchema.nullable().optional(),
  rating: z.number().int().min(0).max(5).nullable().optional()
}

export const recipeCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  ingredients: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  instructions: z.string().max(4000).nullish(),
  tags: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
  ...recipeTimesFields
})
export const recipeUpdateSchema = z.object({
  id,
  title: z.string().trim().min(1).max(120).optional(),
  ingredients: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  instructions: z.string().max(4000).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(30)).max(20).optional(),
  ...recipeTimesFields
})

export const recipeRateSchema = z.object({ id, rating: z.number().int().min(0).max(5) })

export const recipeSetImageSchema = z.object({
  id,
  // base64-encoded PNG/JPEG/WebP image bytes — cap at ~20 MB base64 (15 MB decoded)
  data: z.string().min(1).max(20_000_000)
})

export const aiRecipeImportSchema = z.object({
  text: z.string().max(20000).default(''),
  images: z.array(z.string().min(1).max(20_000_000)).max(5).default([])
})

export const storeCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: z.string().trim().max(20).optional(),
  shopUrl: z.string().trim().max(2000).nullable().optional(),
  aisles: z.array(z.string().trim().min(1).max(60)).max(50).optional()
})

export const storeUpdateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(60).optional(),
  color: z.string().trim().max(20).optional(),
  shopUrl: z.string().trim().max(2000).nullable().optional(),
  /** full desired aisle list; rows with an id are kept, new names are added, missing ones removed */
  aisles: z
    .array(z.object({ id: id.optional(), name: z.string().trim().min(1).max(60) }))
    .max(50)
    .optional()
})

export const shoppingSetAisleSchema = z.object({
  id,
  storeId: id.nullable(),
  aisleId: id.nullable()
})

const unitSchema = z.string().trim().min(1).max(24).nullable()

export const pantryAddSchema = z.object({
  name: z.string().trim().min(1).max(120),
  quantity: z.number().min(0).max(100000).optional(),
  unit: unitSchema.optional(),
  minQuantity: z.number().min(0).max(100000).optional(),
  category: z.string().trim().min(1).max(60).nullable().optional()
})

export const pantryUpdateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(120).optional(),
  quantity: z.number().min(0).max(100000).optional(),
  unit: unitSchema.optional(),
  minQuantity: z.number().min(0).max(100000).optional(),
  category: z.string().trim().min(1).max(60).nullable().optional()
})

export const pantryAdjustSchema = z.object({ id, delta: z.number().min(-100000).max(100000) })
export const pantryConsumeSchema = z.object({ name: z.string().trim().min(1).max(500), recipeTitle: z.string().max(500).optional() })

export const shoppingAddSchema = z.object({
  name: z.string().trim().min(1).max(120),
  quantity: z.number().min(0.5).max(100000).optional(),
  unit: unitSchema.optional(),
  note: z.string().trim().max(300).nullable().optional()
})

export const shoppingUpdateSchema = z.object({
  id,
  name: z.string().trim().min(1).max(120).optional(),
  quantity: z.number().min(0.5).max(100000).optional(),
  note: z.string().trim().max(300).nullable().optional()
})

export const scanReceiptSchema = z.object({ data: z.string().min(1).max(20_000_000) })

export const applyReceiptSchema = z.object({
  scanId: id,
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        quantity: z.number().min(0).max(100000),
        unit: unitSchema.optional()
      })
    )
    .max(300)
})

export const scanIdSchema = z.object({ scanId: id })

export const openFrysSchema = z.object({ query: z.string().trim().max(200).optional() })
export const copyListSchema = z.object({ format: z.enum(['text', 'csv']) })
/** upper bound matches the receipt scan payload: a pasted flyer is still text */
export const copyTextSchema = z.object({ text: z.string().max(20_000_000) })

export const citySearchSchema = z.object({ query: z.string().trim().min(2).max(80) })

export const pinVerifySchema = z.object({ pin: z.string().regex(/^\d{4,8}$/) })

export const idleReportSchema = z.object({ seconds: z.number().int().min(0).max(7 * 24 * 3600) })

export const pinSetSchema = z.object({ pin: z.string().regex(/^\d{4,8}$/).nullable() })

// ── Inferred request types ──────────────────────────────────────────────
// The request types derive from the schemas that validate them (z.infer), so
// a field cannot exist in the type but be rejected — or stripped — at
// runtime. src/shared/types re-exports these at their old import path, which
// is what ADR-0001 deferred: the migration happens here, schema by schema,
// not as a big-bang rewrite of IpcContract. Response DTOs and the settings
// shape stay hand-written for now (see docs/adr/0009).

export type PersonCreateInput = z.infer<typeof personCreateSchema>
/** MM-DD or null to clear; undefined = leave unchanged. */
export type PersonUpdateInput = z.infer<typeof personUpdateSchema>
/** Raw avatar upload: PNG/JPEG image bytes, base64-encoded. Main resizes to 256x256. */
export type AvatarSetInput = z.infer<typeof avatarSetSchema>
export type CalendarCreateInput = z.infer<typeof calendarCreateSchema>
export type CalendarUpdateInput = z.infer<typeof calendarUpdateSchema>
/** Simplified recurrence model used by the UI; converted to/from RRULE strings. */
export type RecurrenceInput = z.infer<typeof recurrenceSchema>
export type EventPatch = z.infer<typeof eventPatchSchema>
export type EventCreateInput = z.infer<typeof eventCreateSchema>
export type EventUpdateInput = z.infer<typeof eventUpdateSchema>
export type EventDeleteInput = z.infer<typeof eventDeleteSchema>
export type EventReminderAckInput = z.infer<typeof eventReminderAckSchema>
/** One AI-proposed event, shown on a review screen — never auto-committed. */
export type AiEventDraft = z.infer<typeof aiEventDraftSchema>
export type MessageCreateInput = z.infer<typeof messageCreateSchema>
export type RecipeCreateInput = z.infer<typeof recipeCreateSchema>
export type RecipeUpdateInput = z.infer<typeof recipeUpdateSchema>
export type StoreCreateInput = z.infer<typeof storeCreateSchema>
export type StoreUpdateInput = z.infer<typeof storeUpdateSchema>
export type ChoreCreateInput = z.infer<typeof choreCreateSchema>
export type ChoreUpdateInput = z.infer<typeof choreUpdateSchema>
export type RewardCreateInput = z.infer<typeof rewardCreateSchema>
export type RewardUpdateInput = z.infer<typeof rewardUpdateSchema>
/** atTime defaults to today in the device zone on the service side. */
export type ReminderCreateInput = z.infer<typeof reminderCreateSchema>
export type ReminderUpdateInput = z.infer<typeof reminderUpdateSchema>
export type ReminderAckInput = z.infer<typeof reminderAckSchema>
export type AssistantTurn = z.infer<typeof assistantTurnSchema>
export type AssistantAskInput = z.infer<typeof assistantAskSchema>
