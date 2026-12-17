import { useState } from 'react'
import { DateTime } from 'luxon'
import type { AssistantAction, AssistantTurn } from '@shared/types'
import { describeAssistantAction } from '@shared/assistant'
import { ipcInvoke } from '../../api/client'
import { useAssistant, useAuthMutations, useAuthStatus, useCalendars, useLists } from '../../api/hooks'
import { ZONE, useUi } from '../../stores/uiStore'
import { useToasts } from '../../stores/toastStore'
import { useQueryClient } from '@tanstack/react-query'
import { PinDialog } from '../../components/PinDialog'
import { OskInput } from '../../components/Osk'
import { BigButton } from '../../components/ui'
import { CheckIcon, LockIcon, PlusIcon, XIcon } from '../../components/icons'

interface Bubble {
  role: 'user' | 'assistant'
  text: string
  /** actions offered with this answer; keyed so one can be applied or dropped */
  actions?: { action: AssistantAction; applied: boolean; skipped: boolean }[]
}

const EXAMPLE_QUESTIONS = [
  'What is on this week?',
  'Who has the most stars?',
  "Add swimming every Tuesday at 4pm for Emma",
  'Remind us to take the bins out at 7pm'
]

function utcIso(dt: DateTime): string {
  return dt.toUTC().toISO({ suppressMilliseconds: true })!
}

export function AssistantView() {
  const ask = useAssistant()
  const { data: authStatus } = useAuthStatus()
  const auth = useAuthMutations()
  const { data: calendars = [] } = useCalendars()
  const { data: lists = [] } = useLists()
  const queryClient = useQueryClient()
  const pushToast = useToasts((s) => s.push)
  const setSettingsOpen = useUi((s) => s.setSettingsOpen)

  const [bubbles, setBubbles] = useState<Bubble[]>([])
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState<{ bubble: number; index: number; value: AssistantAction } | null>(null)
  const [pinError, setPinError] = useState<string | null>(null)

  const history = (): AssistantTurn[] =>
    bubbles.map((b) => ({ role: b.role, text: b.text })).slice(-6)

  const send = (text: string): void => {
    const trimmed = text.trim()
    if (!trimmed || ask.isPending) return
    setQuestion('')
    setBubbles((prev) => [...prev, { role: 'user', text: trimmed }])
    ask.mutate(
      { question: trimmed, history: history() },
      {
        onSuccess: (reply) => {
          setBubbles((prev) => [
            ...prev,
            {
              role: 'assistant',
              text: reply.reply,
              actions: reply.actions.map((action) => ({ action, applied: false, skipped: false }))
            }
          ])
        }
      }
    )
  }

  /** Apply one confirmed action through the channel a form would use. */
  const apply = async (action: AssistantAction): Promise<void> => {
    switch (action.kind) {
      case 'event': {
        const calendarId = calendars.find((c) => !c.readOnly)?.id
        if (!calendarId) throw new Error('No writable calendar — add one in Settings → Calendars')
        const allDay = !action.startTime || !action.endTime
        const start = DateTime.fromISO(`${action.date}T${action.startTime ?? '00:00'}`, { zone: ZONE })
        const endGuess = allDay
          ? start.plus({ days: 1 })
          : DateTime.fromISO(`${action.date}T${action.endTime}`, { zone: ZONE })
        const end = endGuess > start ? endGuess : start.plus({ hours: 1 })
        await ipcInvoke('events:create', {
          calendarId,
          title: action.title,
          start: utcIso(start),
          end: utcIso(end),
          tz: ZONE,
          allDay,
          personIds: action.personIds
        })
        void queryClient.invalidateQueries({ queryKey: ['occurrences'] })
        break
      }
      case 'chore': {
        await ipcInvoke('chores:create', {
          title: action.title,
          personId: action.personId,
          starsValue: action.starsValue
        })
        void queryClient.invalidateQueries({ queryKey: ['chores'] })
        void queryClient.invalidateQueries({ queryKey: ['choresDay'] })
        break
      }
      case 'reward': {
        await ipcInvoke('rewards:create', { title: action.title, costStars: action.costStars })
        void queryClient.invalidateQueries({ queryKey: ['rewards'] })
        break
      }
      case 'reminder': {
        await ipcInvoke('reminders:create', {
          title: action.title,
          anchorDate: action.anchorDate,
          atTime: action.atTime
        })
        void queryClient.invalidateQueries({ queryKey: ['reminders'] })
        void queryClient.invalidateQueries({ queryKey: ['reminderUpcoming'] })
        break
      }
      case 'listItem': {
        await ipcInvoke('listItems:add', { listId: action.listId, text: action.text })
        void queryClient.invalidateQueries({ queryKey: ['lists'] })
        break
      }
    }
  }

  const markApplied = (bubbleIndex: number, actionIndex: number, applied: boolean): void => {
    setBubbles((prev) =>
      prev.map((b, i) =>
        i !== bubbleIndex || !b.actions
          ? b
          : {
              ...b,
              actions: b.actions.map((a, j) =>
                j !== actionIndex ? a : applied ? { ...a, applied: true } : { ...a, skipped: true }
              )
            }
      )
    )
  }

  const commit = (bubbleIndex: number, actionIndex: number, action: AssistantAction): void => {
    void apply(action)
      .then(() => {
        markApplied(bubbleIndex, actionIndex, true)
        pushToast('Done — added to the kiosk')
      })
      .catch((err: Error) => pushToast(err.message))
  }

  const runAction = (bubbleIndex: number, actionIndex: number, action: AssistantAction): void => {
    // nothing is written without the parent PIN, even for the ungated channels
    if (!authStatus?.pinSet) {
      commit(bubbleIndex, actionIndex, action)
      return
    }
    setPinError(null)
    setPending({ bubble: bubbleIndex, index: actionIndex, value: action })
  }

  return (
    <div className="flex h-full flex-col px-6 pb-6">
      <div className="animate-rise mb-4 flex items-end gap-4">
        <div className="flex-1">
          <div className="font-display text-4xl">Assistant</div>
          <div className="text-base font-semibold text-ink-soft">
            Ask about your own family data — it answers, and proposes changes you confirm
          </div>
        </div>
      </div>

      <div className="mb-3 min-h-0 flex-1 overflow-y-auto">
        {bubbles.length === 0 ? (
          <div className="animate-rise mt-10 flex flex-col items-center gap-4">
            <p className="max-w-lg text-center text-base font-semibold text-ink-soft">
              Try one of these, or ask anything about the week, the chores, the stars or the shopping list.
            </p>
            <div className="flex max-w-2xl flex-wrap justify-center gap-2">
              {EXAMPLE_QUESTIONS.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => send(example)}
                  className="pressable rounded-full bg-paper-deep px-4 py-2 text-base font-bold text-ink-soft"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {bubbles.map((bubble, i) => (
              <div key={i} className={`flex ${bubble.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[46rem] rounded-3xl px-5 py-3 ${
                    bubble.role === 'user' ? 'bg-ink text-paper' : 'bg-card shadow-card'
                  }`}
                >
                  <p className="text-lg font-semibold whitespace-pre-wrap">{bubble.text}</p>
                  {bubble.actions && bubble.actions.length > 0 && (
                    <div className="mt-3 flex flex-col gap-2">
                      {bubble.actions.map((entry, j) => (
                        <div
                          key={j}
                          className={`flex items-center gap-2 rounded-2xl bg-paper-deep/60 p-2 ${
                            entry.skipped ? 'opacity-40' : ''
                          }`}
                        >
                          <span className="min-w-0 flex-1 text-sm font-bold">
                            {describeAssistantAction(entry.action, lists)}
                          </span>
                          {entry.applied ? (
                            <span className="flex items-center gap-1 text-sm font-extrabold text-ember-deep">
                              <CheckIcon size={16} /> added
                            </span>
                          ) : entry.skipped ? (
                            <span className="text-sm font-bold text-ink-faint">skipped</span>
                          ) : (
                            <>
                              <BigButton onClick={() => runAction(i, j, entry.action)}>
                                <span className="flex items-center gap-1">
                                  {authStatus?.pinSet && <LockIcon size={16} />}
                                  Add it
                                </span>
                              </BigButton>
                              <BigButton variant="ghost" onClick={() => markApplied(i, j, false)}>
                                <XIcon size={16} />
                              </BigButton>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {ask.isPending && (
              <div className="flex justify-start">
                <div className="rounded-3xl bg-card px-5 py-3 text-lg font-semibold text-ink-faint shadow-card">
                  Thinking…
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <OskInput
          value={question}
          onChange={setQuestion}
          placeholder="Ask something, or say what to add…"
        />
        <BigButton onClick={() => send(question)} disabled={!question.trim() || ask.isPending}>
          <span className="flex items-center gap-2">
            <PlusIcon size={18} /> Ask
          </span>
        </BigButton>
      </div>

      {ask.isError && (
        <div className="mt-2 flex items-center gap-3">
          <span className="text-sm font-bold text-ember-deep">{ask.error.message}</span>
          <BigButton variant="ghost" onClick={() => setSettingsOpen(true)}>
            Open AI settings
          </BigButton>
        </div>
      )}

      <PinDialog
        open={pending !== null}
        title="Parent PIN to change anything"
        error={pinError}
        onClose={() => setPending(null)}
        onSubmit={(pin) =>
          auth.verifyPin.mutate(
            { pin },
            {
              onSuccess: (res) => {
                if (!res.valid) {
                  setPinError('Wrong PIN — try again')
                  return
                }
                const target = pending
                setPending(null)
                setPinError(null)
                if (target) commit(target.bubble, target.index, target.value)
              }
            }
          )
        }
      />
    </div>
  )
}
