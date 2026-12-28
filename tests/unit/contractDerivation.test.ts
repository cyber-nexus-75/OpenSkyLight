import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ALLOWED_CHANNEL_PREFIXES, CHANNELS } from '../../src/shared/ipc/channels'
import {
  homeTileSchema,
  personCreateSchema,
  settingsPatchSchema,
  mealSetSchema,
  listCreateSchema,
  reminderAckSchema,
  eventReminderAckSchema,
  recurrenceSchema,
  eventDeleteSchema,
  choreCreateSchema
} from '../../src/shared/ipc/schemas'
import {
  CALENDAR_VIEW_KINDS,
  CHORE_RECUR_FROM,
  CHORE_ROUTINES,
  DEFAULT_SETTINGS,
  EDIT_SCOPES,
  EVENT_REMINDER_ACK_STATUSES,
  LIST_KINDS,
  MEAL_SLOTS,
  PERSON_ROLES,
  RECURRENCE_FREQS,
  REMINDER_ACK_STATUSES
} from '../../src/shared/types'
import { HOME_COLS, HOME_ROWS, TILE_SPECS } from '../../src/shared/home'

/** The inner patch object of settingsPatchSchema (the .strict() one). */
function patchShape(): z.ZodRawShape {
  const inner = settingsPatchSchema.shape.patch
  expect(inner).toBeInstanceOf(z.ZodObject)
  return (inner as z.ZodObject<z.ZodRawShape>).shape
}

describe('channel prefixes derive from the channel table', () => {
  it('covers every channel and nothing else', () => {
    const channels = Object.keys(CHANNELS)
    const expected = [...new Set(channels.map((c) => `${c.split(':')[0]}:`))].sort()
    expect([...ALLOWED_CHANNEL_PREFIXES].sort()).toEqual(expected)
    for (const channel of channels) {
      expect(ALLOWED_CHANNEL_PREFIXES.some((p) => channel.startsWith(p))).toBe(true)
    }
  })

  it('keeps the colon exact: ai: never matches aiScan:', () => {
    expect('aiScan:getPending'.startsWith('ai:')).toBe(false)
    expect('ai:getStatus'.startsWith('ai:')).toBe(true)
  })
})

describe('settingsPatchSchema covers exactly the settable settings', () => {
  it('validates every key DEFAULT_SETTINGS declares (nothing silently stripped)', () => {
    const keys = Object.keys(patchShape())
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      expect(keys, `settings patch schema is missing '${key}'`).toContain(key)
    }
  })

  it('validates no key AppSettings does not declare', () => {
    const keys = Object.keys(patchShape())
    for (const key of keys) {
      expect(Object.keys(DEFAULT_SETTINGS), `schema validates unknown setting '${key}'`).toContain(key)
    }
  })

  it("accepts every CalendarViewKind, including 'recipes' (the drift this guards)", () => {
    // pinned independently of the array: the loop below cannot catch a value
    // dropped from CALENDAR_VIEW_KINDS itself
    expect(CALENDAR_VIEW_KINDS).toContain('recipes')
    expect(settingsPatchSchema.safeParse({ patch: { defaultView: 'recipes' } }).success).toBe(true)
    for (const view of CALENDAR_VIEW_KINDS) {
      const result = settingsPatchSchema.safeParse({ patch: { defaultView: view } })
      expect(result.success, `defaultView '${view}' was rejected`).toBe(true)
    }
  })
})

describe('string-union vocabularies are declared once', () => {
  it('person role', () => {
    for (const role of PERSON_ROLES) {
      expect(personCreateSchema.safeParse({ name: 'Dad', color: '#123456', role }).success).toBe(true)
    }
    expect(personCreateSchema.safeParse({ name: 'Dad', color: '#123456', role: 'alien' }).success).toBe(false)
  })

  it('recurrence freq', () => {
    for (const freq of RECURRENCE_FREQS) {
      expect(recurrenceSchema.safeParse({ freq }).success).toBe(true)
    }
    expect(recurrenceSchema.safeParse({ freq: 'hourly' }).success).toBe(false)
  })

  it('edit scope', () => {
    for (const scope of EDIT_SCOPES) {
      expect(eventDeleteSchema.safeParse({ id: 'x', scope }).success).toBe(true)
    }
    expect(eventDeleteSchema.safeParse({ id: 'x', scope: 'some' }).success).toBe(false)
  })

  it('list kind', () => {
    for (const kind of LIST_KINDS) {
      expect(listCreateSchema.safeParse({ name: 'L', color: '#123456', kind }).success).toBe(true)
    }
    expect(listCreateSchema.safeParse({ name: 'L', color: '#123456', kind: 'other' }).success).toBe(false)
  })

  it('meal slot', () => {
    for (const slot of MEAL_SLOTS) {
      expect(mealSetSchema.safeParse({ date: '2026-01-01', slot, text: null }).success).toBe(true)
    }
    expect(mealSetSchema.safeParse({ date: '2026-01-01', slot: 'brunch', text: null }).success).toBe(false)
  })

  it('reminder ack status', () => {
    for (const status of REMINDER_ACK_STATUSES) {
      expect(
        reminderAckSchema.safeParse({ reminderId: 'r', occurrenceStart: '2026-01-01T00:00:00Z', status }).success
      ).toBe(true)
    }
  })

  it('event reminder ack status', () => {
    for (const status of EVENT_REMINDER_ACK_STATUSES) {
      expect(
        eventReminderAckSchema.safeParse({ eventId: 'e', occurrenceStart: '2026-01-01T00:00:00Z', status }).success
      ).toBe(true)
    }
    expect(
      eventReminderAckSchema.safeParse({ eventId: 'e', occurrenceStart: '2026-01-01T00:00:00Z', status: 'done' })
        .success
    ).toBe(false)
  })

  it('chore routine and recurFrom', () => {
    for (const routine of CHORE_ROUTINES) {
      expect(
        choreCreateSchema.safeParse({
          title: 'C',
          personId: null,
          starsValue: 1,
          routine
        }).success
      ).toBe(true)
    }
    for (const recurFrom of CHORE_RECUR_FROM) {
      expect(
        choreCreateSchema.safeParse({
          title: 'C',
          personId: null,
          starsValue: 1,
          recurFrom
        }).success
      ).toBe(true)
    }
  })
})

describe('homeTileSchema derives from the tile catalogue', () => {
  const configShape = (homeTileSchema.shape.config as z.ZodOptional<z.ZodObject<z.ZodRawShape>>).unwrap().shape

  it('validates exactly the config keys TILE_SPECS declares', () => {
    const declared = [...new Set(Object.values(TILE_SPECS).flatMap((spec) => spec.configKeys))].sort()
    expect(Object.keys(configShape).sort()).toEqual(declared)
  })

  it('accepts a tile carrying each declared config key', () => {
    for (const key of Object.keys(configShape)) {
      const tile = { id: 't1', type: 'list', x: 0, y: 0, w: 3, h: 4, config: { [key]: 'value' } }
      expect(homeTileSchema.safeParse(tile).success, `config key '${key}' was rejected`).toBe(true)
    }
  })

  it('bounds the grid by HOME_COLS/HOME_ROWS', () => {
    const base = { id: 't1', type: 'clock', w: 1, h: 1 }
    expect(homeTileSchema.safeParse({ ...base, x: HOME_COLS - 1, y: HOME_ROWS - 1 }).success).toBe(true)
    expect(homeTileSchema.safeParse({ ...base, x: HOME_COLS, y: 0 }).success).toBe(false)
    expect(homeTileSchema.safeParse({ ...base, x: 0, y: HOME_ROWS }).success).toBe(false)
    expect(homeTileSchema.safeParse({ ...base, x: 0, y: 0, w: HOME_COLS, h: HOME_ROWS }).success).toBe(true)
    expect(homeTileSchema.safeParse({ ...base, x: 0, y: 0, w: HOME_COLS + 1, h: 1 }).success).toBe(false)
    expect(homeTileSchema.safeParse({ ...base, x: 0, y: 0, w: 1, h: HOME_ROWS + 1 }).success).toBe(false)
  })
})
