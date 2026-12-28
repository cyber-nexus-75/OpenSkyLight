import { describe, expect, it } from 'vitest'
import { draftToEventInput } from '../../src/shared/ai/draftToEvent'
import type { AiEventDraft } from '../../src/shared/types'

/**
 * The draft→event conversion is one shared pure function now (ADR-0007) — these
 * tests pin the exact shape the renderer's two copy-pasted copies produced.
 * Times are interpreted in the process-local zone, as on the wall.
 */
const base: AiEventDraft = {
  title: 'Soccer practice',
  date: '2026-03-14',
  startTime: '16:30',
  endTime: '18:00',
  allDay: false,
  location: 'Field 2',
  description: null,
  repeat: 'weekly',
  note: null
}

describe('draftToEventInput', () => {
  it('converts a timed draft with an end time', () => {
    const input = draftToEventInput(base, 'America/Chicago')
    expect(input.title).toBe('Soccer practice')
    expect(input.location).toBe('Field 2')
    expect(input.tz).toBe('America/Chicago')
    expect(input.allDay).toBe(false)
    expect(input.personIds).toEqual([])
    expect(input.recurrence).toEqual({ freq: 'weekly' })
    // local 16:30 → UTC ISO; the zone offset is process-local, so compare shapes
    expect(input.start).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    expect(new Date(input.end).getTime() - new Date(input.start).getTime()).toBe(90 * 60_000)
  })

  it('defaults a missing end time to one hour after the start', () => {
    const input = draftToEventInput({ ...base, endTime: null }, 'UTC')
    expect(new Date(input.end).getTime() - new Date(input.start).getTime()).toBe(3600_000)
  })

  it('converts an all-day draft to a midnight-to-midnight span', () => {
    const input = draftToEventInput({ ...base, allDay: true, startTime: null, endTime: null, repeat: null }, 'UTC')
    expect(input.allDay).toBe(true)
    expect(input.recurrence).toBeNull()
    expect(new Date(input.end).getTime() - new Date(input.start).getTime()).toBe(86400_000)
    // local midnight, whatever zone the process runs in
    expect(new Date(input.start).getHours()).toBe(0)
  })
})
