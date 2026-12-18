import type { EmojiChoice } from '@shared/emoji'
import { FieldLabel } from './ui'

/**
 * The picture a chore or a reward wears. A grid of the things that actually
 * happen in a house, because a wall display is read at a glance by someone who
 * cannot read the title yet: the emoji is chosen by pointing at it, not typed.
 *
 * Picking the one that is already chosen clears it, so "no picture" needs no
 * separate switch — and the clear affordance is the same size as the rest, which
 * is what a finger needs.
 */
export function EmojiField({
  value,
  onChange,
  choices,
  label
}: {
  value: string | null
  onChange: (emoji: string | null) => void
  choices: readonly EmojiChoice[]
  label: string
}) {
  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      {/* capped: thirty-two pictures at finger size would push a dialog's own
          actions off the wall's screen */}
      <div className="flex max-h-44 flex-wrap gap-2 overflow-y-auto pr-1">
        {choices.map((choice) => {
          const on = value === choice.emoji
          return (
            <button
              key={choice.emoji}
              type="button"
              aria-label={choice.label}
              aria-pressed={on}
              title={choice.label}
              onClick={() => onChange(on ? null : choice.emoji)}
              className={`pressable flex h-12 w-12 items-center justify-center rounded-xl text-2xl leading-none ${
                on ? 'bg-ember shadow-card' : 'bg-paper-deep/60'
              }`}
            >
              <span aria-hidden>{choice.emoji}</span>
            </button>
          )
        })}
        <button
          type="button"
          aria-pressed={value === null}
          onClick={() => onChange(null)}
          className={`pressable flex h-12 items-center rounded-xl px-3 text-sm font-extrabold ${
            value === null ? 'bg-card text-ink shadow-card' : 'bg-paper-deep/60 text-ink-soft'
          }`}
        >
          No picture
        </button>
      </div>
    </div>
  )
}
