import { useState } from 'react'
import type { PersonDto, RedemptionDto, RewardDto } from '@shared/types'
import {
  useBalances,
  usePeople,
  useRedemptionHistory,
  useRedemptions,
  useRewardMutations,
  useRewards
} from '../../api/hooks'
import { useToasts } from '../../stores/toastStore'
import { Avatar } from '../../components/Avatar'
import { OskInput } from '../../components/Osk'
import { BigButton, Dialog, FieldLabel, SegmentedControl } from '../../components/ui'
import { CheckIcon, MinusIcon, PencilIcon, PlusIcon, TrashIcon } from '../../components/icons'
import { local } from '../../lib/format'
import { EmojiField } from '../../components/EmojiField'
import { REWARD_EMOJI } from '@shared/emoji'

const COST_PRESETS = [5, 10, 20, 50]

/** The picture a child knows the reward by, then its name. */
function RewardName({ icon, title }: { icon: string | null; title: string }) {
  return (
    <>
      {icon && (
        <span aria-hidden className="mr-1.5">
          {icon}
        </span>
      )}
      {title}
    </>
  )
}

function statusLabel(status: RedemptionDto['status']): string {
  return status === 'pending' ? 'waiting for a parent' : 'given'
}

export function RewardsView() {
  const { data: people = [] } = usePeople()
  const { data: balances = [] } = useBalances()
  const { data: pending = [] } = useRedemptions()
  const { data: history = [] } = useRedemptionHistory(50)
  const mutations = useRewardMutations()
  const pushToast = useToasts((s) => s.push)

  const [mode, setMode] = useState<'store' | 'manage'>('store')
  const { data: rewards = [] } = useRewards(mode === 'manage')
  const [personId, setPersonId] = useState<string | null>(null)
  const [editing, setEditing] = useState<RewardDto | 'new' | null>(null)
  const [title, setTitle] = useState('')
  const [icon, setIcon] = useState<string | null>(null)
  const [cost, setCost] = useState(10)

  // children first — they are the ones earning stars — but never hide a parent
  const kids = people.filter((p) => p.role === 'child')
  const candidates = kids.length > 0 ? [...kids, ...people.filter((p) => p.role !== 'child')] : people
  const selected: PersonDto | undefined = candidates.find((p) => p.id === personId) ?? candidates[0]
  const balanceOf = (id: string): number => balances.find((b) => b.personId === id)?.balance ?? 0
  // a redemption carries the title, not the picture; a paused reward is not in
  // the store list, so this falls back to no picture rather than inventing one
  const iconOf = (rewardId: string): string | null => rewards.find((r) => r.id === rewardId)?.icon ?? null
  const nameOf = (id: string): string => people.find((p) => p.id === id)?.name ?? 'Someone'

  const openEditor = (reward: RewardDto | 'new'): void => {
    setEditing(reward)
    if (reward === 'new') {
      setTitle('')
      setIcon(null)
      setCost(10)
      return
    }
    setTitle(reward.title)
    setIcon(reward.icon)
    setCost(reward.costStars)
  }

  const save = (): void => {
    if (!title.trim() || cost < 1) return
    const input = { title: title.trim(), icon, costStars: cost }
    if (editing === 'new') mutations.create.mutate(input, { onSuccess: () => setEditing(null) })
    else if (editing) mutations.update.mutate({ id: editing.id, ...input }, { onSuccess: () => setEditing(null) })
  }

  const redeem = (reward: RewardDto, person: PersonDto): void => {
    mutations.redeem.mutate(
      { rewardId: reward.id, personId: person.id },
      {
        onSuccess: () =>
          pushToast(`${person.name} asked for "${reward.title}" — a parent needs to approve it`)
      }
    )
  }

  return (
    <div className="flex h-full flex-col px-6 pb-6">
      <div className="animate-rise mb-4 flex items-end gap-4">
        <div className="flex-1">
          <div className="font-display text-4xl">Rewards</div>
          <div className="text-base font-semibold text-ink-soft">
            {selected ? `${selected.name} has ★ ${balanceOf(selected.id)}` : 'Add family members in Settings'}
          </div>
        </div>
        <SegmentedControl<'store' | 'manage'>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'store', label: 'Store' },
            { value: 'manage', label: 'Manage' }
          ]}
        />
        {mode === 'manage' && (
          <BigButton onClick={() => openEditor('new')}>
            <span className="flex items-center gap-2">
              <PlusIcon className="h-5 w-5" /> Add reward
            </span>
          </BigButton>
        )}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto lg:grid-cols-[16rem_1fr]">
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-extrabold tracking-wide text-ink-faint uppercase">Family</h2>
          {candidates.map((person) => {
            const on = person.id === selected?.id
            return (
              <button
                key={person.id}
                type="button"
                onClick={() => setPersonId(person.id)}
                className={`pressable flex min-h-16 items-center gap-3 rounded-2xl p-3 text-left ${
                  on ? 'bg-card shadow-card' : 'bg-paper-deep/40'
                }`}
              >
                <Avatar person={person} className="h-10 w-10 rounded-full text-sm" />
                <span className="min-w-0 flex-1 truncate text-lg font-bold">{person.name}</span>
                <span className="shrink-0 font-display text-xl text-ember-deep">★ {balanceOf(person.id)}</span>
              </button>
            )
          })}
        </section>

        <section className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rewards.length === 0 && (
              <p className="text-base font-semibold text-ink-soft">
                No rewards yet — {mode === 'manage' ? 'add the first one above.' : 'a parent can add them in Manage.'}
              </p>
            )}
            {rewards.map((reward) => {
              const affordable = selected ? balanceOf(selected.id) >= reward.costStars : false
              return (
                <div
                  key={reward.id}
                  className={`flex flex-col gap-2 rounded-2xl bg-card p-4 shadow-card ${
                    reward.active ? '' : 'opacity-50'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {reward.icon && (
                      <span aria-hidden className="shrink-0 text-4xl leading-none">
                        {reward.icon}
                      </span>
                    )}
                    <span className="min-w-0 flex-1 text-lg font-bold">{reward.title}</span>
                    <span className="shrink-0 font-display text-xl text-ember-deep">★ {reward.costStars}</span>
                  </div>
                  {!reward.active && <span className="text-sm font-bold text-ink-faint">paused</span>}
                  {mode === 'store' ? (
                    <BigButton
                      onClick={() => selected && redeem(reward, selected)}
                      disabled={!affordable || !selected || mutations.redeem.isPending}
                    >
                      {affordable ? `Redeem for ${selected?.name ?? '…'}` : `★ ${reward.costStars} to go`}
                    </BigButton>
                  ) : (
                    <div className="flex gap-2">
                      <BigButton variant="ghost" onClick={() => openEditor(reward)}>
                        <span className="flex items-center gap-1">
                          <PencilIcon className="h-4 w-4" /> Edit
                        </span>
                      </BigButton>
                      <BigButton
                        variant="ghost"
                        onClick={() => mutations.update.mutate({ id: reward.id, active: !reward.active })}
                      >
                        {reward.active ? 'Pause' : 'Resume'}
                      </BigButton>
                      <BigButton variant="danger" onClick={() => mutations.remove.mutate({ id: reward.id })}>
                        <TrashIcon className="h-4 w-4" />
                      </BigButton>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {pending.length > 0 && (
            <div>
              <h2 className="mb-2 text-sm font-extrabold tracking-wide text-ember-deep uppercase">
                Waiting to be given
              </h2>
              <div className="flex flex-col gap-2">
                {pending.map((redemption) => (
                  <div
                    key={redemption.id}
                    className="flex items-center gap-3 rounded-2xl border-2 border-ember-soft bg-ember-soft/20 p-3"
                  >
                    <span className="min-w-0 flex-1 truncate text-lg font-bold">
                      <RewardName icon={iconOf(redemption.rewardId)} title={redemption.rewardTitle} />
                      <span className="ml-2 text-sm font-bold text-ink-soft">
                        {nameOf(redemption.personId)} · ★ {redemption.starsSpent}
                      </span>
                    </span>
                    <BigButton onClick={() => mutations.grant.mutate({ redemptionId: redemption.id })}>
                      <span className="flex items-center gap-2">
                        <CheckIcon className="h-5 w-5" /> Hand it over
                      </span>
                    </BigButton>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <h2 className="mb-2 text-sm font-extrabold tracking-wide text-ink-faint uppercase">Recently redeemed</h2>
            {history.length === 0 ? (
              <p className="text-base font-semibold text-ink-soft">Nothing redeemed yet.</p>
            ) : (
              <div className="flex flex-col gap-1">
                {history.slice(0, 12).map((redemption) => (
                  <div key={redemption.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
                    <span className="w-16 shrink-0 text-sm font-bold text-ink-faint">
                      {local(redemption.redeemedAt).toFormat('LLL d')}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-base font-bold">
                      <RewardName icon={iconOf(redemption.rewardId)} title={redemption.rewardTitle} />
                    </span>
                    <span className="shrink-0 text-sm font-bold text-ink-soft">{nameOf(redemption.personId)}</span>
                    <span className="shrink-0 text-sm font-extrabold text-ember-deep">★ {redemption.starsSpent}</span>
                    <span
                      className={`w-36 shrink-0 text-right text-xs font-bold ${
                        redemption.status === 'pending' ? 'text-ember-deep' : 'text-ink-faint'
                      }`}
                    >
                      {statusLabel(redemption.status)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'New reward' : 'Edit reward'}
        footer={
          <>
            <BigButton onClick={save} disabled={!title.trim()}>
              Save
            </BigButton>
            {editing && editing !== 'new' && (
              <BigButton
                variant="danger"
                onClick={() => mutations.remove.mutate({ id: editing.id }, { onSuccess: () => setEditing(null) })}
              >
                Delete
              </BigButton>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>What</FieldLabel>
            <OskInput value={title} onChange={setTitle} placeholder="Movie night" autoFocus />
          </div>
          <EmojiField
            label="Picture — for the ones who read with their eyes"
            value={icon}
            onChange={setIcon}
            choices={REWARD_EMOJI}
          />
          <div>
            <FieldLabel>Cost in stars</FieldLabel>
            <div className="flex items-center gap-3">
              <BigButton variant="ghost" onClick={() => setCost((c) => Math.max(1, c - 1))}>
                <MinusIcon className="h-5 w-5" />
              </BigButton>
              <span className="min-w-16 text-center font-display text-3xl">★ {cost}</span>
              <BigButton variant="ghost" onClick={() => setCost((c) => Math.min(999, c + 1))}>
                <PlusIcon className="h-5 w-5" />
              </BigButton>
            </div>
            <div className="mt-2 flex gap-2">
              {COST_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCost(preset)}
                  className={`pressable rounded-full px-4 py-1.5 text-base font-bold ${
                    cost === preset ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                  }`}
                >
                  ★ {preset}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  )
}
