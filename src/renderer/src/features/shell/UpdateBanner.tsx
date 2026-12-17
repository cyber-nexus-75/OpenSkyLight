import { useEffect, useState } from 'react'
import { ipcInvoke } from '../../api/client'
import { XIcon } from '../../components/icons'

/** Shown when a new version has been downloaded; it installs itself at 03:30 anyway. */
export function UpdateBanner() {
  const [version, setVersion] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(false)
  /** why the install did not happen; the tap used to fail silently */
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    return window.osl.on('push:updateReady', (data) => {
      setVersion((data as { version?: string })?.version ?? null)
      setDismissed(false)
      setProblem(null)
    })
  }, [])

  if (!version || dismissed) return null
  return (
    <div className="animate-pop fixed top-4 left-1/2 z-[75] flex -translate-x-1/2 items-center gap-3 rounded-full bg-ink py-2 pr-2 pl-5 text-paper shadow-float">
      <span className="min-w-0">
        <span className="block text-base font-bold">Update v{version} is ready</span>
        {problem && <span className="block text-xs font-bold text-paper/80">{problem}</span>}
      </span>
      <button
        type="button"
        onClick={() => {
          setProblem(null)
          void ipcInvoke('app:installUpdate', undefined)
            .then((res) => {
              // the main process says what happened; a kiosk has to be able to
              // report a failed install, since nobody can read a log from there
              if (res.status !== 'restarting') {
                setProblem(res.message ?? 'The update could not be installed')
              }
            })
            .catch((err: Error) => setProblem(err.message))
        }}
        className="pressable shrink-0 rounded-full bg-ember px-4 py-1.5 text-sm font-bold text-white"
      >
        Restart now
      </button>
      <button
        type="button"
        aria-label="Later"
        onClick={() => setDismissed(true)}
        className="pressable flex h-9 w-9 items-center justify-center rounded-full text-paper/60 hover:bg-white/10"
      >
        <XIcon size={16} />
      </button>
    </div>
  )
}
