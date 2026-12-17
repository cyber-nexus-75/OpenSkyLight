import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { settingsPatchSchema } from '../../src/shared/ipc/schemas'
import {
  COLOR_KEYS,
  DEFAULT_PALETTE,
  getPalette,
  isPaletteSetting,
  paletteCssVars,
  PALETTE_IDS,
  PALETTE_SETTINGS,
  resolvePalette,
  THEMES,
  THEME_VARS,
  type ThemeColors
} from '../../src/shared/themes'

describe('palette catalogue', () => {
  it('has a general palette and holiday themes', () => {
    expect(getPalette('classic').season).toBeNull()
    expect(PALETTE_IDS).toContain('spooky')
    expect(THEMES.filter((t) => t.season !== null).length).toBeGreaterThanOrEqual(4)
    expect(DEFAULT_PALETTE).toBe('classic')
    expect(PALETTE_SETTINGS[0]).toBe('auto')
  })

  it('gives every palette every colour in both modes', () => {
    for (const theme of THEMES) {
      for (const mode of ['light', 'dark'] as const) {
        for (const key of COLOR_KEYS) {
          expect(theme[mode][key], `${theme.id}.${mode}.${key}`).toMatch(/^(#[0-9a-f]{6}|rgba?\()/i)
        }
      }
    }
  })

  it('keeps light and dark genuinely different', () => {
    for (const theme of THEMES) {
      expect(theme.light.paper).not.toBe(theme.dark.paper)
      expect(theme.light.ink).not.toBe(theme.dark.ink)
    }
  })

  it('maps every colour to a variable', () => {
    expect(Object.keys(THEME_VARS).sort()).toEqual([...COLOR_KEYS].sort())
  })
})

describe('resolvePalette', () => {
  const seasonal = (date: string) => resolvePalette('auto', date).id

  it('picks the holiday that is in season', () => {
    expect(seasonal('2025-10-01')).toBe('spooky')
    expect(seasonal('2025-10-31')).toBe('spooky')
    expect(seasonal('2025-11-01')).toBe('harvest')
    expect(seasonal('2025-11-27')).toBe('harvest')
    expect(seasonal('2025-12-24')).toBe('festive')
    expect(seasonal('2026-02-14')).toBe('blossom')
    expect(seasonal('2026-07-04')).toBe('fireworks')
  })

  it('wraps the festive window into the new year and stops on 3 January', () => {
    expect(seasonal('2025-12-01')).toBe('festive')
    expect(seasonal('2026-01-01')).toBe('festive')
    expect(seasonal('2026-01-02')).toBe('festive')
    expect(seasonal('2026-01-03')).toBe('classic')
  })

  it('falls back to the general palette between holidays', () => {
    expect(seasonal('2026-04-15')).toBe('classic')
    expect(seasonal('2026-08-20')).toBe('classic')
    expect(seasonal('2026-09-30')).toBe('classic')
  })

  it('a pinned palette ignores the season', () => {
    expect(resolvePalette('spooky', '2026-07-04').id).toBe('spooky')
    expect(resolvePalette('classic', '2025-12-25').id).toBe('classic')
  })

  it('an unknown or missing setting paints something rather than nothing', () => {
    expect(getPalette('rainbow').id).toBe('classic')
    expect(getPalette(null).id).toBe('classic')
    expect(getPalette(undefined).id).toBe('classic')
    expect(resolvePalette('nonsense', '2025-10-31').id).toBe('classic')
    expect(isPaletteSetting('spooky')).toBe(true)
    expect(isPaletteSetting('autumn')).toBe(false)
  })
})

describe('paletteCssVars', () => {
  it('emits one variable per colour, per mode', () => {
    const light = paletteCssVars(getPalette('festive'), false)
    const dark = paletteCssVars(getPalette('festive'), true)
    expect(Object.keys(light).sort()).toEqual(Object.values(THEME_VARS).sort())
    expect(light['--color-ember']).toBe(getPalette('festive').light.ember)
    expect(dark['--color-ember']).toBe(getPalette('festive').dark.ember)
    expect(light['--wash-a']).not.toBe(dark['--wash-a'])
  })
})

/**
 * tokens.css is the paint before React runs and holds the 'classic' palette.
 * If the two drift, a theme pick would visibly repaint the app.
 */
describe('tokens.css matches the classic palette', () => {
  const css = readFileSync(
    fileURLToPath(new URL('../../src/shared/styles/tokens.css', import.meta.url)),
    'utf8'
  )
  const block = (selector: string): string => {
    const start = css.indexOf(selector)
    expect(start, selector).toBeGreaterThanOrEqual(0)
    return css.slice(start, css.indexOf('}', start))
  }
  const varsIn = (source: string): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const [, name, value] of source.matchAll(/(--[a-z-]+):\s*([^;]+);/g)) out[name] = value.trim()
    return out
  }

  it.each([
    ['light', '@theme'],
    ['dark', '.dark']
  ] as const)('%s block', (mode, selector) => {
    const cssVars = varsIn(block(selector))
    const classic = getPalette('classic')[mode]
    for (const key of COLOR_KEYS) {
      expect(cssVars[THEME_VARS[key]], `${mode}.${key}`).toBe(classic[key])
    }
  })
})

/** Legibility guard: a pretty holiday that can't be read is a bug. */
describe('contrast', () => {
  const luminance = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const channel = parseInt(hex.slice(i, i + 2), 16) / 255
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a: string, b: string): number => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }
  const pairs: Array<[keyof ThemeColors, keyof ThemeColors, number]> = [
    ['ink', 'paper', 7],
    ['ink', 'card', 7],
    ['ink', 'paperDeep', 7],
    ['inkSoft', 'card', 4.5],
    ['inkFaint', 'card', 2.5],
    ['ember', 'card', 3.5]
  ]

  it.each(THEMES.flatMap((t) => (['light', 'dark'] as const).map((m) => [t.id, m, t[m]] as const)))(
    '%s (%s) is readable',
    (_id, _mode, colors) => {
      for (const [fg, bg, min] of pairs) {
        expect(ratio(colors[fg], colors[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min)
      }
    }
  )
})

describe('settings schema', () => {
  it('accepts an automatic or named palette', () => {
    expect(settingsPatchSchema.parse({ patch: { palette: 'auto' } }).patch.palette).toBe('auto')
    for (const id of PALETTE_IDS) {
      expect(settingsPatchSchema.parse({ patch: { palette: id } }).patch.palette).toBe(id)
    }
  })

  it('rejects a palette that does not exist', () => {
    expect(() => settingsPatchSchema.parse({ patch: { palette: 'rainbow' } })).toThrow()
  })
})
