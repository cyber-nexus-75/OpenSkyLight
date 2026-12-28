import { useEffect, useMemo, useRef, useState } from 'react'
import type { RecipeDto, RecipeIngredientDto } from '@shared/types'
import { useRecipeMutations, useRecipes, useGroceriesMutations } from '../../api/hooks'
import { ipcInvoke } from '../../api/client'
import { BigButton, Dialog, FieldLabel } from '../../components/ui'
import { OskInput } from '../../components/Osk'
import {
  ArrowLeftIcon,
  BookOpenIcon,
  CameraIcon,
  ChefHatIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  FlameIcon,
  MinusIcon,
  PlayIcon,
  PlusIcon,
  StarIcon,
  TimerIcon,
  TrashIcon,
  UsersIcon,
  XIcon
} from '../../components/icons'
import { useToasts } from '../../stores/toastStore'
import { useUi } from '../../stores/uiStore'
import { convertQuantity, convertTemperatures, type UnitSystem } from '@shared/recipes/units'
import { formatIngredient, scaleParsed } from '@shared/recipes/scale'

// ── Shared helpers ───────────────────────────────────────────────────────

type MeasurementSystem = 'original' | UnitSystem

/** Warm paper tints, picked per recipe so every page has its own colour. */
const TINTS = ['#f6e7d3', '#f3e2c7', '#efe6d0', '#f7e8dc', '#ece3d0', '#f5e3d0']

function recipeTint(id: string): string {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return TINTS[h % TINTS.length]
}

function totalMinutes(r: RecipeDto): number | null {
  const parts = [r.prepMinutes, r.cookMinutes, r.otherMinutes].filter((n): n is number => typeof n === 'number')
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null
}

/** 45 → "45m", 95 → "1:35h", 120 → "2h" — the way recipe sites write times. */
function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h}:${String(m).padStart(2, '0')}h` : `${h}h`
}

function stepsOf(recipe: RecipeDto): string[] {
  return (recipe.instructions ?? '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
}

/** One ingredient row as it should read under the current servings + units. */
function displayRow(row: RecipeIngredientDto, factor: number, system: MeasurementSystem): string {
  let p = scaleParsed(row, factor)
  if (system !== 'original' && p.quantity !== null && p.unit) {
    const conv = convertQuantity(p.quantity, p.unit, system, p.name)
    if (conv) {
      const maxConv = p.quantityMax !== null ? convertQuantity(p.quantityMax, p.unit, system, p.name) : null
      p = { ...p, quantity: conv.quantity, quantityMax: maxConv ? maxConv.quantity : null, unit: conv.unit }
    }
  }
  return formatIngredient(p)
}

function displayStep(step: string, system: MeasurementSystem): string {
  return system === 'original' ? step : convertTemperatures(step, system)
}

// ── Glance bar: total time · servings · calories in one pill ──────────────

function GlanceBar({ recipe }: { recipe: RecipeDto }) {
  const total = totalMinutes(recipe)
  const calories = recipe.nutrition?.calories
  if (total === null && !recipe.servings && calories == null) return null
  return (
    <div className="mx-auto flex w-full max-w-3xl items-center justify-center gap-8 rounded-full bg-card px-6 py-3 shadow-card">
      {total !== null && (
        <span className="flex items-center gap-2 text-lg font-bold">
          <ClockIcon size={22} /> {formatDuration(total)}
        </span>
      )}
      {recipe.servings ? (
        <span className="flex items-center gap-2 text-lg font-bold">
          <UsersIcon size={22} /> {recipe.servings}
        </span>
      ) : null}
      {calories != null && (
        <span className="flex items-center gap-2 text-lg font-bold">
          <FlameIcon size={22} /> {calories}
        </span>
      )}
    </div>
  )
}

// ── Nutrition macro ring ──────────────────────────────────────────────────

function MacroRing({ nutrition }: { nutrition: NonNullable<RecipeDto['nutrition']> }) {
  const segments = [
    { kcal: nutrition.carbsG * 4, color: '#3b82f6', label: 'Carbs', grams: nutrition.carbsG },
    { kcal: nutrition.fatG * 9, color: '#ec4899', label: 'Fat', grams: nutrition.fatG },
    { kcal: nutrition.proteinG * 4, color: '#22c55e', label: 'Protein', grams: nutrition.proteinG }
  ]
  const total = segments.reduce((a, s) => a + s.kcal, 0) || 1
  const R = 54
  const C = 2 * Math.PI * R
  let offset = 0
  return (
    <div className="flex items-center gap-8">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
          <circle cx="64" cy="64" r={R} fill="none" stroke="var(--color-paper-deep)" strokeWidth="14" />
          {segments.map((s) => {
            const len = (s.kcal / total) * C
            const el = (
              <circle
                key={s.label}
                cx="64"
                cy="64"
                r={R}
                fill="none"
                stroke={s.color}
                strokeWidth="14"
                strokeDasharray={`${len} ${C - len}`}
                strokeDashoffset={-offset}
              />
            )
            offset += len
            return el
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-4xl font-bold">{nutrition.calories}</span>
          <span className="text-sm font-bold text-ink-faint">Calories</span>
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {segments.map((s) => (
          <div key={s.label} className="flex items-center justify-between border-b border-line pb-1 text-lg font-semibold last:border-0">
            <span className="flex items-center gap-2">
              <span className="h-3.5 w-3.5 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
            <span>{s.grams} g</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Cooking time stacked bar ─────────────────────────────────────────────

function TimeBar({ recipe }: { recipe: RecipeDto }) {
  const prep = recipe.prepMinutes ?? 0
  const cook = recipe.cookMinutes ?? 0
  const other = recipe.otherMinutes ?? 0
  const total = prep + cook + other
  if (!total) return null
  const legend: Array<[number, string, string]> = [
    [prep, '#f59e0b', 'Prep'],
    [cook, '#22c55e', 'Cook'],
    [other, '#d6cdbd', 'Other time']
  ]
  return (
    <section className="rounded-card bg-card p-5 shadow-card">
      <header className="mb-3 flex items-baseline justify-between">
        <h2 className="font-display text-2xl font-bold">Cooking time</h2>
        <span className="font-display text-2xl font-bold">{formatDuration(total)}</span>
      </header>
      <div className="mb-3 flex h-3.5 w-full overflow-hidden rounded-full bg-paper-deep">
        {legend.map(([v, color]) =>
          v > 0 ? <div key={color} style={{ width: `${(v / total) * 100}%`, background: color }} /> : null
        )}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        {legend.map(([v, color, label]) =>
          v > 0 ? (
            <span key={label} className="flex items-center gap-2 text-base font-semibold text-ink-soft">
              <span className="h-3 w-3 rounded-full" style={{ background: color }} />
              {label} <strong className="text-ink">{formatDuration(v)}</strong>
            </span>
          ) : null
        )}
      </div>
    </section>
  )
}

// ── Star rating ───────────────────────────────────────────────────────────

function RatingStars({ recipe }: { recipe: RecipeDto }) {
  const mutations = useRecipeMutations()
  const [hover, setHover] = useState(0)
  const value = hover || recipe.rating || 0
  return (
    <div className="flex items-center gap-1" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onMouseEnter={() => setHover(n)}
          onClick={() => mutations.rate.mutate({ id: recipe.id, rating: n === recipe.rating ? 0 : n })}
          aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
          className="pressable"
        >
          <StarIcon size={30} filled={n <= value} className={n <= value ? 'text-ember' : 'text-line'} />
        </button>
      ))}
    </div>
  )
}

// ── Recipe browser card ──────────────────────────────────────────────────

function RecipeCard({ recipe, onOpen }: { recipe: RecipeDto; onOpen: () => void }) {
  const total = totalMinutes(recipe)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="pressable flex w-80 shrink-0 flex-col overflow-hidden rounded-card bg-card text-left shadow-card"
    >
      {recipe.imageUrl ? (
        <img src={recipe.imageUrl} alt="" className="h-36 w-full object-cover" />
      ) : (
        <span
          className="flex h-36 w-full items-center justify-center"
          style={{ background: recipeTint(recipe.id) }}
        >
          <ChefHatIcon size={44} className="text-ink-faint" />
        </span>
      )}
      <span className="flex flex-col gap-1 p-4">
        <span className="truncate font-display text-2xl font-semibold">{recipe.title}</span>
        <span className="text-sm font-semibold text-ink-faint">
          {total !== null ? `${formatDuration(total)} · ` : ''}
          {recipe.ingredientRows.length} ingredient{recipe.ingredientRows.length !== 1 ? 's' : ''}
          {recipe.rating ? ` · ${'★'.repeat(recipe.rating)}` : ''}
        </span>
        {recipe.tags.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-1">
            {recipe.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-bold text-ink-faint">
                {tag}
              </span>
            ))}
          </span>
        )}
      </span>
    </button>
  )
}

// ── Cook mode: one step per screen ───────────────────────────────────────

function parseStepTimer(step: string): { label: string; seconds: number } | null {
  const m = /(\d+)\s*(?:to|-|–)\s*(\d+)\s*(hours?|hrs?|minutes?|mins?)\b/i.exec(step) ?? /(\d+)\s*(hours?|hrs?|minutes?|mins?)\b/i.exec(step)
  if (!m) return null
  const upper = m[2] && /^\d+$/.test(m[2]) ? Number(m[2]) : Number(m[1])
  const unit = (m[3] ?? m[2] ?? '').toLowerCase()
  const seconds = /^h/.test(unit) ? upper * 3600 : upper * 60
  const label = m[2] && /^\d+$/.test(m[2]) ? `${m[1]}–${m[2]} ${unit}` : `${m[1]} ${unit}`
  return { label, seconds }
}

function CookMode({ recipe, onExit }: { recipe: RecipeDto; onExit: () => void }) {
  const steps = useMemo(() => stepsOf(recipe), [recipe])
  const [index, setIndex] = useState(0)
  const [pantrySync, setPantrySync] = useState(true)
  const [timerEndsAt, setTimerEndsAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const openedAt = useRef(() => Date.now())
  const groceriesMutations = useGroceriesMutations()
  const toasts = useToasts()

  const step = steps[index] ?? ''
  const total = totalMinutes(recipe)
  const readyAt = total !== null ? new Date(openedAt.current() + total * 60_000) : null
  const timerLeft = timerEndsAt === null ? null : Math.max(0, Math.round((timerEndsAt - now) / 1000))
  const stepTimer = parseStepTimer(step)

  // ingredient chips: rows whose name appears in this step's text
  const stepRows = recipe.ingredientRows.filter(
    (r) => !r.heading && r.name && step.toLowerCase().includes(r.name.toLowerCase())
  )

  // keep the screen awake while cooking
  useEffect(() => {
    let wakeLock: { release: () => Promise<void> } | null = null
    if ('wakeLock' in navigator) {
      ;(navigator as any).wakeLock
        .request('screen')
        .then((lock: any) => {
          wakeLock = lock
        })
        .catch(() => {})
    }
    return () => {
      wakeLock?.release().catch(() => {})
    }
  }, [])

  // timer tick
  useEffect(() => {
    if (timerEndsAt === null) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [timerEndsAt])

  useEffect(() => {
    if (timerLeft === 0 && timerEndsAt !== null) {
      setTimerEndsAt(null)
      toasts.push('Timer done')
    }
  }, [timerLeft, timerEndsAt, toasts])

  const consumeChip = (name: string) => {
    if (!pantrySync) return
    groceriesMutations.consumeIngredient.mutate(
      { name, recipeTitle: recipe.title },
      {
        onSuccess: (result) => {
          if (result.addedToShopping && result.item) {
            toasts.push(`${result.item.name} is running low — added to shopping list`)
          }
        }
      }
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col" style={{ background: recipeTint(recipe.id) }}>
      {/* Top bar */}
      <div className="flex items-center gap-3 px-6 py-4">
        <button
          type="button"
          onClick={onExit}
          className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-card shadow-card"
          aria-label="Exit cook mode"
        >
          <XIcon size={24} />
        </button>
        <span className="min-w-0 flex-1 truncate font-display text-2xl font-semibold">{recipe.title}</span>
        <button
          type="button"
          onClick={() => setPantrySync((p) => !p)}
          className={`pressable rounded-full px-4 py-2 text-sm font-bold ${
            pantrySync ? 'bg-ember text-white' : 'bg-card text-ink-faint'
          }`}
          title="Tapping an ingredient chip deducts it from the pantry"
        >
          Pantry sync {pantrySync ? 'on' : 'off'}
        </button>
      </div>

      {/* One step per screen */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-10">
        <p className="max-w-5xl whitespace-pre-wrap text-center font-display text-5xl font-semibold leading-snug">
          {step || 'No instructions.'}
        </p>
        {stepRows.length > 0 && (
          <div className="mt-8 flex max-w-4xl flex-wrap justify-center gap-3">
            {stepRows.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => consumeChip(r.name)}
                className="pressable rounded-full bg-card px-5 py-2.5 text-xl font-semibold shadow-card"
                title={pantrySync ? 'Tap to deduct from pantry' : undefined}
              >
                {formatIngredient(scaleParsed(r, 1))}
              </button>
            ))}
          </div>
        )}
        {stepTimer && (
          <button
            type="button"
            onClick={() => {
              setNow(Date.now())
              setTimerEndsAt(Date.now() + stepTimer.seconds * 1000)
            }}
            className="pressable mt-8 flex items-center gap-2 rounded-full bg-card px-6 py-3 text-xl font-bold shadow-card"
          >
            <TimerIcon size={24} />
            {timerLeft !== null
              ? `${Math.floor(timerLeft / 60)}:${String(timerLeft % 60).padStart(2, '0')} remaining`
              : `Timer · ${stepTimer.label}`}
          </button>
        )}
      </div>

      {/* Bottom bar */}
      <div className="px-6 pb-6">
        <div className="mx-auto max-w-5xl">
          <div className="mb-2 h-2.5 w-full overflow-hidden rounded-full bg-card">
            <div
              className="h-full rounded-full bg-ember transition-all"
              style={{ width: `${steps.length ? ((index + 1) / steps.length) * 100 : 0}%` }}
            />
          </div>
          <div className="flex items-center gap-4">
            <span className="w-56 text-lg font-semibold text-ink-soft">
              {readyAt
                ? `Ready around ${readyAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : ''}
            </span>
            <span className="flex-1 text-center text-lg font-bold text-ink-faint">
              {steps.length ? `${index + 1} / ${steps.length}` : ''}
            </span>
            <div className="flex w-56 items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
                disabled={index === 0}
                className="pressable flex h-14 w-14 items-center justify-center rounded-full bg-card shadow-card disabled:opacity-40"
                aria-label="Previous step"
              >
                <ChevronLeftIcon size={28} />
              </button>
              <button
                type="button"
                onClick={() => setIndex((i) => Math.min(steps.length - 1, i + 1))}
                disabled={index >= steps.length - 1}
                className="pressable flex h-14 items-center gap-2 rounded-full bg-ember px-6 text-xl font-bold text-white shadow-card disabled:opacity-40"
              >
                Next step <ChevronRightIcon size={24} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Recipe detail: the Norish-style recipe page ──────────────────────────

function RecipeDetail({
  recipe,
  onBack,
  onCook
}: {
  recipe: RecipeDto
  onBack: () => void
  onCook: () => void
}) {
  const mutations = useRecipeMutations()
  const toasts = useToasts()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [servings, setServings] = useState(recipe.servings ?? 0)
  const [system, setSystem] = useState<MeasurementSystem>('original')
  const fileRef = useRef<HTMLInputElement>(null)

  const factor = recipe.servings && servings > 0 ? servings / recipe.servings : 1
  const steps = stepsOf(recipe)
  const rows = recipe.ingredientRows

  const handleDelete = () => {
    mutations.remove.mutate(
      { id: recipe.id },
      {
        onSuccess: () => {
          toasts.push(`Deleted "${recipe.title}"`)
          onBack()
        },
        onError: () => toasts.push('Failed to delete recipe')
      }
    )
  }

  const handlePhoto = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '')
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
      mutations.setImage.mutate(
        { id: recipe.id, data: base64 },
        {
          onSuccess: () => toasts.push('Photo updated'),
          onError: () => toasts.push('Failed to save photo')
        }
      )
    }
    reader.readAsDataURL(file)
  }

  return (
    <div className="flex h-full flex-col" style={{ background: recipeTint(recipe.id) }}>
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4">
        <button
          type="button"
          onClick={onBack}
          className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-card shadow-card"
          aria-label="Back to recipes"
        >
          <ArrowLeftIcon size={24} />
        </button>
        <span className="min-w-0 flex-1 truncate font-display text-3xl font-semibold">{recipe.title}</span>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => handlePhoto(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-card shadow-card"
          aria-label="Set recipe photo"
          title="Set recipe photo"
        >
          <CameraIcon size={22} />
        </button>
        <BigButton onClick={onCook} className="shrink-0">
          <span className="flex items-center gap-2">
            <PlayIcon size={20} /> Cook
          </span>
        </BigButton>
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-ember-deep hover:bg-ember-soft"
          aria-label="Delete recipe"
        >
          <TrashIcon size={22} />
        </button>
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
        <div className="mx-auto flex max-w-3xl flex-col gap-5">
          {recipe.imageUrl && (
            <img src={recipe.imageUrl} alt={recipe.title} className="h-64 w-full rounded-card object-cover shadow-card" />
          )}

          <GlanceBar recipe={recipe} />

          {recipe.tags.length > 0 && (
            <div className="flex flex-wrap justify-center gap-2">
              {recipe.tags.map((tag) => (
                <span key={tag} className="rounded-full bg-card px-3 py-1 text-sm font-bold text-ink-faint shadow-card">
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Servings + measurement system */}
          {(recipe.servings || rows.some((r) => r.unit)) && (
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-card bg-card p-5 shadow-card">
              {recipe.servings ? (
                <div className="flex items-center gap-3">
                  <span className="text-lg font-bold text-ink-soft">Servings</span>
                  <button
                    type="button"
                    onClick={() => setServings((s) => Math.max(1, s - 1))}
                    className="pressable flex h-11 w-11 items-center justify-center rounded-full bg-paper-deep"
                    aria-label="Fewer servings"
                  >
                    <MinusIcon size={20} />
                  </button>
                  <span className="w-10 text-center font-display text-2xl font-bold">{servings}</span>
                  <button
                    type="button"
                    onClick={() => setServings((s) => s + 1)}
                    className="pressable flex h-11 w-11 items-center justify-center rounded-full bg-paper-deep"
                    aria-label="More servings"
                  >
                    <PlusIcon size={20} />
                  </button>
                </div>
              ) : (
                <span />
              )}
              <div className="flex gap-1 rounded-full bg-paper-deep p-1">
                {(['original', 'metric', 'us'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSystem(s)}
                    className={`pressable rounded-full px-4 py-1.5 text-sm font-bold capitalize ${
                      system === s ? 'bg-card shadow-card' : 'text-ink-faint'
                    }`}
                  >
                    {s === 'us' ? 'US' : s}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Ingredients */}
          {rows.length > 0 && (
            <section className="rounded-card bg-card p-5 shadow-card">
              <h2 className="mb-3 font-display text-2xl font-bold">Ingredients</h2>
              <ul className="flex flex-col gap-2">
                {rows.map((row) =>
                  row.heading ? (
                    <li key={row.id} className="mt-2 font-display text-xl font-bold text-ink-soft">
                      {row.name}
                    </li>
                  ) : (
                    <li key={row.id} className="flex items-center gap-3 text-xl font-semibold">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-ember" />
                      {displayRow(row, factor, system)}
                    </li>
                  )
                )}
              </ul>
            </section>
          )}

          {/* Steps */}
          {steps.length > 0 && (
            <section className="rounded-card bg-card p-5 shadow-card">
              <h2 className="mb-3 font-display text-2xl font-bold">Steps</h2>
              <ol className="flex flex-col gap-3">
                {steps.map((step, i) => (
                  <li key={i} className="flex gap-3 text-xl font-medium leading-relaxed">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-paper-deep text-base font-bold text-ink-soft">
                      {i + 1}
                    </span>
                    <span className="whitespace-pre-wrap">{displayStep(step, system)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <TimeBar recipe={recipe} />

          {/* Nutrition */}
          {recipe.nutrition && (
            <section className="rounded-card bg-card p-5 shadow-card">
              <header className="mb-4 flex items-center gap-3">
                <h2 className="font-display text-2xl font-bold">Nutrition</h2>
                {recipe.nutrition.estimated && (
                  <span className="rounded-full bg-paper-deep px-3 py-0.5 text-xs font-bold text-ink-faint">
                    Estimated
                  </span>
                )}
                <span className="flex-1" />
                <span className="text-sm font-semibold text-ink-faint">per serving</span>
              </header>
              <MacroRing nutrition={recipe.nutrition} />
            </section>
          )}

          {/* Provenance */}
          {recipe.provenance && (
            <section className="rounded-card bg-card p-5 shadow-card">
              <h2 className="mb-2 font-display text-2xl font-bold">{recipe.provenance.country}</h2>
              {recipe.provenance.summary && (
                <p className="text-lg font-medium leading-relaxed text-ink-soft">{recipe.provenance.summary}</p>
              )}
            </section>
          )}

          {/* Source + rating */}
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-card bg-card p-5 shadow-card">
            <RatingStars recipe={recipe} />
            {recipe.sourceUrl && (
              <a
                href={recipe.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="max-w-md truncate text-sm font-semibold text-ink-faint underline"
              >
                {recipe.sourceUrl}
              </a>
            )}
          </section>
        </div>
      </div>

      {/* Delete confirmation */}
      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete recipe?">
        <p className="mb-4 text-lg">
          Delete <strong>{recipe.title}</strong>? This cannot be undone.
        </p>
        <div className="flex justify-end gap-2">
          <BigButton variant="ghost" onClick={() => setConfirmDelete(false)}>
            Cancel
          </BigButton>
          <BigButton variant="danger" onClick={handleDelete}>
            Delete
          </BigButton>
        </div>
      </Dialog>
    </div>
  )
}

// ── Add / import dialog ──────────────────────────────────────────────────

function AddRecipeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const mutations = useRecipeMutations()
  const toasts = useToasts()
  const [title, setTitle] = useState('')
  const [ingredientsText, setIngredientsText] = useState('')
  const [instructions, setInstructions] = useState('')
  const [servings, setServings] = useState('')
  const [prepMinutes, setPrepMinutes] = useState('')
  const [cookMinutes, setCookMinutes] = useState('')
  const [importUrl, setImportUrl] = useState('')
  const [mode, setMode] = useState<'manual' | 'url' | 'ai'>('manual')
  const [importing, setImporting] = useState(false)
  const [aiText, setAiText] = useState('')
  const [aiImages, setAiImages] = useState<string[]>([])
  const [aiBusy, setAiBusy] = useState(false)
  const aiFileRef = useRef<HTMLInputElement>(null)

  const reset = () => {
    setTitle('')
    setIngredientsText('')
    setInstructions('')
    setServings('')
    setPrepMinutes('')
    setCookMinutes('')
    setImportUrl('')
    setAiText('')
    setAiImages([])
    setMode('manual')
  }

  const addAiFile = (file: File | undefined) => {
    if (!file) return
    if (aiImages.length >= 5) {
      toasts.push('At most 5 attachments')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '')
      setAiImages((prev) => [...prev, dataUrl.slice(dataUrl.indexOf(',') + 1)])
    }
    reader.readAsDataURL(file)
  }

  const handleAiExtract = async () => {
    if (!aiText.trim() && aiImages.length === 0) return
    setAiBusy(true)
    try {
      const draft = await ipcInvoke('recipes:importAi', { text: aiText, images: aiImages })
      // fill the manual form so the draft is reviewed before it is created
      setTitle(draft.title)
      setIngredientsText(draft.ingredients.join('\n'))
      setInstructions(draft.instructions.join('\n'))
      setServings(draft.servings ? String(draft.servings) : '')
      setPrepMinutes(draft.prepMinutes ? String(draft.prepMinutes) : '')
      setCookMinutes(draft.cookMinutes ? String(draft.cookMinutes) : '')
      setMode('manual')
      toasts.push('Draft extracted — review it, then Add')
    } catch (err) {
      toasts.push(err instanceof Error ? err.message : 'AI import failed — is the AI endpoint configured?')
    } finally {
      setAiBusy(false)
    }
  }

  const handleCreate = () => {
    if (!title.trim()) return
    const ingredients = ingredientsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    mutations.create.mutate(
      {
        title: title.trim(),
        ingredients,
        instructions: instructions.trim() || null,
        servings: servings ? Number(servings) : null,
        prepMinutes: prepMinutes ? Number(prepMinutes) : null,
        cookMinutes: cookMinutes ? Number(cookMinutes) : null
      },
      {
        onSuccess: () => {
          toasts.push(`Added "${title.trim()}"`)
          reset()
          onClose()
        },
        onError: () => toasts.push('Failed to create recipe')
      }
    )
  }

  const handleImport = async () => {
    if (!importUrl.trim()) return
    setImporting(true)
    try {
      const recipe = await ipcInvoke('recipes:importUrl', { url: importUrl.trim() })
      toasts.push(`Imported "${recipe.title}"`)
      reset()
      onClose()
    } catch {
      toasts.push('Failed to import recipe from URL')
    } finally {
      setImporting(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Add recipe">
      <div className="mb-4 flex gap-2">
        <button
          type="button"
          onClick={() => setMode('manual')}
          className={`pressable flex-1 rounded-xl px-4 py-2 text-sm font-bold ${
            mode === 'manual' ? 'bg-ember text-white' : 'bg-paper-deep text-ink-faint'
          }`}
        >
          Manual
        </button>
        <button
          type="button"
          onClick={() => setMode('url')}
          className={`pressable flex-1 rounded-xl px-4 py-2 text-sm font-bold ${
            mode === 'url' ? 'bg-ember text-white' : 'bg-paper-deep text-ink-faint'
          }`}
        >
          From URL
        </button>
        <button
          type="button"
          onClick={() => setMode('ai')}
          className={`pressable flex-1 rounded-xl px-4 py-2 text-sm font-bold ${
            mode === 'ai' ? 'bg-ember text-white' : 'bg-paper-deep text-ink-faint'
          }`}
        >
          With AI
        </button>
      </div>

      {mode === 'ai' ? (
        <div className="flex flex-col gap-3">
          <div>
            <FieldLabel>Paste recipe text</FieldLabel>
            <textarea
              value={aiText}
              onChange={(e) => setAiText(e.target.value)}
              placeholder="Paste a recipe from a website, email or message…"
              rows={5}
              className="w-full rounded-xl border border-line bg-card px-4 py-3 text-base"
            />
          </div>
          <div>
            <FieldLabel>…or attach photos / a PDF of the recipe (up to 5)</FieldLabel>
            <input
              ref={aiFileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                for (const file of Array.from(e.target.files ?? [])) addAiFile(file)
                e.target.value = ''
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <BigButton variant="ghost" onClick={() => aiFileRef.current?.click()}>
                <span className="flex items-center gap-2">
                  <CameraIcon size={18} /> Attach
                </span>
              </BigButton>
              {aiImages.map((_, i) => (
                <span key={i} className="flex items-center gap-1 rounded-full bg-paper-deep px-3 py-1 text-sm font-bold text-ink-soft">
                  Attachment {i + 1}
                  <button
                    type="button"
                    onClick={() => setAiImages((prev) => prev.filter((_, j) => j !== i))}
                    aria-label="Remove attachment"
                  >
                    <XIcon size={14} />
                  </button>
                </span>
              ))}
            </div>
          </div>
          <p className="text-sm text-ink-faint">
            Uses the configured AI endpoint. The extracted draft fills the Manual form — nothing is
            saved until you review it and press Add.
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <BigButton variant="ghost" onClick={onClose}>
              Cancel
            </BigButton>
            <BigButton onClick={handleAiExtract} disabled={aiBusy || (!aiText.trim() && aiImages.length === 0)}>
              {aiBusy ? 'Extracting…' : 'Extract with AI'}
            </BigButton>
          </div>
        </div>
      ) : mode === 'manual' ? (
        <div className="flex flex-col gap-3">
          <div>
            <FieldLabel>Title</FieldLabel>
            <OskInput value={title} onChange={setTitle} placeholder="e.g. Tacos" />
          </div>
          <div>
            <FieldLabel>Ingredients (one per line — "200 g spaghetti", "1–2 tbsp olive oil", "# For the sauce")</FieldLabel>
            <textarea
              value={ingredientsText}
              onChange={(e) => setIngredientsText(e.target.value)}
              placeholder={'200 g spaghetti\n2 cloves garlic\n# For the sauce\n1–2 tbsp olive oil'}
              rows={5}
              className="w-full rounded-xl border border-line bg-card px-4 py-3 text-base"
            />
          </div>
          <div>
            <FieldLabel>Steps (one per line)</FieldLabel>
            <textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder={'Brown the meat…\nSimmer 20 minutes…'}
              rows={4}
              className="w-full rounded-xl border border-line bg-card px-4 py-3 text-base"
            />
          </div>
          <div className="flex gap-3">
            <div className="flex-1">
              <FieldLabel>Servings</FieldLabel>
              <OskInput value={servings} onChange={setServings} placeholder="4" />
            </div>
            <div className="flex-1">
              <FieldLabel>Prep (min)</FieldLabel>
              <OskInput value={prepMinutes} onChange={setPrepMinutes} placeholder="15" />
            </div>
            <div className="flex-1">
              <FieldLabel>Cook (min)</FieldLabel>
              <OskInput value={cookMinutes} onChange={setCookMinutes} placeholder="30" />
            </div>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <BigButton variant="ghost" onClick={onClose}>
              Cancel
            </BigButton>
            <BigButton onClick={handleCreate} disabled={!title.trim()}>
              Add
            </BigButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div>
            <FieldLabel>Recipe URL</FieldLabel>
            <OskInput value={importUrl} onChange={setImportUrl} placeholder="https://example.com/recipe" />
          </div>
          <p className="text-sm text-ink-faint">
            Imports title, ingredients, and instructions from a recipe page using schema.org markup.
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <BigButton variant="ghost" onClick={onClose}>
              Cancel
            </BigButton>
            <BigButton onClick={handleImport} disabled={!importUrl.trim() || importing}>
              {importing ? 'Importing…' : 'Import'}
            </BigButton>
          </div>
        </div>
      )}
    </Dialog>
  )
}

// ── Main view ────────────────────────────────────────────────────────────

type ViewState = { mode: 'browser' } | { mode: 'detail'; recipe: RecipeDto } | { mode: 'cook'; recipe: RecipeDto }

export function RecipesView() {
  const { data: recipes = [], isLoading } = useRecipes()
  const [viewState, setViewState] = useState<ViewState>({ mode: 'browser' })
  const [addOpen, setAddOpen] = useState(false)
  const [search, setSearch] = useState('')
  const cookRecipeId = useUi((s) => s.cookRecipeId)
  const clearCookRecipe = useUi((s) => s.clearCookRecipe)

  // Another screen (e.g. a meal slot) asked us to open a recipe in Cook Mode.
  useEffect(() => {
    if (!cookRecipeId || isLoading) return
    const recipe = recipes.find((r) => r.id === cookRecipeId)
    clearCookRecipe()
    if (recipe) setViewState({ mode: 'cook', recipe })
  }, [cookRecipeId, recipes, isLoading, clearCookRecipe])

  // keep the open recipe fresh after edits (rating, photo, servings)
  const openRecipe = viewState.mode === 'browser' ? null : recipes.find((r) => r.id === viewState.recipe.id) ?? null

  const filtered = search.trim()
    ? recipes.filter(
        (r) =>
          r.title.toLowerCase().includes(search.toLowerCase()) ||
          r.tags.some((t) => t.toLowerCase().includes(search.toLowerCase()))
      )
    : recipes

  if (viewState.mode === 'cook' && openRecipe) {
    return <CookMode recipe={openRecipe} onExit={() => setViewState({ mode: 'detail', recipe: openRecipe })} />
  }

  if (viewState.mode === 'detail' && openRecipe) {
    return (
      <RecipeDetail
        recipe={openRecipe}
        onBack={() => setViewState({ mode: 'browser' })}
        onCook={() => setViewState({ mode: 'cook', recipe: openRecipe })}
      />
    )
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-ember/10 text-ember">
          <BookOpenIcon size={28} />
        </span>
        <h1 className="font-display text-3xl font-semibold">Recipes</h1>
        <span className="flex-1" />
        <OskInput value={search} onChange={setSearch} placeholder="Search recipes…" className="w-64" />
        <BigButton onClick={() => setAddOpen(true)}>
          <span className="flex items-center gap-2">
            <PlusIcon size={20} /> Add
          </span>
        </BigButton>
      </div>

      {/* Recipe grid */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        {isLoading ? (
          <p className="py-12 text-center text-xl text-ink-faint">Loading recipes…</p>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <ChefHatIcon size={64} className="mb-4 text-ink-faint" />
            <p className="text-2xl font-semibold text-ink-faint">
              {search ? 'No recipes match your search' : 'No recipes yet'}
            </p>
            {!search && <p className="mt-2 text-lg text-ink-faint">Add one manually or import from a URL</p>}
          </div>
        ) : (
          <div className="flex flex-wrap gap-4">
            {filtered.map((recipe) => (
              <RecipeCard key={recipe.id} recipe={recipe} onOpen={() => setViewState({ mode: 'detail', recipe })} />
            ))}
          </div>
        )}
      </div>

      <AddRecipeDialog open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  )
}
