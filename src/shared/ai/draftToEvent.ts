import type { AiEventDraft, EventCreateInput } from '../types'

/**
 * Convert an AI-proposed draft into an events:create payload (minus the
 * calendarId). Pure and shared: the conversion used to be copy-pasted twice
 * inside SettingsSheet.tsx — the manual review button and the scanned-from-
 * Nextcloud button — where a drift between the copies would commit different
 * events from the same draft. Times are interpreted in the wall's local zone
 * (main and renderer are the same machine), exactly as the renderer did.
 */
export function draftToEventInput(draft: AiEventDraft, tz: string): Omit<EventCreateInput, 'calendarId'> {
  const start = draft.allDay
    ? new Date(`${draft.date}T00:00:00`).toISOString()
    : new Date(`${draft.date}T${draft.startTime}:00`).toISOString()
  const end = draft.allDay
    ? new Date(new Date(`${draft.date}T00:00:00`).getTime() + 86400000).toISOString()
    : draft.endTime
      ? new Date(`${draft.date}T${draft.endTime}:00`).toISOString()
      : new Date(new Date(`${draft.date}T${draft.startTime}:00`).getTime() + 3600000).toISOString()
  return {
    title: draft.title,
    location: draft.location,
    description: draft.description,
    start,
    end,
    tz,
    allDay: draft.allDay,
    personIds: [],
    recurrence: draft.repeat ? { freq: draft.repeat } : null
  }
}
