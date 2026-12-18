import { useState } from 'react'
import { pairWithCode, setToken } from '../api/client'
import { GhostButton, PrimaryButton, TextInput } from '../components/ui'

/**
 * Where a browser that is not yet trusted becomes trusted.
 *
 * Two devices arrive here for different reasons. A phone scans a QR code, which
 * carries the token in its fragment. A computer has no camera and no patience
 * for retyping a 43-character token, so it asks the display for six digits and
 * types them here instead — the same credential, sized for a keyboard.
 */
export function PairScreen({ onRetry }: { onRetry: () => void }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ready = /^\d{6}$/.test(code)

  const submit = (): void => {
    setBusy(true)
    setError(null)
    pairWithCode(code)
      .then((token) => {
        setToken(token)
        onRetry()
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 px-8 text-center">
      <img src="/icon-192.png" alt="" className="h-20 w-20 rounded-3xl shadow-card" />
      <h1 className="font-display text-3xl font-semibold">OpenSkyLight</h1>
      <p className="max-w-xs text-base font-semibold text-ink-soft">
        This device isn't paired with the family display.
      </p>

      <div className="flex w-full max-w-xs flex-col gap-2">
        <span className="text-sm font-extrabold tracking-wide text-ink-faint uppercase">
          Six-digit code from the display
        </span>
        <TextInput
          value={code}
          onChange={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
          placeholder="000000"
          inputMode="numeric"
        />
        <PrimaryButton onClick={submit} disabled={!ready || busy}>
          {busy ? 'Pairing…' : 'Pair this device'}
        </PrimaryButton>
        {error && <p className="text-sm font-bold text-ember-deep">{error}</p>}
      </div>

      <ol className="max-w-xs list-decimal space-y-1.5 pl-5 text-left text-sm font-semibold text-ink-faint">
        <li>On the display, open Settings → General</li>
        <li>
          Under <span className="font-extrabold">Companion app</span>, tap{' '}
          <span className="font-extrabold">Pair a computer</span> and read the digits above.
        </li>
        <li>
          On a phone, tap <span className="font-extrabold">Pair a phone</span> and scan the QR code instead.
        </li>
      </ol>

      <GhostButton onClick={onRetry}>I've scanned the QR — retry</GhostButton>
    </div>
  )
}
