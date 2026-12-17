import { describe, expect, it } from 'vitest'
import { CHORE_EMOJI, REWARD_EMOJI, isEmoji, sanitizeEmoji } from '@shared/emoji'
import { choreCreateSchema, choreUpdateSchema, rewardCreateSchema, rewardUpdateSchema } from '@shared/ipc/schemas'

describe('the emoji a chore or a reward wears', () => {
  it('keeps one picture, and nothing a title could hide in', () => {
    expect(sanitizeEmoji('🧹')).toBe('🧹')
    expect(sanitizeEmoji('  🍿  ')).toBe('🍿')
    // two emoji pasted together are still one picture's worth of column
    expect(sanitizeEmoji('🧹🧽')).toBe('🧹')
    // a word is not a picture: the row already has a title, and this is drawn at 30px
    expect(sanitizeEmoji('Dishes')).toBeNull()
    // a pasted line keeps its picture and loses the words
    expect(sanitizeEmoji('🧹 dishes')).toBe('🧹')
    expect(sanitizeEmoji('5')).toBeNull()
    expect(sanitizeEmoji('')).toBeNull()
    expect(sanitizeEmoji('   ')).toBeNull()
    expect(sanitizeEmoji(null)).toBeNull()
    expect(sanitizeEmoji(undefined)).toBeNull()
  })

  it('keeps a flag or a joined family whole, rather than tearing a code point off', () => {
    expect(sanitizeEmoji('🇬🇧')).toBe('🇬🇧')
    expect(sanitizeEmoji('👨‍👩‍👧')).toBe('👨‍👩‍👧')
    // skin tone belongs to the hand it is on
    expect(sanitizeEmoji('👍🏽')).toBe('👍🏽')
  })

  it('answers whether a stored value is already what the rule would write', () => {
    expect(isEmoji('🧹')).toBe(true)
    expect(isEmoji('🇬🇧')).toBe(true)
    expect(isEmoji('dishes')).toBe(false)
    expect(isEmoji('')).toBe(false)
    expect(isEmoji(null)).toBe(false)
    // a value with padding is not what would be stored, so it is not "already" clean
    expect(isEmoji(' 🧹 ')).toBe(false)
  })

  it('reaches the four channels that carry it, and a word is refused at the door', () => {
    const chore = choreCreateSchema.parse({ title: 'Dishes', personId: null, starsValue: 2, icon: '🍽️' })
    expect(chore.icon).toBe('🍽️')
    expect(choreUpdateSchema.parse({ id: 'c1', icon: null }).icon).toBeNull()
    expect(rewardCreateSchema.parse({ title: 'Pizza', costStars: 10, icon: '🍕' }).icon).toBe('🍕')
    expect(rewardUpdateSchema.parse({ id: 'r1', icon: '🍦' }).icon).toBe('🍦')

    // the column is a picture, so the channel says so rather than storing a word
    expect(() => rewardCreateSchema.parse({ title: 'Pizza', costStars: 10, icon: 'pizza' })).toThrow()
    expect(() => choreUpdateSchema.parse({ id: 'c1', icon: 'Dishes' })).toThrow()
    // and omitting it is still fine, because most rows will not have one
    expect(rewardCreateSchema.parse({ title: 'Pizza', costStars: 10 }).icon).toBeUndefined()
  })

  it('offers a short picker of things a house actually does, without duplicates', () => {
    for (const list of [CHORE_EMOJI, REWARD_EMOJI]) {
      expect(list.length).toBeGreaterThanOrEqual(16)
      // four rows of eight is as much as a picker on a wall display can offer
      // without becoming a keyboard, so the list stays bounded as it grows
      expect(list.length).toBeLessThanOrEqual(32)
      const emoji = list.map((c) => c.emoji)
      expect(new Set(emoji).size).toBe(emoji.length)
      // every suggestion is one the store would accept, so a pick can never be dropped
      for (const choice of list) {
        expect(sanitizeEmoji(choice.emoji)).toBe(choice.emoji)
        expect(choice.label.trim().length).toBeGreaterThan(0)
      }
    }
  })
})
