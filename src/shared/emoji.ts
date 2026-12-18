/**
 * A picture instead of a word, for the two things a child reads without
 * reading: what needs doing, and what it buys.
 *
 * Both tables already had an `icon` column and both DTOs carried it; nothing
 * ever wrote it and nothing ever drew it. This is the rule for what may sit in
 * that column, and the short lists the pickers offer, so a chore and a reward
 * are drawn the same way in every view.
 */

/** A suggestion a picker can offer: the character, and what it means out loud. */
export interface EmojiChoice {
  emoji: string
  label: string
}

/**
 * Still a list rather than a keyboard: eight per row on a 1280-wide screen, and
 * the things that actually happen in a house — including the toys a reward is
 * usually spent on.
 */
export const CHORE_EMOJI: readonly EmojiChoice[] = [
  { emoji: '🧹', label: 'Sweep' },
  { emoji: '🧽', label: 'Wipe' },
  { emoji: '🛏️', label: 'Make the bed' },
  { emoji: '🗑️', label: 'Take out the rubbish' },
  { emoji: '🍽️', label: 'Dishes' },
  { emoji: '🧺', label: 'Laundry' },
  { emoji: '🚿', label: 'Shower' },
  { emoji: '🦷', label: 'Brush teeth' },
  { emoji: '🪥', label: 'Toothbrush' },
  { emoji: '🐕', label: 'Feed the dog' },
  { emoji: '🐈', label: 'Feed the cat' },
  { emoji: '🪴', label: 'Water the plants' },
  { emoji: '🧸', label: 'Tidy toys' },
  { emoji: '📚', label: 'Homework' },
  { emoji: '🎒', label: 'Pack the bag' },
  { emoji: '🚲', label: 'Bike away' },
  { emoji: '🧼', label: 'Wash up' },
  { emoji: '🚗', label: 'Wash the car' },
  { emoji: '🍳', label: 'Cook dinner' },
  { emoji: '🍴', label: 'Lay the table' },
  { emoji: '🧴', label: 'Tidy the bathroom' },
  { emoji: '🧦', label: 'Put the washing away' }
]

export const REWARD_EMOJI: readonly EmojiChoice[] = [
  { emoji: '🍿', label: 'Movie night' },
  { emoji: '🍦', label: 'Ice cream' },
  { emoji: '🍕', label: 'Pizza' },
  { emoji: '🎮', label: 'Game time' },
  { emoji: '🎬', label: 'Cinema' },
  { emoji: '🏊', label: 'Swimming' },
  { emoji: '⚽', label: 'Football' },
  { emoji: '🎨', label: 'Craft kit' },
  { emoji: '🧩', label: 'Puzzle' },
  { emoji: '📖', label: 'New book' },
  { emoji: '🎟️', label: 'Day out' },
  { emoji: '💰', label: 'Pocket money' },
  { emoji: '🧁', label: 'Bake something' },
  { emoji: '🛌', label: 'Sleepover' },
  { emoji: '🎧', label: 'Music time' },
  { emoji: '🚗', label: 'Car trip' },
  { emoji: '🎁', label: 'A present' },
  { emoji: '🧸', label: 'A new toy' },
  { emoji: '🏎️', label: 'A toy car' },
  { emoji: '🚙', label: 'A toy truck' },
  { emoji: '🚂', label: 'Train set' },
  { emoji: '🧱', label: 'Building blocks' },
  { emoji: '🤖', label: 'A robot' },
  { emoji: '🦕', label: 'A dinosaur' },
  { emoji: '🪁', label: 'A kite' },
  { emoji: '🛹', label: 'Skateboard' },
  { emoji: '🛴', label: 'Scooter' },
  { emoji: '🎠', label: 'Fair ride' },
  { emoji: '🎡', label: 'Funfair' },
  { emoji: '🎢', label: 'Rollercoaster' },
  { emoji: '🍫', label: 'Chocolate' },
  { emoji: '🍪', label: 'Biscuits' }
]

/** How wide a stored emoji may get, in UTF-16 units, before it is not one. */
const EMOJI_MAX_LENGTH = 32

/**
 * The first thing a person typed, if that thing is a picture. `Intl.Segmenter`
 * is what keeps a flag (two code points) or a family (four, joined) in one
 * piece; where it is missing, taking the first code point is a close enough
 * rule, and a torn flag is not worth a second code path.
 */
function firstGrapheme(value: string): string {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  for (const { segment } of segmenter.segment(value)) return segment
  return ''
}

/**
 * What to store for an emoji field, or null to store nothing.
 *
 * A single picture, not a word: the column is drawn at 30px next to a title, so
 * text there would read as a second title in a smaller font. Letters and digits
 * are therefore dropped along with everything after the first grapheme, and an
 * input that is only letters becomes null — the caller keeps its title.
 */
export function sanitizeEmoji(value: string | null | undefined): string | null {
  if (value == null) return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  const grapheme = firstGrapheme(trimmed)
  if (grapheme === '' || grapheme.length > EMOJI_MAX_LENGTH) return null
  if (/[0-9A-Za-z]/.test(grapheme)) return null
  return grapheme
}

/** Whether a value is already exactly what `sanitizeEmoji` would store. */
export function isEmoji(value: string | null | undefined): boolean {
  if (value == null || value === '') return false
  return sanitizeEmoji(value) === value
}
