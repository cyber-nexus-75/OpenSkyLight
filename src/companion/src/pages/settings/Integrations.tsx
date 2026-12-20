import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc } from '../../api/client'
import { Card, GhostButton, PrimaryButton, SectionLabel, TextInput } from '../../components/ui'

/**
 * The accounts and devices the wall talks to, set up from the phone.
 *
 * Same channels the kiosk's own Settings sheet uses; the reason the phone can
 * reach them is that a CalDAV password or an API key is far easier to type on a
 * keyboard in your hand than on a wall display. Passwords are never read back —
 * a configured account shows as configured, not as its secret.
 */
/** A labelled row of inputs plus its one action, with the result under it. */
function Form({
  fields,
  submit,
  onSubmit,
  note
}: {
  fields: { key: string; placeholder: string; secret?: boolean }[]
  submit: string
  onSubmit: (values: Record<string, string>) => Promise<unknown>
  note?: string | null
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ready = fields.every((f) => (values[f.key] ?? '').trim().length > 0)
  const run = (): void => {
    setBusy(true)
    setError(null)
    onSubmit(values)
      .then(() => setValues({}))
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false))
  }
  return (
    <div className="mt-2 flex flex-col gap-2">
      {fields.map((field) => (
        <TextInput
          key={field.key}
          value={values[field.key] ?? ''}
          onChange={(v) => setValues((prev) => ({ ...prev, [field.key]: v }))}
          placeholder={field.placeholder}
          inputMode={field.secret ? 'text' : 'text'}
        />
      ))}
      <div className="flex items-center gap-2">
        <PrimaryButton onClick={run} disabled={!ready || busy}>
          {busy ? 'Working…' : submit}
        </PrimaryButton>
        {(error ?? note) && (
          <span className="text-sm font-bold text-ember-deep">{error ?? note}</span>
        )}
      </div>
    </div>
  )
}

export function GoogleCard() {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: ['google'], queryFn: () => rpc('google:getStatus', undefined) })
  const [note, setNote] = useState<string | null>(null)
  const connect = useMutation({
    mutationFn: async () => {
      const res = await rpc('google:connect', undefined)
      return res
    },
    onSuccess: (res) => {
      setNote(`Connected as ${res.email}`)
      void queryClient.invalidateQueries({ queryKey: ['google'] })
    },
    onError: (err: Error) => setNote(err.message)
  })
  const disconnect = useMutation({
    mutationFn: (accountId: string) => rpc('google:disconnect', { accountId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['google'] })
  })
  return (
    <Card>
      <SectionLabel>Google Calendar</SectionLabel>
      <p className="text-sm font-semibold text-ink-faint">
        {status.data?.configured
          ? 'Credentials saved. Connecting opens a Google sign-in on the wall.'
          : 'Paste the client ID and secret from your Google Cloud project.'}
      </p>
      {(status.data?.accounts ?? []).map((account) => (
        <div key={account.id} className="mt-2 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-bold">{account.email}</span>
          {account.error && <span className="text-xs font-bold text-ember-deep">{account.error}</span>}
          <GhostButton onClick={() => disconnect.mutate(account.id)}>Remove</GhostButton>
        </div>
      ))}
      <Form
        fields={[
          { key: 'clientId', placeholder: 'Client ID' },
          { key: 'clientSecret', placeholder: 'Client secret', secret: true }
        ]}
        submit="Save credentials"
        note={note}
        onSubmit={async (v) => {
          await rpc('google:setCredentials', { clientId: v.clientId!, clientSecret: v.clientSecret! })
          setNote('Saved — press Connect on the wall to sign in.')
          void queryClient.invalidateQueries({ queryKey: ['google'] })
        }}
      />
      <div className="mt-2">
        <GhostButton onClick={() => connect.mutate()} disabled={!status.data?.configured}>
          Connect a Google account
        </GhostButton>
      </div>
    </Card>
  )
}

export function CaldavCard() {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: ['caldav'], queryFn: () => rpc('caldav:getStatus', undefined) })
  const [note, setNote] = useState<string | null>(null)
  const disconnect = useMutation({
    mutationFn: (accountId: string) => rpc('caldav:disconnect', { accountId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['caldav'] })
  })
  return (
    <Card>
      <SectionLabel>CalDAV (Nextcloud, Fastmail, iCloud)</SectionLabel>
      {(status.data?.accounts ?? []).map((account) => (
        <div key={account.id} className="mt-2 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-bold">
            {account.displayName ?? account.username}
            <span className="ml-1 text-xs font-semibold text-ink-faint">{account.baseUrl}</span>
          </span>
          {account.error && <span className="text-xs font-bold text-ember-deep">{account.error}</span>}
          <GhostButton onClick={() => disconnect.mutate(account.id)}>Remove</GhostButton>
        </div>
      ))}
      <Form
        fields={[
          { key: 'baseUrl', placeholder: 'https://cloud.example.com/remote.php/dav' },
          { key: 'username', placeholder: 'Username' },
          { key: 'password', placeholder: 'Password', secret: true }
        ]}
        submit="Connect"
        note={note}
        onSubmit={async (v) => {
          const res = await rpc('caldav:connect', {
            baseUrl: v.baseUrl!,
            username: v.username!,
            password: v.password!
          })
          setNote(`Connected to ${res.displayName ?? v.username}`)
          void queryClient.invalidateQueries({ queryKey: ['caldav'] })
        }}
      />
    </Card>
  )
}

export function IcsCard() {
  const queryClient = useQueryClient()
  const [note, setNote] = useState<string | null>(null)
  return (
    <Card>
      <SectionLabel>Calendar link (ICS)</SectionLabel>
      <p className="text-sm font-semibold text-ink-faint">
        A school or club publishes a webcal/.ics address — paste it and it appears as a calendar.
      </p>
      <Form
        fields={[
          { key: 'url', placeholder: 'https://example.com/calendar.ics' },
          { key: 'name', placeholder: 'Name it (e.g. School)' }
        ]}
        submit="Add feed"
        note={note}
        onSubmit={async (v) => {
          const cal = await rpc('ics:add', { url: v.url!, name: v.name!, color: '#8E4EC6' })
          setNote(`Added ${cal.name}`)
          void queryClient.invalidateQueries({ queryKey: ['calendars'] })
        }}
      />
    </Card>
  )
}

export function CamerasCard() {
  const queryClient = useQueryClient()
  const cameras = useQuery({ queryKey: ['cameras'], queryFn: () => rpc('camera:list', undefined) })
  const remove = useMutation({
    mutationFn: (cameraId: string) => rpc('camera:remove', { cameraId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['cameras'] })
  })
  return (
    <Card>
      <SectionLabel>Cameras</SectionLabel>
      {(cameras.data ?? []).map((camera: { id: string; name: string }) => (
        <div key={camera.id} className="mt-2 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-bold">{camera.name}</span>
          <GhostButton onClick={() => remove.mutate(camera.id)}>Remove</GhostButton>
        </div>
      ))}
      <Form
        fields={[
          { key: 'name', placeholder: 'Camera name' },
          { key: 'url', placeholder: 'rtsp://user:pass@192.168.1.20/stream' }
        ]}
        submit="Add camera"
        onSubmit={async (v) => {
          await rpc('camera:add', { name: v.name!, url: v.url! })
          void queryClient.invalidateQueries({ queryKey: ['cameras'] })
        }}
      />
    </Card>
  )
}

export function UnifiCard() {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: ['unifi'], queryFn: () => rpc('unifi:getStatus', undefined) })
  const [note, setNote] = useState<string | null>(null)
  const cameras = useQuery({ queryKey: ['unifiCameras'], queryFn: () => rpc('unifi:listCameras', undefined) })
  const importOne = useMutation({
    mutationFn: (unifiCameraId: string) => rpc('unifi:importCamera', { unifiCameraId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cameras'] })
      void queryClient.invalidateQueries({ queryKey: ['unifiCameras'] })
    }
  })
  return (
    <Card>
      <SectionLabel>UniFi Protect</SectionLabel>
      <p className="text-sm font-semibold text-ink-faint">
        {status.data?.configured ? `Connected to ${status.data.host}` : 'Host and an API key from Protect.'}
      </p>
      <Form
        fields={[
          { key: 'host', placeholder: 'https://192.168.1.1' },
          { key: 'apiKey', placeholder: 'Protect API key', secret: true }
        ]}
        submit={status.data?.configured ? 'Reconnect' : 'Connect'}
        note={note}
        onSubmit={async (v) => {
          const res = await rpc('unifi:connect', { host: v.host!, apiKey: v.apiKey! })
          setNote(`Connected to ${res.host}`)
          void queryClient.invalidateQueries({ queryKey: ['unifi'] })
          void queryClient.invalidateQueries({ queryKey: ['unifiCameras'] })
        }}
      />
      {(cameras.data ?? []).map((camera: { id: string; name: string; model: string; imported: boolean }) => (
        <div key={camera.id} className="mt-2 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-bold">
            {camera.name}
            <span className="ml-1 text-xs font-semibold text-ink-faint">{camera.model}</span>
          </span>
          {camera.imported ? (
            <span className="text-xs font-extrabold text-ink-faint">on the wall</span>
          ) : (
            <GhostButton onClick={() => importOne.mutate(camera.id)}>Add</GhostButton>
          )}
        </div>
      ))}
    </Card>
  )
}

export function AiCard() {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: ['ai'], queryFn: () => rpc('ai:getStatus', undefined) })
  const [note, setNote] = useState<string | null>(null)
  const clear = useMutation({
    mutationFn: () => rpc('ai:clearConfig', undefined),
    onSuccess: () => {
      setNote('Cleared')
      void queryClient.invalidateQueries({ queryKey: ['ai'] })
    }
  })
  return (
    <Card>
      <SectionLabel>Assistant</SectionLabel>
      <p className="text-sm font-semibold text-ink-faint">
        {status.data?.configured
          ? `${status.data.model} at ${status.data.endpointUrl}`
          : 'Any OpenAI-compatible endpoint: the assistant and the event importer use it.'}
      </p>
      <Form
        fields={[
          { key: 'endpointUrl', placeholder: 'https://api.openai.com/v1' },
          { key: 'model', placeholder: 'Model (e.g. gpt-4o-mini)' },
          { key: 'apiKey', placeholder: 'API key', secret: true }
        ]}
        submit="Save"
        note={note}
        onSubmit={async (v) => {
          await rpc('ai:setConfig', {
            endpointUrl: v.endpointUrl!,
            model: v.model!,
            apiKey: v.apiKey!
          })
          setNote('Saved')
          void queryClient.invalidateQueries({ queryKey: ['ai'] })
        }}
      />
      {status.data?.configured && (
        <div className="mt-2">
          <GhostButton onClick={() => clear.mutate()}>Forget the assistant</GhostButton>
        </div>
      )}
    </Card>
  )
}

export function WebdavCard() {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: ['webdav'], queryFn: () => rpc('webdav:getStatus', undefined) })
  const [note, setNote] = useState<string | null>(null)
  const refresh = (): void => void queryClient.invalidateQueries({ queryKey: ['webdav'] })
  const sync = useMutation({
    mutationFn: async (): Promise<{ changed: number }> => rpc('webdav:syncNow', undefined),
    onSuccess: (res) => {
      setNote(`${res.changed} new photo${res.changed === 1 ? '' : 's'}`)
      refresh()
    },
    onError: (err: Error) => setNote(err.message)
  })
  const disconnect = useMutation({
    mutationFn: () => rpc('webdav:disconnect', undefined),
    onSuccess: refresh
  })
  return (
    <Card>
      <SectionLabel>Photos (WebDAV)</SectionLabel>
      <p className="text-sm font-semibold text-ink-faint">
        {status.data?.configured
          ? `${status.data.url} · ${status.data.cachedCount} photos`
          : 'A Nextcloud photo folder the screensaver can draw from.'}
      </p>
      <Form
        fields={[
          { key: 'url', placeholder: 'https://cloud.example.com/remote.php/dav/files/me/Photos' },
          { key: 'username', placeholder: 'Username' },
          { key: 'password', placeholder: 'Password', secret: true }
        ]}
        submit="Connect"
        note={note}
        onSubmit={async (v) => {
          await rpc('webdav:connect', { url: v.url!, username: v.username!, password: v.password! })
          setNote('Connected')
          refresh()
        }}
      />
      {status.data?.configured && (
        <div className="mt-2 flex gap-2">
          <PrimaryButton onClick={() => sync.mutate()}>Pull photos now</PrimaryButton>
          <GhostButton onClick={() => disconnect.mutate()}>Disconnect</GhostButton>
        </div>
      )}
    </Card>
  )
}

export function ImmichCard() {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: ['immich'], queryFn: () => rpc('immich:getStatus', undefined) })
  const [note, setNote] = useState<string | null>(null)
  const refresh = (): void => void queryClient.invalidateQueries({ queryKey: ['immich'] })
  const sync = useMutation({
    mutationFn: async (): Promise<{ changed: number }> => rpc('immich:syncNow', undefined),
    onSuccess: (res) => {
      setNote(`${res.changed} new photo${res.changed === 1 ? '' : 's'}`)
      refresh()
    },
    onError: (err: Error) => setNote(err.message)
  })
  const disconnect = useMutation({
    mutationFn: () => rpc('immich:disconnect', undefined),
    onSuccess: refresh
  })
  return (
    <Card>
      <SectionLabel>Photos (Immich)</SectionLabel>
      <p className="text-sm font-semibold text-ink-faint">
        {status.data?.configured
          ? `${status.data.url} · ${status.data.cachedCount} photos`
          : 'An Immich server whose newest photos the screensaver can draw from.'}
      </p>
      <Form
        fields={[
          { key: 'url', placeholder: 'http://immich.example.com:2283' },
          { key: 'apiKey', placeholder: 'API key', secret: true }
        ]}
        submit="Connect"
        note={note}
        onSubmit={async (v) => {
          await rpc('immich:connect', { url: v.url!, apiKey: v.apiKey! })
          setNote('Connected')
          refresh()
        }}
      />
      {status.data?.configured && (
        <div className="mt-2 flex gap-2">
          <PrimaryButton onClick={() => sync.mutate()}>Pull photos now</PrimaryButton>
          <GhostButton onClick={() => disconnect.mutate()}>Disconnect</GhostButton>
        </div>
      )}
    </Card>
  )
}

export function BackupCard() {
  const queryClient = useQueryClient()
  const status = useQuery({ queryKey: ['backupStatus'], queryFn: () => rpc('backup:getStatus', undefined) })
  const remote = useQuery({ queryKey: ['backupRemote'], queryFn: () => rpc('backup:listRemote', undefined) })
  const [note, setNote] = useState<string | null>(null)
  const upload = useMutation({
    mutationFn: async (): Promise<{ fileName: string }> => rpc('backup:uploadNow', undefined),
    onSuccess: (res) => {
      setNote(`Uploaded ${res.fileName}`)
      void queryClient.invalidateQueries({ queryKey: ['backupRemote'] })
    },
    onError: (err: Error) => setNote(err.message)
  })
  const restore = useMutation({
    mutationFn: (name: string) => rpc('backup:restoreFromRemote', { name }),
    onSuccess: () => {
      setNote('Restored')
      void queryClient.invalidateQueries()
    },
    onError: (err: Error) => setNote(err.message)
  })
  return (
    <Card>
      <SectionLabel>Backup</SectionLabel>
      <p className="text-sm font-semibold text-ink-faint">
        {status.data?.lastAutoBackupAt
          ? `Last automatic backup ${new Date(status.data.lastAutoBackupAt).toLocaleString()}`
          : 'No automatic backup yet — connect WebDAV photos first.'}
      </p>
      {note && <p className="mt-1 text-sm font-bold text-ember-deep">{note}</p>}
      <div className="mt-2">
        <PrimaryButton onClick={() => upload.mutate()} disabled={upload.isPending}>
          Back up now
        </PrimaryButton>
      </div>
      {(remote.data ?? []).slice(0, 10).map((backup: { name: string; size: number }) => (
        <div key={backup.name} className="mt-2 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-bold">{backup.name}</span>
          <span className="text-xs font-bold text-ink-faint">{Math.round(backup.size / 1024)} KB</span>
          <GhostButton
            onClick={() => {
              if (confirm(`Restore ${backup.name}? This replaces all current data.`)) {
                restore.mutate(backup.name)
              }
            }}
          >
            Restore
          </GhostButton>
        </div>
      ))}
    </Card>
  )
}
