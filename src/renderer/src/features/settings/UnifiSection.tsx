import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ipcInvoke } from '../../api/client'
import { useToasts } from '../../stores/toastStore'
import { BigButton, FieldLabel } from '../../components/ui'
import { OskInput } from '../../components/Osk'

/**
 * The UniFi Protect console: connect it once, then import any of its cameras as
 * an encrypted local camera. Lives in Settings, and again inside the Add-Tile
 * sheet — the same block, so the two places can never drift.
 */
export function UnifiSection({ onImported }: { onImported?: (cameraId: string) => void } = {}) {
  const queryClient = useQueryClient()
  const pushToast = useToasts((s) => s.push)
  const [host, setHost] = useState('')
  const [apiKey, setApiKey] = useState('')

  const status = useQuery({ queryKey: ['unifiStatus'], queryFn: () => ipcInvoke('unifi:getStatus', undefined) })
  const cameras = useQuery({
    queryKey: ['unifiCameras'],
    queryFn: () => ipcInvoke('unifi:listCameras', undefined),
    enabled: status.data?.configured === true,
    retry: false
  })

  const connect = useMutation({
    mutationFn: (input: { host: string; apiKey: string }) => ipcInvoke('unifi:connect', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['unifiStatus'] })
      void queryClient.invalidateQueries({ queryKey: ['unifiCameras'] })
      setHost('')
      setApiKey('')
    },
    onError: (err: Error) => pushToast(err.message)
  })

  const disconnect = useMutation({
    mutationFn: () => ipcInvoke('unifi:disconnect', undefined),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['unifiStatus'] })
      void queryClient.invalidateQueries({ queryKey: ['unifiCameras'] })
      // forgetting the console must not leave its cameras looking addable
      void queryClient.invalidateQueries({ queryKey: ['cameras'] })
    },
    onError: (err: Error) => pushToast(err.message)
  })

  const importCamera = useMutation({
    mutationFn: (input: { unifiCameraId: string; name: string }) =>
      ipcInvoke('unifi:importCamera', { unifiCameraId: input.unifiCameraId }),
    onSuccess: (res, input) => {
      void queryClient.invalidateQueries({ queryKey: ['unifiCameras'] })
      void queryClient.invalidateQueries({ queryKey: ['cameras'] })
      if (onImported) onImported(res.cameraId)
      else pushToast(`${input.name} is now available as a camera tile`)
    },
    onError: (err: Error) => pushToast(err.message)
  })

  if (status.data?.configured) {
    return (
      <div className="flex flex-col gap-2 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-lg font-bold">UniFi Protect · {status.data.host}</span>
          <button
            type="button"
            onClick={() => disconnect.mutate(undefined)}
            className="pressable rounded-full border-2 border-ember-soft px-4 py-1.5 text-sm font-bold text-ember-deep"
          >
            Forget
          </button>
        </div>
        {cameras.isPending && <p className="text-sm font-bold text-ink-faint">Loading cameras…</p>}
        {cameras.isError && (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold text-ember-deep">{cameras.error.message}</p>
            <BigButton variant="ghost" onClick={() => void cameras.refetch()}>
              Try again
            </BigButton>
          </div>
        )}
        {cameras.data?.length === 0 && (
          <p className="text-sm font-semibold text-ink-faint">
            The console answered but lists no cameras. Check that the API key was created under Settings → Control
            Plane → Integrations on the console.
          </p>
        )}
        {(cameras.data ?? []).map((cam) => (
          <div key={cam.id} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => importCamera.mutate({ unifiCameraId: cam.id, name: cam.name })}
              disabled={importCamera.isPending}
              className="pressable min-w-0 flex-1 rounded-2xl bg-card p-3 text-left disabled:opacity-60"
            >
              <span className="block truncate text-base font-bold">{cam.name}</span>
              <span className="block text-sm font-bold text-ink-faint">
                {cam.model}
                {cam.imported ? ' · added' : ''}
                {cam.online ? '' : ' · offline'}
              </span>
            </button>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-paper-deep/50 p-4">
      <FieldLabel>UniFi Protect</FieldLabel>
      <p className="text-sm font-semibold text-ink-faint">
        Connect your UniFi OS console to list its cameras automatically. Create an API key on the console under
        Settings → Control Plane → Integrations. RTSP must be on for a camera before the kiosk can stream it.
      </p>
      <OskInput value={host} onChange={setHost} placeholder="Console host (e.g. 192.168.1.1)" />
      <OskInput value={apiKey} onChange={setApiKey} placeholder="API key" />
      <BigButton
        onClick={() => connect.mutate({ host: host.trim(), apiKey: apiKey.trim() })}
        disabled={!host.trim() || apiKey.trim().length < 10 || connect.isPending}
      >
        {connect.isPending ? 'Connecting…' : 'Connect UniFi Protect'}
      </BigButton>
    </div>
  )
}
