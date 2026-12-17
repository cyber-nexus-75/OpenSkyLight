import { DateTime } from 'luxon'
import { z } from 'zod'
import type { AiService } from './aiService'
import { extractJson } from './aiService'
import { AppError, invalid } from './errors'
import type {
  AssistantAction,
  AssistantAskInput,
  AssistantReply,
  AssistantTurn,
  DayChoreDto,
  DueReminderDto,
  ListDto,
  MealSlotDto,
  OccurrenceDto,
  PersonDto,
  RewardDto,
  StarBalanceDto
} from '@shared/types'

/** Everything the assistant is allowed to know: the family's own data, nothing else. */
export interface AssistantReaders {
  deviceTz: () => string
  /** today in the device zone, YYYY-MM-DD */
  today: () => string
  people: () => PersonDto[]
  occurrences: (startIso: string, endIso: string) => OccurrenceDto[]
  choresToday: (date: string) => DayChoreDto[]
  balances: () => StarBalanceDto[]
  meals: (startDate: string, endDate: string) => MealSlotDto[]
  lists: () => ListDto[]
  rewards: () => RewardDto[]
  reminders: () => DueReminderDto[]
}

const clock = /^([01]\d|2[0-3]):[0-5]\d$/
const isoDate = /^\d{4}-\d{2}-\d{2}$/

/**
 * The reply contract. Actions are validated one at a time and bad ones are
 * dropped rather than failing the whole answer — a model inventing an id must
 * not cost the family its answer.
 */
const actionSchemas = [
  z.object({
    kind: z.literal('event'),
    title: z.string().trim().min(1).max(200),
    date: z.string().regex(isoDate),
    startTime: z.string().regex(clock).nullable(),
    endTime: z.string().regex(clock).nullable(),
    personIds: z.array(z.string().min(1)).max(20).default([])
  }),
  z.object({
    kind: z.literal('chore'),
    title: z.string().trim().min(1).max(120),
    personId: z.string().min(1).nullable(),
    starsValue: z.number().int().min(0).max(99).default(1)
  }),
  z.object({
    kind: z.literal('reward'),
    title: z.string().trim().min(1).max(120),
    costStars: z.number().int().min(1).max(9999)
  }),
  z.object({
    kind: z.literal('reminder'),
    title: z.string().trim().min(1).max(120),
    anchorDate: z.string().regex(isoDate),
    atTime: z.string().regex(clock)
  }),
  z.object({ kind: z.literal('listItem'), listId: z.string().min(1), text: z.string().trim().min(1).max(200) })
]

export const assistantReplySchema = z.object({
  reply: z.string().trim().min(1).max(2000),
  actions: z.array(z.unknown()).max(10).optional()
})

/** Parse a model reply into prose plus the actions that survived validation. */
export function parseAssistantReply(text: string): AssistantReply {
  const parsed = assistantReplySchema.safeParse(extractJson(text))
  if (!parsed.success) throw new AppError('AI_ERROR', 'The assistant reply did not match the expected shape')
  const actions: AssistantAction[] = []
  for (const candidate of parsed.data.actions ?? []) {
    for (const schema of actionSchemas) {
      const ok = schema.safeParse(candidate)
      if (ok.success) {
        actions.push(ok.data as AssistantAction)
        break
      }
    }
  }
  return { reply: parsed.data.reply, actions }
}

export const ASSISTANT_SYSTEM_PROMPT = `You are the family assistant built into this kiosk. You answer questions about the
family's own data — calendar, chores, stars, meals, lists, rewards, reminders — and you may
propose changes.

Reply with ONLY a JSON object, no prose outside it, no code fences:
{"reply":"<answer in at most 3 sentences>","actions":[...]}

Action objects (omit "actions" or send [] when nothing should change):
{"kind":"event","title":string,"date":"YYYY-MM-DD","startTime":"HH:MM"|null,"endTime":"HH:MM"|null,"personIds":string[]}
{"kind":"chore","title":string,"personId":string|null,"starsValue":number}
{"kind":"reward","title":string,"costStars":number}
{"kind":"reminder","title":string,"anchorDate":"YYYY-MM-DD","atTime":"HH:MM"}
{"kind":"listItem","listId":string,"text":string}

Rules: use only ids that appear in the context (list ids, person ids); never invent an id, a person,
a date or a time; if the request is ambiguous, ask in "reply" and send no actions; resolve relative
dates ("tomorrow", "Friday") from the given today and timezone; use 24h local time; at most 5
actions; an all-day event has null times and is a single event with no times. Never claim you have
already made a change — the person confirms each action on screen.`

/** The context block the model reasons over. Compact on purpose: it is a prompt, not a dump. */
export function buildAssistantContext(readers: AssistantReaders): string {
  const zone = readers.deviceTz()
  const today = readers.today()
  const dayStart = DateTime.fromISO(today, { zone })
  const windowStart = dayStart.startOf('day')
  const windowEnd = dayStart.plus({ days: 2 }).startOf('day')

  const people = readers.people()
  const nameOf = (id: string | null): string => people.find((p) => p.id === id)?.name ?? 'unassigned'

  const lines: string[] = [`Today is ${today} (${zone}).`, '']

  lines.push(
    `Family: ${people.map((p) => `${p.name} [${p.id}] (${p.role})`).join(', ') || 'nobody added yet'}`
  )

  const occurrences = readers.occurrences(
    windowStart.toUTC().toISO({ suppressMilliseconds: true })!,
    windowEnd.toUTC().toISO({ suppressMilliseconds: true })!
  )
  lines.push('', "Today and tomorrow's events:")
  if (occurrences.length === 0) lines.push('- none')
  for (const occ of occurrences.slice(0, 40)) {
    const start = DateTime.fromISO(occ.start, { zone: 'utc' }).setZone(zone)
    const when = occ.allDay ? `${start.toFormat('ccc LLL d')} all day` : start.toFormat('ccc LLL d HH:mm')
    const who = occ.personIds.map(nameOf).join(', ')
    lines.push(`- ${when} ${occ.title}${who ? ` (${who})` : ''}`)
  }

  const chores = readers.choresToday(today)
  lines.push('', "Today's chores:")
  if (chores.length === 0) lines.push('- none')
  for (const chore of chores.slice(0, 40)) {
    lines.push(
      `- ${chore.title} — ${chore.upForGrabs ? 'up for grabs' : nameOf(chore.personId)} — ★${chore.starsValue}${
        chore.completed ? ' — done' : ''
      }`
    )
  }

  const balances = readers.balances()
  const balanceLines = people.map((p) => `${p.name}: ★${balances.find((b) => b.personId === p.id)?.balance ?? 0}`)
  lines.push('', `Stars: ${balanceLines.join(', ') || 'none'}`)

  const meals = readers.meals(today, dayStart.plus({ days: 7 }).toISODate()!)
  lines.push('', 'Meals this week:')
  if (meals.length === 0) lines.push('- none planned')
  for (const meal of meals.slice(0, 30)) {
    lines.push(`- ${meal.date} ${meal.slot}: ${meal.text}`)
  }

  const lists = readers.lists()
  lines.push('', 'Lists:')
  if (lists.length === 0) lines.push('- none')
  for (const list of lists) {
    const open = list.items.filter((i) => !i.checked)
    lines.push(`- ${list.name} [${list.id}] (${open.length} open): ${open.slice(0, 8).map((i) => i.text).join(', ')}`)
  }

  const rewards = readers.rewards()
  lines.push('', 'Rewards on offer:')
  if (rewards.length === 0) lines.push('- none')
  for (const reward of rewards) lines.push(`- ${reward.title} — ★${reward.costStars}`)

  const reminders = readers.reminders()
  lines.push('', 'Reminders coming up:')
  if (reminders.length === 0) lines.push('- none')
  for (const reminder of reminders.slice(0, 20)) {
    const at = DateTime.fromISO(reminder.dueAt, { zone: 'utc' }).setZone(zone)
    lines.push(`- ${at.toFormat('ccc LLL d HH:mm')} ${reminder.title}`)
  }

  return lines.join('\n')
}

export function createAssistantService(deps: { ai: AiService; readers: AssistantReaders }) {
  const { ai, readers } = deps

  /**
   * One question in, one answer out. The assistant never writes: it proposes
   * actions and the display applies the ones a person confirms.
   */
  async function ask(input: AssistantAskInput): Promise<AssistantReply> {
    if (!input.question.trim()) throw invalid('Ask something first')
    const history: AssistantTurn[] = (input.history ?? []).slice(-6)
    const context = buildAssistantContext(readers)
    const userPrompt = [
      context,
      '',
      'Conversation so far:',
      ...(history.length === 0
        ? ['- (first question)']
        : history.map((turn) => `- ${turn.role === 'user' ? 'They' : 'You'}: ${turn.text}`)),
      '',
      `Their question: ${input.question.trim()}`
    ].join('\n')

    const text = await ai.complete([
      { role: 'system', content: ASSISTANT_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt }
    ])
    return parseAssistantReply(text)
  }

  return { ask }
}

export type AssistantService = ReturnType<typeof createAssistantService>
