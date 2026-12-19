import { useEffect, useState } from 'react'
import { useSettings, useSettingsPatch } from '../../api/hooks'
import { rpc } from '../../api/client'
import { Card, GhostButton, PrimaryButton, SectionLabel, TextInput } from '../../components/ui'

/**
 * Where the wall gets its weather — and therefore its sunset, because the
 * 'auto' theme is sunrise-to-sunset at that location. The kiosk's own sheet has
 * had a city search since it had weather; the phone had the °F/°C chips and no
 * way to say *where*.
 */
export function WeatherCard() {
  const { data: settings } = useSettings()
  const patch = useSettingsPatch()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<{ label: string; lat: number; lon: number }[]>([])
  const [searching, setSearching] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const search = (): void => {
    const q = query.trim()
    if (q.length < 2) return setNote('Type at least two letters')
    setSearching(true)
    setNote(null)
    rpc('weather:searchCity', { query: q })
      .then((found) => {
        setResults(found)
        if (found.length === 0) setNote('No place by that name')
      })
      .catch((err: Error) => setNote(err.message))
      .finally(() => setSearching(false))
  }

  return (
    <Card>
      <SectionLabel>Weather and the sunset</SectionLabel>
      <p className="mb-3 text-sm font-semibold text-ink-faint">
        {settings?.weather ? settings.weather.label : 'No place set — the wall shows no weather.'}
      </p>
      <div className="flex items-center gap-2">
        <TextInput value={query} onChange={setQuery} placeholder="Town or city" />
        <PrimaryButton onClick={search} disabled={searching}>
          {searching ? '…' : 'Find'}
        </PrimaryButton>
      </div>
      {note && <p className="mt-2 text-sm font-bold text-ember-deep">{note}</p>}
      {results.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {results.map((place) => (
            <button
              key={`${place.label}-${place.lat}-${place.lon}`}
              type="button"
              onClick={() =>
                patch.mutate(
                  { weather: { lat: place.lat, lon: place.lon, label: place.label } },
                  {
                    onSuccess: () => {
                      setResults([])
                      setQuery('')
                      setNote('Saved.')
                    }
                  }
                )
              }
              className="pressable rounded-xl bg-paper-deep/50 px-3 py-2 text-left text-base font-bold"
            >
              {place.label}
            </button>
          ))}
        </div>
      )}
      {settings?.weather && (
        <div className="mt-3">
          <GhostButton onClick={() => patch.mutate({ weather: null })}>Forget this place</GhostButton>
        </div>
      )}
    </Card>
  )
}

/**
 * Which build the wall is running, and whether there is a newer one.
 *
 * The install itself cannot happen from a phone — it replaces the file the wall
 * is running from — but *knowing* can, and until now only the display could tell
 * you.
 */
export function UpdatesCard() {
  const [info, setInfo] = useState<{ version: string; platform: string; zone: string } | null>(null)
  const [check, setCheck] = useState<{ status: string; version: string | null; message?: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = (): void => {
    if (info) return
    rpc('app:getInfo', undefined)
      .then(setInfo)
      .catch(() => setInfo(null))
  }
  load()

  const run = (): void => {
    setBusy(true)
    rpc('app:checkForUpdates', undefined)
      .then(setCheck)
      .catch((err: Error) => setCheck({ status: 'error', version: null, message: err.message }))
      .finally(() => setBusy(false))
  }

  const wording = (): string => {
    if (!check) return 'Not checked yet.'
    switch (check.status) {
      case 'current':
        return `Up to date${check.version ? ` (v${check.version})` : ''}.`
      case 'available':
        return `v${check.version} is out — tap Restart now on the wall, or it installs overnight.`
      case 'downloading':
        return `Downloading v${check.version}…`
      case 'unsupported':
        return 'This build cannot update itself.'
      default:
        return check.message ?? 'Could not reach GitHub.'
    }
  }

  return (
    <Card>
      <SectionLabel>Updates</SectionLabel>
      <p className="text-sm font-semibold text-ink-faint">
        {info ? `Running v${info.version} · ${info.zone}` : 'Reading the wall’s version…'}
      </p>
      <p className="mt-2 text-sm font-bold text-ink-soft">{wording()}</p>
      <div className="mt-3">
        <GhostButton onClick={run} disabled={busy}>
          {busy ? 'Checking…' : 'Check for updates'}
        </GhostButton>
      </div>
    </Card>
  )
}

/**
 * The companion server itself: which addresses it answers on, how many devices
 * are paired, and the one destructive control — unpair everything.
 */
export function CompanionCard() {
  const [status, setStatus] = useState<{
    running: boolean
    port: number
    urls: string[]
    pairedCount: number
    lastError: string | null
  } | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const load = (): void => {
    rpc('companion:getStatus', undefined)
      .then(setStatus)
      .catch((err: Error) => setNote(err.message))
  }
  useEffect(() => {
    load()
    // once: the wall's own state is the answer, and Refresh is the way to re-ask
  }, [])

  return (
    <Card>
      <SectionLabel>Phones and computers</SectionLabel>
      <p className="text-sm font-semibold text-ink-faint">
        {status
          ? `${status.running ? 'Serving' : 'Not serving'} on port ${status.port} · ${status.pairedCount} paired`
          : 'Asking the wall…'}
      </p>
      {status && status.urls.length > 0 && (
        <p className="mt-1 text-sm font-bold text-ink-soft">{status.urls.join(' · ')}</p>
      )}
      {status?.lastError && <p className="mt-2 text-sm font-bold text-ember-deep">{status.lastError}</p>}
      {note && <p className="mt-2 text-sm font-bold text-ember-deep">{note}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <GhostButton
          onClick={() => {
            setStatus(null)
            setNote(null)
            load()
          }}
        >
          Refresh
        </GhostButton>
        <GhostButton
          onClick={() => {
            if (!window.confirm('Unpair every phone and computer? Each one has to scan the wall’s code again.'))
              return
            rpc('companion:unpairAll', undefined)
              .then(() => {
                setNote('Every device is unpaired.')
                setStatus(null)
                load()
              })
              .catch((err: Error) => setNote(err.message))
          }}
        >
          Unpair everything
        </GhostButton>
      </div>
    </Card>
  )
}
