import { useState } from 'react'
import type { PersonDto } from '@shared/types'
import { useMessageMutations, useMessages, usePeople } from '../api/hooks'
import { Card, EmptyNote, PrimaryButton, SectionLabel, TextInput } from '../components/ui'

/**
 * Leaving a message from the phone: the usual way in, because the whole point
 * is saying something when you are not standing at the calendar.
 */
export function MessagesPage() {
  const { data: messages = [], isPending } = useMessages()
  const { data: people = [] } = usePeople()
  const mutations = useMessageMutations()
  const [body, setBody] = useState('')
  const [personId, setPersonId] = useState<string | null>(null)

  const send = (): void => {
    if (body.trim().length === 0) return
    mutations.create.mutate({ body: body.trim(), personId }, { onSuccess: () => setBody('') })
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <SectionLabel>New message</SectionLabel>
        <TextInput value={body} onChange={setBody} placeholder="Leftovers in the fridge" />
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPersonId(null)}
            className={`min-h-10 rounded-full px-3 text-sm font-extrabold ${
              personId === null ? 'bg-ink text-paper' : 'bg-paper-deep text-ink-soft'
            }`}
          >
            The house
          </button>
          {people.map((p: PersonDto) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPersonId(p.id)}
              className={`min-h-10 rounded-full px-3 text-sm font-extrabold ${
                personId === p.id ? 'text-white' : 'bg-paper-deep text-ink-soft'
              }`}
              style={personId === p.id ? { backgroundColor: p.color } : undefined}
            >
              {p.name}
            </button>
          ))}
        </div>
        <div className="mt-4">
          <PrimaryButton onClick={send} disabled={body.trim().length === 0}>
            Show it on the calendar
          </PrimaryButton>
        </div>
      </Card>

      <div>
        <SectionLabel>Sent</SectionLabel>
        {isPending && <EmptyNote>Loading…</EmptyNote>}
        {!isPending && messages.length === 0 && <EmptyNote>Nothing sent yet.</EmptyNote>}
        <div className="flex flex-col gap-2">
          {messages.map((message) => {
            const from = people.find((p) => p.id === message.personId)
            return (
              <Card key={message.id} className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-base font-bold text-ink">{message.body}</div>
                  <div className="text-xs font-bold text-ink-faint">
                    {from ? `${from.name} · ` : ''}
                    {message.dismissedAt ? 'seen' : 'waiting'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => mutations.remove.mutate({ id: message.id })}
                  className="min-h-10 shrink-0 rounded-xl px-3 text-sm font-extrabold text-ink-soft"
                >
                  Delete
                </button>
              </Card>
            )
          })}
        </div>
      </div>
    </div>
  )
}
