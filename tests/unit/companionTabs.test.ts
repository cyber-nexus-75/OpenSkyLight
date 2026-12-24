import { describe, expect, it } from 'vitest'
import { TABS } from '@shared/companionTabs'

describe('the phone tab bar', () => {
  it('draws a glyph, not the text of an escape', () => {
    for (const tab of TABS) {
      // '\U0001F6D2' is not a JavaScript escape: it reaches the bar as the word
      // "U0001F6D2", which is wider than the tab and breaks the row around it.
      expect(tab.icon).not.toMatch(/^U\+?[0-9A-F]{4,}$/i)
      expect(tab.icon).not.toMatch(/\\/)
      // one glyph, optionally with a variation selector or a joiner
      expect([...tab.icon].length).toBeLessThanOrEqual(3)
    }
  })

  it('is one tab per screen, in a fixed order, with a label to truncate', () => {
    expect(TABS.map((t) => t.id)).toEqual([
      'lists',
      'meals',
      'chores',
      'calendar',
      'groceries',
      'recipes',
      'messages',
      'settings'
    ])
    expect(new Set(TABS.map((t) => t.id)).size).toBe(TABS.length)
    for (const tab of TABS) expect(tab.label.trim().length).toBeGreaterThan(0)
  })
})
