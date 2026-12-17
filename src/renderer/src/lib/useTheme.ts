import { useEffect, useRef } from 'react'
import { DateTime } from 'luxon'
import { isNightAt } from '@shared/sun'
import { isInSleepWindow } from '@shared/sleepWindow'
import { paletteCssVars, resolvePalette, type PaletteTheme } from '@shared/themes'
import type { AppSettings } from '@shared/types'
import { useSettings } from '../api/hooks'
import { ZONE } from '../stores/uiStore'

function applyTheme(settings: AppSettings | undefined): void {
  // do nothing until settings load — applying the 'auto' fallback early would
  // flash the wrong theme for users with an explicit light/dark choice
  if (!settings) return
  const now = DateTime.now().setZone(ZONE)
  const weather = settings.weather ? { lat: settings.weather.lat, lon: settings.weather.lon } : null
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && isNightAt(now, weather))
  document.documentElement.classList.toggle('dark', dark)

  // palette: an explicit holiday, or whichever season we are standing in
  const palette = resolvePalette(settings.palette, now.toISODate() ?? '1970-01-01')
  const vars = paletteCssVars(palette, dark)
  const root = document.documentElement
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value)
  root.dataset.palette = palette.id

  // text size: the whole UI is rem-based, so one number scales every view
  const scale = settings.display?.textScale ?? 'medium'
  root.style.fontSize = scale === 'small' ? '15px' : scale === 'large' ? '19px' : ''

  // night dimming: brightness filter during the configured window, independent
  // of theme — a hallway display shouldn't blaze at 3am
  const nd = settings.nightDimming
  const inWindow = nd.enabled && isInSleepWindow(now.hour * 60 + now.minute, nd.start, nd.end)
  document.documentElement.style.filter = inWindow ? `brightness(${nd.level}%)` : ''
}

/**
 * Applies the theme to <html>. 'auto' follows the sun at the configured * weather location (computed locally — no network), and an 'auto' palette
 * follows the season windows in @shared/themes. The minute re-check runs
 * outside React state so the app tree is NOT re-rendered every tick.
 */
export function useTheme(): void {
  const { data: settings } = useSettings()
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => {
    applyTheme(settings)
    // the clock drives both 'auto' theme and 'auto' palette, and night dimming
    const clockDriven =
      settings?.theme === 'auto' || settings?.palette === 'auto' || settings?.nightDimming.enabled
    if (!clockDriven) return
    const timer = setInterval(() => applyTheme(settingsRef.current), 60_000)
    return () => clearInterval(timer)
  }, [settings])
}

/** The palette the kiosk is painting right now — used by the settings preview. */
export function useActivePalette(): PaletteTheme | null {
  const { data: settings } = useSettings()
  if (!settings) return null
  return resolvePalette(settings.palette, DateTime.now().setZone(ZONE).toISODate() ?? '1970-01-01')
}
