/**
 * Palette themes: the colours underneath the light/dark mode.
 *
 * The app already had one palette (warm paper planner) and a dark variant of
 * it. A palette here is the same idea generalised: a named set of the twelve
 * colours the UI is built from, in both variants, plus an optional season in
 * which it picks itself. 'classic' is the original palette, so an unset
 * setting changes nothing.
 *
 * Colours reach the UI as CSS variables (see `tokens.css`, where Tailwind's
 * `@theme` block declares them), which is why a theme is data and not a
 * component concern: `bg-paper`, `text-ink`, `ring-sun` and friends all follow.
 */

export type PaletteId = 'classic' | 'sage' | 'blossom' | 'spooky' | 'harvest' | 'festive' | 'fireworks' | 'norish'

/** Every palette colour. Keys map to CSS variables through THEME_VARS. */
export interface ThemeColors {
  paper: string
  paperDeep: string
  card: string
  ink: string
  inkSoft: string
  inkFaint: string
  line: string
  ember: string
  emberDeep: string
  emberSoft: string
  sun: string
  sunSoft: string
  /** corner washes painted on `body::before` — the soft glare behind the grid */
  washA: string
  washB: string
}

/** Colour key → CSS custom property. */
export const THEME_VARS: Record<keyof ThemeColors, string> = {
  paper: '--color-paper',
  paperDeep: '--color-paper-deep',
  card: '--color-card',
  ink: '--color-ink',
  inkSoft: '--color-ink-soft',
  inkFaint: '--color-ink-faint',
  line: '--color-line',
  ember: '--color-ember',
  emberDeep: '--color-ember-deep',
  emberSoft: '--color-ember-soft',
  sun: '--color-sun',
  sunSoft: '--color-sun-soft',
  washA: '--wash-a',
  washB: '--wash-b'
}

export const COLOR_KEYS = Object.keys(THEME_VARS) as Array<keyof ThemeColors>

/**
 * An inclusive `MM-DD` window. `from > to` wraps the new year, which is how
 * December's theme survives into January 2nd.
 */
export interface Season {
  from: string
  to: string
}

export interface PaletteTheme {
  id: PaletteId
  name: string
  /** one line under the name in the picker */
  hint: string
  light: ThemeColors
  dark: ThemeColors
  /** null = never picked automatically */
  season: Season | null
}

export const THEMES: readonly PaletteTheme[] = [
  {
    id: 'classic',
    name: 'Paper planner',
    hint: 'The warm paper and ember the app shipped with',
    season: null,
    light: {
      paper: '#f5efe3',
      paperDeep: '#ece4d2',
      card: '#fffdf8',
      ink: '#34302a',
      inkSoft: '#756d5f',
      inkFaint: '#a89f8d',
      line: '#e3dac6',
      ember: '#d95b3a',
      emberDeep: '#bf4526',
      emberSoft: '#f8ddd2',
      sun: '#ffd9a0',
      sunSoft: '#fdf0da',
      washA: 'rgba(255, 217, 160, 0.35)',
      washB: 'rgba(217, 91, 58, 0.08)'
    },
    dark: {
      paper: '#17130e',
      paperDeep: '#241e16',
      card: '#262019',
      ink: '#ece4d4',
      inkSoft: '#b5a892',
      inkFaint: '#7e7260',
      line: '#3b332a',
      ember: '#d95b3a',
      emberDeep: '#f08a68',
      emberSoft: '#4a2c20',
      sun: '#6b5326',
      sunSoft: '#332a1a',
      washA: 'rgba(107, 83, 38, 0.18)',
      washB: 'rgba(217, 91, 58, 0.06)'
    }
  },
  {
    id: 'sage',
    name: 'Quiet sage',
    hint: 'Cool green-grey, for when paper feels too warm',
    season: null,
    light: {
      paper: '#eef1ea',
      paperDeep: '#e2e8dc',
      card: '#fbfdf9',
      ink: '#2b322c',
      inkSoft: '#5f6b61',
      inkFaint: '#93a094',
      line: '#d6ded2',
      ember: '#3d7a5c',
      emberDeep: '#2f6349',
      emberSoft: '#dcebe1',
      sun: '#cfe6c8',
      sunSoft: '#eff6ea',
      washA: 'rgba(190, 214, 180, 0.35)',
      washB: 'rgba(61, 122, 92, 0.08)'
    },
    dark: {
      paper: '#131711',
      paperDeep: '#1d231a',
      card: '#1f261b',
      ink: '#e6ece1',
      inkSoft: '#b0bcaa',
      inkFaint: '#7b8776',
      line: '#333d31',
      ember: '#4e9c76',
      emberDeep: '#79c39b',
      emberSoft: '#23392c',
      sun: '#35492c',
      sunSoft: '#232c1d',
      washA: 'rgba(78, 120, 80, 0.18)',
      washB: 'rgba(78, 156, 118, 0.06)'
    }
  },
  {
    id: 'blossom',
    name: 'Blossom',
    hint: 'Rose and cream — Valentine’s and early spring',
    season: { from: '02-01', to: '03-15' },
    light: {
      paper: '#fbf0f1',
      paperDeep: '#f6e3e6',
      card: '#fffafb',
      ink: '#3b2b31',
      inkSoft: '#7d6570',
      inkFaint: '#a8929e',
      line: '#f0d9de',
      ember: '#c2416b',
      emberDeep: '#9c2c52',
      emberSoft: '#f9dde6',
      sun: '#ffd6e2',
      sunSoft: '#fdeef3',
      washA: 'rgba(255, 205, 220, 0.4)',
      washB: 'rgba(194, 65, 107, 0.08)'
    },
    dark: {
      paper: '#191013',
      paperDeep: '#241a1e',
      card: '#261a20',
      ink: '#f1e3e8',
      inkSoft: '#bda6ae',
      inkFaint: '#87727b',
      line: '#3d2b32',
      ember: '#d9638a',
      emberDeep: '#f092b0',
      emberSoft: '#45232f',
      sun: '#5c2b3f',
      sunSoft: '#2f1a22',
      washA: 'rgba(120, 60, 80, 0.2)',
      washB: 'rgba(217, 99, 138, 0.06)'
    }
  },
  {
    id: 'fireworks',
    name: 'Fireworks',
    hint: 'Navy, white and red for the long July weekend',
    season: { from: '06-28', to: '07-06' },
    light: {
      paper: '#f0f2f7',
      paperDeep: '#e3e7f0',
      card: '#fdfdff',
      ink: '#232a3a',
      inkSoft: '#5e6880',
      inkFaint: '#929cad',
      line: '#d5dae5',
      ember: '#c03a3f',
      emberDeep: '#9c2a2f',
      emberSoft: '#f4dcdd',
      sun: '#a9c2ea',
      sunSoft: '#e7eefb',
      washA: 'rgba(169, 194, 234, 0.4)',
      washB: 'rgba(192, 58, 63, 0.07)'
    },
    dark: {
      paper: '#0e1220',
      paperDeep: '#151b2c',
      card: '#182032',
      ink: '#e5eaf5',
      inkSoft: '#a8b3c8',
      inkFaint: '#75809a',
      line: '#26304a',
      ember: '#d9525a',
      emberDeep: '#f0858b',
      emberSoft: '#3b1c1f',
      sun: '#25365c',
      sunSoft: '#1a2340',
      washA: 'rgba(60, 90, 160, 0.2)',
      washB: 'rgba(217, 82, 90, 0.07)'
    }
  },
  {
    id: 'spooky',
    name: 'Spooky',
    hint: 'Pumpkin and violet for October',
    season: { from: '10-01', to: '10-31' },
    light: {
      paper: '#f4efe6',
      paperDeep: '#ebe2d3',
      card: '#fffaf0',
      ink: '#2f2b2a',
      inkSoft: '#6d6258',
      inkFaint: '#a1958a',
      line: '#ded1bb',
      ember: '#c2541c',
      emberDeep: '#9c3d0c',
      emberSoft: '#f6dcc6',
      sun: '#e2d4f2',
      sunSoft: '#f1e9fb',
      washA: 'rgba(226, 212, 242, 0.45)',
      washB: 'rgba(194, 84, 28, 0.09)'
    },
    dark: {
      paper: '#131013',
      paperDeep: '#1c171c',
      card: '#221b22',
      ink: '#ece4ea',
      inkSoft: '#b0a3ad',
      inkFaint: '#7d7078',
      line: '#372c37',
      ember: '#e8763a',
      emberDeep: '#f79a5f',
      emberSoft: '#3f2013',
      sun: '#3b2a4d',
      sunSoft: '#241a2c',
      washA: 'rgba(90, 55, 120, 0.22)',
      washB: 'rgba(232, 118, 58, 0.07)'
    }
  },
  {
    id: 'harvest',
    name: 'Harvest',
    hint: 'Amber and rust for Thanksgiving',
    season: { from: '11-01', to: '11-30' },
    light: {
      paper: '#f6ebdc',
      paperDeep: '#efdfc9',
      card: '#fffcf4',
      ink: '#3a2f24',
      inkSoft: '#7a6650',
      inkFaint: '#ab9880',
      line: '#e6d3b8',
      ember: '#b4552a',
      emberDeep: '#8f3f18',
      emberSoft: '#f7e0cd',
      sun: '#f6ce8e',
      sunSoft: '#fbf0d9',
      washA: 'rgba(246, 206, 142, 0.45)',
      washB: 'rgba(180, 85, 42, 0.08)'
    },
    dark: {
      paper: '#16110a',
      paperDeep: '#201810',
      card: '#251c12',
      ink: '#efe3d2',
      inkSoft: '#bfae95',
      inkFaint: '#8b7c68',
      line: '#3a2e21',
      ember: '#cf6a3a',
      emberDeep: '#e8885a',
      emberSoft: '#40260f',
      sun: '#5c431d',
      sunSoft: '#2e2313',
      washA: 'rgba(140, 95, 35, 0.2)',
      washB: 'rgba(207, 106, 58, 0.07)'
    }
  },
  {
    id: 'festive',
    name: 'Festive',
    hint: 'Evergreen, berry and gold from December into the new year',
    season: { from: '12-01', to: '01-02' },
    light: {
      paper: '#eef2ee',
      paperDeep: '#e2e9e2',
      card: '#fafdfa',
      ink: '#26302a',
      inkSoft: '#5c6b60',
      inkFaint: '#93a196',
      line: '#d3ded5',
      ember: '#a8322f',
      emberDeep: '#87211f',
      emberSoft: '#f2dad9',
      sun: '#ffe0a3',
      sunSoft: '#fdf2dc',
      washA: 'rgba(200, 225, 205, 0.42)',
      washB: 'rgba(168, 50, 47, 0.07)'
    },
    dark: {
      paper: '#0f1613',
      paperDeep: '#16201a',
      card: '#1a241e',
      ink: '#e4ece5',
      inkSoft: '#adb9b0',
      inkFaint: '#78857c',
      line: '#2c3831',
      ember: '#d1544e',
      emberDeep: '#e87a72',
      emberSoft: '#3a1d1c',
      sun: '#4b3d1c',
      sunSoft: '#252e1f',
      washA: 'rgba(60, 100, 75, 0.2)',
      washB: 'rgba(209, 84, 78, 0.07)'
    }
  },
  {
    id: 'norish',
    name: 'Norish cream',
    hint: 'Cream paper and forest green, after the Norish recipe app',
    season: null,
    light: {
      paper: '#f8f3e7',
      paperDeep: '#ece7de',
      card: '#fffdf8',
      ink: '#1c1917',
      inkSoft: '#6e6a63',
      inkFaint: '#9e978f',
      line: '#e0dcd4',
      ember: '#336640',
      emberDeep: '#2a5233',
      emberSoft: '#dce8dc',
      sun: '#f3d2a4',
      sunSoft: '#f8ecd9',
      washA: 'rgba(51, 102, 64, 0.08)',
      washB: 'rgba(236, 231, 222, 0.5)'
    },
    dark: {
      paper: '#14110d',
      paperDeep: '#1d1a15',
      card: '#221e18',
      ink: '#f5f1e8',
      inkSoft: '#a7a29c',
      inkFaint: '#6e6a63',
      line: '#32302c',
      ember: '#76be86',
      emberDeep: '#8fd39c',
      emberSoft: '#24402c',
      sun: '#6b4f2f',
      sunSoft: '#332a1a',
      washA: 'rgba(118, 190, 134, 0.07)',
      washB: 'rgba(0, 0, 0, 0.2)'
    }
  }
]

export const PALETTE_IDS = THEMES.map((t) => t.id)

export const DEFAULT_PALETTE: PaletteSetting = 'classic'

/** 'auto' follows the season windows above; anything else pins a palette. */
export type PaletteSetting = PaletteId | 'auto'

export const PALETTE_SETTINGS: readonly PaletteSetting[] = ['auto', ...PALETTE_IDS]

export function isPaletteId(value: unknown): value is PaletteId {
  return typeof value === 'string' && (PALETTE_IDS as string[]).includes(value)
}

export function isPaletteSetting(value: unknown): value is PaletteSetting {
  return value === 'auto' || isPaletteId(value)
}

/** Never throws: an unknown or missing id falls back to the original palette. */
export function getPalette(id: string | null | undefined): PaletteTheme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]
}

function inSeason(season: Season, monthDay: string): boolean {
  // `from > to` is the December window that runs into January
  return season.from <= season.to
    ? monthDay >= season.from && monthDay <= season.to
    : monthDay >= season.from || monthDay <= season.to
}

/**
 * The palette to paint with. `isoDate` is a local `YYYY-MM-DD` — the caller
 * owns the timezone, because "is it still Christmas" is a wall-clock question.
 */
export function resolvePalette(
  setting: PaletteSetting | string | null | undefined,
  isoDate: string
): PaletteTheme {
  if (setting !== 'auto') return getPalette(setting)
  const monthDay = isoDate.slice(5, 10)
  const seasonal = THEMES.find((t) => t.season !== null && inSeason(t.season, monthDay))
  return seasonal ?? getPalette('classic')
}

/** The CSS variables for one palette in one mode, ready to set on `:root`. */
export function paletteCssVars(theme: PaletteTheme, dark: boolean): Record<string, string> {
  const colors = dark ? theme.dark : theme.light
  const vars: Record<string, string> = {}
  for (const key of COLOR_KEYS) vars[THEME_VARS[key]] = colors[key]
  return vars
}
