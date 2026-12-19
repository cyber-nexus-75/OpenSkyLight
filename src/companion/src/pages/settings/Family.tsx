import { useRef, useState } from 'react'
import type { PersonDto, PersonRole } from '@shared/types'
import { PERSON_COLORS } from '@shared/types'
import { usePeople, usePeopleMutations } from '../../api/hooks'
import { Card, ChipRow, GhostButton, PersonAvatar, PrimaryButton, SectionLabel, TextInput } from '../../components/ui'

/**
 * A phone photo is megabytes and the display wants 256 px, so the crop and the
 * scale happen here rather than on the kiosk's CPU. Main crops again as a
 * backstop (it is the boundary), which also covers a client that sends anything.
 */
async function squareAvatar(file: File): Promise<ArrayBuffer> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot resize the photo')
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    256,
    256
  )
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not read that photo')
  return blob.arrayBuffer()
}

function ColorRow({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      {PERSON_COLORS.map((hex) => (
        <button
          key={hex}
          type="button"
          aria-label={`Colour ${hex}`}
          aria-pressed={hex === value}
          onClick={() => onChange(hex)}
          className={`h-10 w-10 rounded-full ${hex === value ? 'ring-4 ring-ink-faint' : ''}`}
          style={{ backgroundColor: hex }}
        />
      ))}
    </div>
  )
}

function PersonEditor({ person, onClose }: { person: PersonDto; onClose: () => void }) {
  const people = usePeopleMutations()
  const [name, setName] = useState(person.name)
  const [color, setColor] = useState(person.color)
  const [role, setRole] = useState<PersonRole>(person.role)
  const [birthday, setBirthday] = useState(person.birthday ?? '')
  const [birthYear, setBirthYear] = useState(person.birthYear ? String(person.birthYear) : '')
  const [note, setNote] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const save = (): void => {
    if (!name.trim()) return setNote('A name is needed')
    if (birthday && !/^\d{2}-\d{2}$/.test(birthday)) return setNote('Birthday is month-day, like 03-14')
    setNote(null)
    people.update.mutate(
      {
        id: person.id,
        name: name.trim(),
        color,
        role,
        // '' means "clear it", which the contract spells null
        birthday: birthday ? birthday : null,
        birthYear: birthYear ? Number(birthYear) : null
      },
      { onSuccess: onClose, onError: (err: Error) => setNote(err.message) }
    )
  }

  const upload = async (file: File | undefined): Promise<void> => {
    if (!file) return
    try {
      setNote('Uploading…')
      const bytes = await squareAvatar(file)
      people.setAvatar.mutate({ personId: person.id, bytes }, { onSuccess: () => setNote('Photo saved.') })
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'That photo did not work')
    }
  }

  return (
    <div className="rounded-2xl bg-paper-deep/60 p-3">
      <div className="mb-3 flex items-center gap-3">
        <PersonAvatar name={name || person.name} color={color} avatarUrl={person.avatarUrl} />
        <div className="min-w-0 flex-1">
          <SectionLabel>Photo</SectionLabel>
          <div className="flex gap-2">
            <GhostButton onClick={() => fileRef.current?.click()}>Upload</GhostButton>
            {person.avatarUrl && (
              <GhostButton onClick={() => people.removeAvatar.mutate({ id: person.id })}>Remove</GhostButton>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void upload(e.target.files?.[0])}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div>
          <SectionLabel>Name</SectionLabel>
          <TextInput value={name} onChange={setName} placeholder="Name" />
        </div>
        <div>
          <SectionLabel>Colour</SectionLabel>
          <ColorRow value={color} onChange={setColor} />
        </div>
        <div>
          <SectionLabel>Who they are</SectionLabel>
          <ChipRow
            value={role}
            onChange={setRole}
            options={[
              { value: 'parent' as PersonRole, label: 'Grown-up' },
              { value: 'child' as PersonRole, label: 'Child' }
            ]}
          />
        </div>
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <SectionLabel>Birthday</SectionLabel>
            <TextInput value={birthday} onChange={setBirthday} placeholder="MM-DD" inputMode="numeric" />
          </div>
          <div className="w-24 shrink-0">
            <SectionLabel>Year</SectionLabel>
            <TextInput value={birthYear} onChange={setBirthYear} placeholder="2015" inputMode="numeric" />
          </div>
        </div>
      </div>

      {note && <p className="mt-2 text-sm font-bold text-ember-deep">{note}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <PrimaryButton onClick={save} disabled={people.update.isPending}>
          Save
        </PrimaryButton>
        <GhostButton onClick={onClose}>Done</GhostButton>
        <GhostButton
          onClick={() => {
            if (window.confirm(`Remove ${person.name}? Their chores stay, but nobody is assigned to them.`))
              people.remove.mutate({ id: person.id }, { onSuccess: onClose })
          }}
        >
          Remove
        </GhostButton>
      </div>
    </div>
  )
}

function NewPerson({ onDone }: { onDone: () => void }) {
  const people = usePeopleMutations()
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PERSON_COLORS[5])
  const [role, setRole] = useState<PersonRole>('child')
  const [note, setNote] = useState<string | null>(null)

  return (
    <div className="rounded-2xl bg-paper-deep/60 p-3">
      <div className="flex flex-col gap-3">
        <div>
          <SectionLabel>Name</SectionLabel>
          <TextInput value={name} onChange={setName} placeholder="Name" autoFocus />
        </div>
        <div>
          <SectionLabel>Colour</SectionLabel>
          <ColorRow value={color} onChange={setColor} />
        </div>
        <div>
          <SectionLabel>Who they are</SectionLabel>
          <ChipRow
            value={role}
            onChange={setRole}
            options={[
              { value: 'parent' as PersonRole, label: 'Grown-up' },
              { value: 'child' as PersonRole, label: 'Child' }
            ]}
          />
        </div>
      </div>
      {note && <p className="mt-2 text-sm font-bold text-ember-deep">{note}</p>}
      <div className="mt-3 flex gap-2">
        <PrimaryButton
          disabled={people.create.isPending}
          onClick={() => {
            if (!name.trim()) return setNote('A name is needed')
            people.create.mutate(
              { name: name.trim(), color, role },
              { onSuccess: onDone, onError: (err: Error) => setNote(err.message) }
            )
          }}
        >
          Add
        </PrimaryButton>
        <GhostButton onClick={onDone}>Cancel</GhostButton>
      </div>
    </div>
  )
}

/**
 * The family, from the phone.
 *
 * This is the one card that has to come first: every chore, star balance and
 * calendar assignment names a person, so a household where the phone could only
 * *read* people could not be set up from the phone at all.
 */
export function FamilyCard() {
  const { data: people } = usePeople()
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  return (
    <Card>
      <SectionLabel>Family</SectionLabel>
      {adding ? (
        <NewPerson onDone={() => setAdding(false)} />
      ) : (
        <div className="flex flex-col gap-2">
          {(people ?? []).map((person) =>
            editing === person.id ? (
              <PersonEditor key={person.id} person={person} onClose={() => setEditing(null)} />
            ) : (
              <button
                key={person.id}
                type="button"
                onClick={() => setEditing(person.id)}
                className="pressable flex items-center gap-3 rounded-2xl bg-paper-deep/40 px-3 py-2 text-left"
              >
                <PersonAvatar name={person.name} color={person.color} avatarUrl={person.avatarUrl} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-extrabold">{person.name}</span>
                  <span className="block text-xs font-semibold text-ink-faint">
                    {person.role === 'parent' ? 'Grown-up' : 'Child'}
                    {person.birthday ? ` · ${person.birthday}` : ''}
                  </span>
                </span>
                <span className="text-sm font-extrabold text-ink-faint">Edit</span>
              </button>
            )
          )}
          {!adding && (
            <GhostButton onClick={() => setAdding(true)}>Add someone</GhostButton>
          )}
        </div>
      )}
    </Card>
  )
}
