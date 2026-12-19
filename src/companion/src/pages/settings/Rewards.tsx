import { useState } from 'react'
import type { RewardDto } from '@shared/types'
import { REWARD_EMOJI } from '@shared/emoji'
import { usePeople, useRedemptions, useRewardMutations, useRewards } from '../../api/hooks'
import { Card, EmptyNote, GhostButton, PrimaryButton, SectionLabel, TextInput, Toggle } from '../../components/ui'

function EmojiPicker({ value, onChange }: { value: string; onChange: (emoji: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {REWARD_EMOJI.map((choice) => (
        <button
          key={choice.emoji}
          type="button"
          aria-label={choice.label}
          aria-pressed={choice.emoji === value}
          onClick={() => onChange(choice.emoji === value ? '' : choice.emoji)}
          className={`pressable flex h-11 w-11 items-center justify-center rounded-xl text-2xl ${
            choice.emoji === value ? 'bg-ember/20 ring-2 ring-ember' : 'bg-paper-deep'
          }`}
        >
          {choice.emoji}
        </button>
      ))}
    </div>
  )
}

function RewardEditor({ reward, onClose }: { reward: RewardDto; onClose: () => void }) {
  const rewards = useRewardMutations()
  const [title, setTitle] = useState(reward.title)
  const [icon, setIcon] = useState(reward.icon ?? '')
  const [cost, setCost] = useState(String(reward.costStars))
  const [active, setActive] = useState(reward.active)
  const [note, setNote] = useState<string | null>(null)

  return (
    <div className="rounded-2xl bg-paper-deep/60 p-3">
      <div className="flex flex-col gap-3">
        <div>
          <SectionLabel>What it is</SectionLabel>
          <TextInput value={title} onChange={setTitle} placeholder="Movie night" />
        </div>
        <div>
          <SectionLabel>Picture</SectionLabel>
          <EmojiPicker value={icon} onChange={setIcon} />
        </div>
        <div>
          <SectionLabel>Stars it costs</SectionLabel>
          <TextInput value={cost} onChange={setCost} placeholder="20" inputMode="numeric" />
        </div>
        <Toggle
          checked={active}
          onChange={setActive}
          label="On offer"
          hint="Off keeps the reward and its history, but it stops showing up."
        />
      </div>
      {note && <p className="mt-2 text-sm font-bold text-ember-deep">{note}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <PrimaryButton
          disabled={rewards.update.isPending}
          onClick={() => {
            const stars = Number(cost)
            if (!title.trim()) return setNote('A title is needed')
            if (!Number.isFinite(stars) || stars < 1) return setNote('Stars must be at least 1')
            rewards.update.mutate(
              { id: reward.id, title: title.trim(), icon: icon || null, costStars: Math.round(stars), active },
              { onSuccess: onClose, onError: (err: Error) => setNote(err.message) }
            )
          }}
        >
          Save
        </PrimaryButton>
        <GhostButton onClick={onClose}>Done</GhostButton>
        <GhostButton
          onClick={() => {
            if (window.confirm(`Remove "${reward.title}"? Stars already spent on it are not refunded.`))
              rewards.remove.mutate({ id: reward.id }, { onSuccess: onClose })
          }}
        >
          Remove
        </GhostButton>
      </div>
    </div>
  )
}

function NewReward({ onDone }: { onDone: () => void }) {
  const rewards = useRewardMutations()
  const [title, setTitle] = useState('')
  const [icon, setIcon] = useState('')
  const [cost, setCost] = useState('10')
  const [note, setNote] = useState<string | null>(null)

  return (
    <div className="rounded-2xl bg-paper-deep/60 p-3">
      <div className="flex flex-col gap-3">
        <div>
          <SectionLabel>What it is</SectionLabel>
          <TextInput value={title} onChange={setTitle} placeholder="Ice cream trip" autoFocus />
        </div>
        <div>
          <SectionLabel>Picture</SectionLabel>
          <EmojiPicker value={icon} onChange={setIcon} />
        </div>
        <div>
          <SectionLabel>Stars it costs</SectionLabel>
          <TextInput value={cost} onChange={setCost} placeholder="10" inputMode="numeric" />
        </div>
      </div>
      {note && <p className="mt-2 text-sm font-bold text-ember-deep">{note}</p>}
      <div className="mt-3 flex gap-2">
        <PrimaryButton
          disabled={rewards.create.isPending}
          onClick={() => {
            const stars = Number(cost)
            if (!title.trim()) return setNote('A title is needed')
            if (!Number.isFinite(stars) || stars < 1) return setNote('Stars must be at least 1')
            rewards.create.mutate(
              { title: title.trim(), icon: icon || null, costStars: Math.round(stars) },
              { onSuccess: onDone, onError: (err: Error) => setNote(err.message) }
            )
          }}
        >
          Add
        </PrimaryButton>
        <GhostButton onClick={onDone}>Cancel</GhostButton>
      </div>
    </div>
  )
}

/**
 * Rewards, and the queue of things children have spent stars on.
 *
 * The display can already show a child what their stars buy; without this card
 * only the wall could say what those things are, which made the phone's star
 * balances a number with nothing behind it.
 */
export function RewardsCard() {
  const { data: rewards } = useRewards()
  const { data: pending } = useRedemptions()
  const { data: people } = usePeople()
  const mutations = useRewardMutations()
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const waiting = (pending ?? []).filter((r) => r.status === 'pending')
  const nameOf = (personId: string): string =>
    people?.find((p) => p.id === personId)?.name ?? 'Someone'

  return (
    <Card>
      <SectionLabel>Rewards</SectionLabel>

      {waiting.length > 0 && (
        <div className="mb-4 rounded-2xl bg-sun/20 p-3">
          <SectionLabel>Waiting to be handed over</SectionLabel>
          <div className="flex flex-col gap-2">
            {waiting.map((redemption) => (
              <div key={redemption.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 text-sm font-bold">
                  {nameOf(redemption.personId)} · {redemption.rewardTitle} · {redemption.starsSpent}★
                </span>
                <PrimaryButton
                  disabled={mutations.grant.isPending}
                  onClick={() => mutations.grant.mutate({ redemptionId: redemption.id })}
                >
                  Given
                </PrimaryButton>
              </div>
            ))}
          </div>
        </div>
      )}

      {adding ? (
        <NewReward onDone={() => setAdding(false)} />
      ) : (
        <div className="flex flex-col gap-2">
          {(rewards ?? []).map((reward) =>
            editing === reward.id ? (
              <RewardEditor key={reward.id} reward={reward} onClose={() => setEditing(null)} />
            ) : (
              <button
                key={reward.id}
                type="button"
                onClick={() => setEditing(reward.id)}
                className="pressable flex items-center gap-3 rounded-2xl bg-paper-deep/40 px-3 py-2 text-left"
              >
                <span className="text-2xl">{reward.icon ?? '⭐'}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-extrabold">{reward.title}</span>
                  <span className="block text-xs font-semibold text-ink-faint">
                    {reward.costStars}★{reward.active ? '' : ' · not on offer'}
                  </span>
                </span>
                <span className="text-sm font-extrabold text-ink-faint">Edit</span>
              </button>
            )
          )}
          {(rewards ?? []).length === 0 && <EmptyNote>No rewards yet.</EmptyNote>}
          {!adding && <GhostButton onClick={() => setAdding(true)}>Add a reward</GhostButton>}
        </div>
      )}
    </Card>
  )
}
