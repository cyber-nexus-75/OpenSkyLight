import { describe, expect, it } from 'vitest'
import type { AiService } from '../../src/main/services/aiService'
import {
  ASSISTANT_SYSTEM_PROMPT,
  buildAssistantContext,
  createAssistantService,
  parseAssistantReply,
  type AssistantReaders
} from '../../src/main/services/assistantService'
import { describeAssistantAction } from '../../src/shared/assistant'
import { AppError } from '../../src/main/services/errors'

const CHI = 'America/Chicago'

function readers(overrides: Partial<AssistantReaders> = {}): AssistantReaders {
  return {
    deviceTz: () => CHI,
    today: () => '2026-03-10',
    people: () => [
      { id: 'p1', name: 'Emma', color: '#46A758', role: 'child', sortOrder: 0, avatarUrl: null, birthday: null, birthYear: null },
      { id: 'p2', name: 'Alex', color: '#0091FF', role: 'parent', sortOrder: 1, avatarUrl: null, birthday: null, birthYear: null }
    ],
    occurrences: () => [
      {
        key: 'e1|2026-03-10T20:00:00Z',
        eventId: 'e1',
        masterId: 'e1',
        calendarId: 'c1',
        title: 'Dentist',
        location: null,
        start: '2026-03-10T20:00:00Z',
        end: '2026-03-10T21:00:00Z',
        allDay: false,
        isRecurring: false,
        recurrence: null,
        personIds: ['p1'],
        calendarName: 'Family',
        calendarColor: '#0091FF',
        color: '#46A758',
        description: null
      } as never
    ],
    choresToday: () => [
      {
        choreId: 'ch1',
        title: 'Dishes',
        icon: null,
        personId: 'p1',
        upForGrabs: false,
        claimerId: null,
        starsValue: 2,
        routine: 'evening',
        completed: false
      }
    ],
    balances: () => [{ personId: 'p1', balance: 12 }],
    meals: () => [
      { id: 'm1', date: '2026-03-10', slot: 'dinner', text: 'Tacos', recipeId: null, personIds: [], sortOrder: 0 }
    ],
    lists: () => [
      {
        id: 'l1',
        name: 'Groceries',
        color: '#0091FF',
        kind: 'grocery',
        items: [
          { id: 'i1', listId: 'l1', text: 'milk', checked: false, sortOrder: 0 },
          { id: 'i2', listId: 'l1', text: 'bread', checked: true, sortOrder: 1 }
        ]
      } as never
    ],
    rewards: () => [{ id: 'r1', title: 'Movie night', icon: null, costStars: 5, active: true }],
    reminders: () => [
      {
        reminderId: 'rem1',
        title: 'Bins out',
        personId: null,
        occurrenceStart: '2026-03-10T00:00:00Z',
        dueAt: '2026-03-10T00:00:00Z',
        snoozed: false
      }
    ],
    ...overrides
  }
}

describe('parseAssistantReply', () => {
  it('keeps a valid action of every kind', () => {
    const reply = parseAssistantReply(
      JSON.stringify({
        reply: 'Added everything.',
        actions: [
          { kind: 'event', title: 'Swim', date: '2026-03-11', startTime: '16:00', endTime: '17:00', personIds: ['p1'] },
          { kind: 'chore', title: 'Dishes', personId: 'p1', starsValue: 2 },
          { kind: 'reward', title: 'Movie night', costStars: 5 },
          { kind: 'reminder', title: 'Bins out', anchorDate: '2026-03-10', atTime: '19:00' },
          { kind: 'listItem', listId: 'l1', text: 'milk' }
        ]
      })
    )
    expect(reply.actions.map((a) => a.kind)).toEqual(['event', 'chore', 'reward', 'reminder', 'listItem'])
  })

  it('drops an action it does not recognise instead of losing the answer', () => {
    const reply = parseAssistantReply(
      JSON.stringify({
        reply: 'Sure.',
        actions: [
          { kind: 'launchMissiles', target: 'kitchen' },
          { kind: 'reward', title: 'Zoo trip', costStars: 20 }
        ]
      })
    )
    expect(reply.reply).toBe('Sure.')
    expect(reply.actions).toEqual([{ kind: 'reward', title: 'Zoo trip', costStars: 20 }])
  })

  it('drops an action with a malformed field rather than accepting half of it', () => {
    const reply = parseAssistantReply(
      JSON.stringify({
        reply: 'ok',
        actions: [
          { kind: 'reminder', title: 'Bins', anchorDate: '2026-13-45', atTime: '25:99' },
          { kind: 'chore', title: 'Dishes', personId: null, starsValue: 1 }
        ]
      })
    )
    expect(reply.actions).toHaveLength(1)
    expect(reply.actions[0].kind).toBe('chore')
  })

  it('tolerates a model that wraps its JSON in prose', () => {
    const reply = parseAssistantReply('Here you go:\n{"reply":"Two events today."}\nAnything else?')
    expect(reply.reply).toBe('Two events today.')
    expect(reply.actions).toEqual([])
  })

  it('refuses a reply that is not JSON at all', () => {
    expect(() => parseAssistantReply('I cannot help with that.')).toThrow(AppError)
  })

  it('refuses a reply with no text', () => {
    expect(() => parseAssistantReply('{"actions":[]}')).toThrow(/expected shape/)
  })
})

describe('buildAssistantContext', () => {
  const context = buildAssistantContext(readers())

  it('names the day and the zone so relative dates resolve', () => {
    expect(context).toContain('Today is 2026-03-10 (America/Chicago)')
  })

  it('carries the ids the model is only allowed to use', () => {
    expect(context).toContain('Emma [p1] (child)')
    expect(context).toContain('Groceries [l1]')
  })

  it('summarises the calendar, chores, stars, meals, rewards and reminders', () => {
    expect(context).toContain('Dentist')
    expect(context).toContain('Dishes — Emma — ★2')
    expect(context).toContain('Emma: ★12')
    expect(context).toContain('dinner: Tacos')
    expect(context).toContain('milk') // open items only
    expect(context).not.toContain('bread') // checked items are noise
    expect(context).toContain('Movie night — ★5')
    expect(context).toContain('Bins out')
  })

  it('says so plainly when the family has nothing on', () => {
    const empty = buildAssistantContext(
      readers({
        people: () => [],
        occurrences: () => [],
        choresToday: () => [],
        meals: () => [],
        lists: () => [],
        rewards: () => [],
        reminders: () => [],
        balances: () => []
      })
    )
    expect(empty).toContain('nobody added yet')
    expect(empty).toContain('- none')
  })
})

describe('createAssistantService', () => {
  function aiStub(capture: { messages?: unknown[] }): AiService {
    return {
      getStatus: () => ({ configured: true, endpointUrl: null, model: null }),
      setConfig: () => undefined,
      clearConfig: () => undefined,
      importEvents: async () => [],
      complete: async (messages: unknown[]) => {
        capture.messages = messages
        return JSON.stringify({
          reply: 'Swimming is on Tuesday.',
          actions: [{ kind: 'event', title: 'Swimming', date: '2026-03-11', startTime: '16:00', endTime: '17:00', personIds: ['p1'] }]
        })
      }
    } as unknown as AiService
  }

  it('sends the family context and the question, and returns the parsed answer', async () => {
    const capture: { messages?: unknown[] } = {}
    const service = createAssistantService({ ai: aiStub(capture), readers: readers() })
    const reply = await service.ask({ question: 'When is swimming?' })

    const messages = capture.messages as { role: string; content: string }[]
    expect(messages[0]).toEqual({ role: 'system', content: ASSISTANT_SYSTEM_PROMPT })
    expect(messages[1].content).toContain("Today is 2026-03-10")
    expect(messages[1].content).toContain('When is swimming?')
    expect(reply.reply).toBe('Swimming is on Tuesday.')
    expect(reply.actions[0].kind).toBe('event')
  })

  it('passes earlier turns so a follow-up makes sense', async () => {
    const capture: { messages?: unknown[] } = {}
    const service = createAssistantService({ ai: aiStub(capture), readers: readers() })
    await service.ask({
      question: 'And the week after?',
      history: [
        { role: 'user', text: 'What is on this week?' },
        { role: 'assistant', text: 'Dentist on Tuesday.' }
      ]
    })
    const prompt = (capture.messages as { content: string }[])[1].content
    expect(prompt).toContain('They: What is on this week?')
    expect(prompt).toContain('You: Dentist on Tuesday.')
  })

  it('refuses an empty question instead of calling the endpoint', async () => {
    const capture: { messages?: unknown[] } = {}
    const service = createAssistantService({ ai: aiStub(capture), readers: readers() })
    await expect(service.ask({ question: '   ' })).rejects.toThrow(/Ask something/)
    expect(capture.messages).toBeUndefined()
  })
})

describe('describeAssistantAction', () => {
  it('reads as a sentence a person can check before agreeing', () => {
    expect(
      describeAssistantAction(
        { kind: 'event', title: 'Swim', date: '2026-03-11', startTime: '16:00', endTime: '17:00', personIds: [] },
        []
      )
    ).toBe('Calendar: “Swim” on 2026-03-11 at 16:00')
    expect(
      describeAssistantAction({ kind: 'listItem', listId: 'l1', text: 'milk' }, [{ id: 'l1', name: 'Groceries' }])
    ).toBe('Add “milk” to Groceries')
  })
})
