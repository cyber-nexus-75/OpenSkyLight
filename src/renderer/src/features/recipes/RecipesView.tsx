import { useCallback, useEffect, useRef, useState } from 'react'
import type { RecipeDto } from '@shared/types'
import { normalizeItemName } from '@shared/groceries/normalize'
import { useRecipeMutations, useRecipes, useGroceries, useGroceriesMutations } from '../../api/hooks'
import { ipcInvoke } from '../../api/client'
import { BigButton, Dialog, FieldLabel } from '../../components/ui'
import { OskInput } from '../../components/Osk'
import {
  ArrowLeftIcon,
  BookOpenIcon,
  CheckIcon,
  ChefHatIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
  XIcon
} from '../../components/icons'
import { useToasts } from '../../stores/toastStore'
import { useUi } from '../../stores/uiStore'

// ── Cook mode scroll speeds (pixels per second) ──────────────────────────

const SCROLL_SPEEDS = {
  slow: 30,
  medium: 60,
  fast: 120
} as const

type ScrollSpeed = keyof typeof SCROLL_SPEEDS

// ── Recipe browser card ──────────────────────────────────────────────────

function RecipeCard({ recipe, onOpen }: { recipe: RecipeDto; onOpen: () => void }) {
  const ingredientCount = recipe.ingredients?.length ?? 0
  return (
    <button
      type="button"
      onClick={onOpen}
      className="pressable flex w-72 shrink-0 flex-col rounded-card bg-card p-5 text-left shadow-card"
    >
      <span className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-ember/10 text-ember">
        <ChefHatIcon size={28} />
      </span>
      <span className="min-w-0 flex-1 truncate font-display text-2xl font-semibold">{recipe.title}</span>
      <span className="mt-1 text-sm font-semibold text-ink-faint">
        {ingredientCount} ingredient{ingredientCount !== 1 ? 's' : ''}
        {recipe.instructions ? ' · instructions' : ''}
      </span>
      {recipe.tags && recipe.tags.length > 0 && (
        <span className="mt-2 flex flex-wrap gap-1">
          {recipe.tags.slice(0, 3).map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-bold text-ink-faint"
            >
              {tag}
            </span>
          ))}
        </span>
      )}
    </button>
  )
}

// ── Cook mode: full-screen auto-scrolling instructions ───────────────────

function CookMode({
  recipe,
  onExit
}: {
  recipe: RecipeDto
  onExit: () => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState<ScrollSpeed>('slow')
  const [checkedIngredients, setCheckedIngredients] = useState<Set<number>>(new Set())
  const [pantrySync, setPantrySync] = useState(true)
  const rafRef = useRef<number>(0)
  const lastTimeRef = useRef<number>(0)
  const scrollPosRef = useRef<number>(0)
  const toasts = useToasts()
  const { data: groceries } = useGroceries()
  const groceriesMutations = useGroceriesMutations()

  // Auto-scroll loop
  useEffect(() => {
    if (!playing) return
    const el = scrollRef.current
    if (!el) return

    const step = (timestamp: number) => {
      if (!lastTimeRef.current) lastTimeRef.current = timestamp
      const deltaMs = timestamp - lastTimeRef.current
      lastTimeRef.current = timestamp

      const pixelsPerMs = SCROLL_SPEEDS[speed] / 1000
      scrollPosRef.current += pixelsPerMs * deltaMs

      const maxScroll = el.scrollHeight - el.clientHeight
      if (scrollPosRef.current >= maxScroll) {
        scrollPosRef.current = maxScroll
        setPlaying(false)
      }
      el.scrollTop = scrollPosRef.current

      if (scrollPosRef.current < maxScroll) {
        rafRef.current = requestAnimationFrame(step)
      }
    }

    rafRef.current = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(rafRef.current)
      lastTimeRef.current = 0
    }
  }, [playing, speed])

  // Sync scroll position when user manually scrolls
  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (el) scrollPosRef.current = el.scrollTop
  }, [])

  // Keep screen awake during cook mode
  useEffect(() => {
    let wakeLock: { release: () => Promise<void> } | null = null
    if ('wakeLock' in navigator) {
      (navigator as any).wakeLock.request('screen').then((lock: any) => {
        wakeLock = lock
      }).catch(() => {})
    }
    return () => {
      wakeLock?.release().catch(() => {})
    }
  }, [])

  const toggleIngredient = (idx: number) => {
    const ingredients = recipe.ingredients ?? []
    const ingredient = ingredients[idx]
    const isChecking = !checkedIngredients.has(idx)

    setCheckedIngredients((prev) => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx)
      else next.add(idx)
      return next
    })

    // Pantry sync: when checking off an ingredient, deduct from pantry.
    // If the pantry item drops to/below its minimum, add it to the shopping list.
    if (isChecking && pantrySync && ingredient && groceries) {
      const nameKey = normalizeItemName(ingredient)
      const pantryItem = groceries.pantry.find((p) => normalizeItemName(p.name) === nameKey)
      if (pantryItem) {
        groceriesMutations.pantryAdjust.mutate(
          { id: pantryItem.id, delta: -1 },
          {
            onSuccess: (updated) => {
              if (updated.quantity <= updated.minQuantity) {
                groceriesMutations.shoppingAdd.mutate({
                  name: pantryItem.name,
                  quantity: 1,
                  unit: pantryItem.unit,
                  note: `Low stock — used in ${recipe.title}`
                })
                toasts.push(`${pantryItem.name} is running low — added to shopping list`)
              }
            }
          }
        )
      }
    }
  }

  const instructions = recipe.instructions ?? 'No instructions.'
  const ingredients = recipe.ingredients ?? []

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-paper">
      {/* Top bar */}
      <div className="flex items-center gap-3 border-b border-line px-6 py-4">
        <button
          type="button"
          onClick={onExit}
          className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-paper-deep"
          aria-label="Exit cook mode"
        >
          <XIcon size={24} />
        </button>
        <span className="min-w-0 flex-1 truncate font-display text-2xl font-semibold">
          {recipe.title}
        </span>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className="pressable flex h-14 w-14 items-center justify-center rounded-full bg-ember text-white shadow-card"
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? <PauseIcon size={28} /> : <PlayIcon size={28} />}
        </button>
      </div>

      {/* Speed control + pantry sync */}
      <div className="flex items-center justify-center gap-2 border-b border-line px-6 py-2">
        <span className="text-sm font-bold text-ink-faint">Speed:</span>
        {(Object.keys(SCROLL_SPEEDS) as ScrollSpeed[]).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSpeed(s)}
            className={`pressable rounded-full px-4 py-1.5 text-sm font-bold capitalize ${
              speed === s ? 'bg-ember text-white' : 'bg-paper-deep text-ink-faint'
            }`}
          >
            {s}
          </button>
        ))}
        <span className="mx-2 h-5 w-px bg-line" />
        <button
          type="button"
          onClick={() => setPantrySync((p) => !p)}
          className={`pressable rounded-full px-4 py-1.5 text-sm font-bold ${
            pantrySync ? 'bg-ember text-white' : 'bg-paper-deep text-ink-faint'
          }`}
          title="Deduct checked ingredients from pantry and add low-stock items to shopping list"
        >
          Pantry sync {pantrySync ? 'on' : 'off'}
        </button>
      </div>

      {/* Scrollable content */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-8 py-6"
      >
        {/* Ingredients */}
        {ingredients.length > 0 && (
          <div className="mx-auto mb-8 max-w-3xl">
            <h2 className="mb-3 font-display text-3xl font-bold text-ink-faint uppercase tracking-wide">
              Ingredients
            </h2>
            <div className="flex flex-col gap-2">
              {ingredients.map((ing, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => toggleIngredient(idx)}
                  className="pressable flex items-center gap-4 rounded-2xl bg-card px-5 py-4 text-left"
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-[3px] transition-colors ${
                      checkedIngredients.has(idx)
                        ? 'border-ember bg-ember text-white'
                        : 'border-line bg-transparent'
                    }`}
                  >
                    {checkedIngredients.has(idx) && <CheckIcon size={22} />}
                  </span>
                  <span
                    className={`text-2xl font-semibold ${
                      checkedIngredients.has(idx) ? 'text-ink-faint line-through' : ''
                    }`}
                  >
                    {ing}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Instructions */}
        <div className="mx-auto max-w-3xl pb-[50vh]">
          <h2 className="mb-3 font-display text-3xl font-bold text-ink-faint uppercase tracking-wide">
            Instructions
          </h2>
          <p className="whitespace-pre-wrap text-3xl font-medium leading-relaxed">{instructions}</p>
        </div>
      </div>
    </div>
  )
}

// ── Recipe detail view ───────────────────────────────────────────────────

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

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4">
        <button
          type="button"
          onClick={onBack}
          className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-paper-deep"
          aria-label="Back to recipes"
        >
          <ArrowLeftIcon size={24} />
        </button>
        <span className="min-w-0 flex-1 truncate font-display text-3xl font-semibold">
          {recipe.title}
        </span>
        <BigButton onClick={onCook} className="shrink-0">
          <span className="flex items-center gap-2">
            <PlayIcon size={20} /> Cook Mode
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
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        <div className="mx-auto max-w-3xl">
          {recipe.tags && recipe.tags.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {recipe.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-paper-deep px-3 py-1 text-sm font-bold text-ink-faint"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {recipe.ingredients && recipe.ingredients.length > 0 && (
            <div className="mb-6">
              <h2 className="mb-2 font-display text-2xl font-bold text-ink-faint uppercase tracking-wide">
                Ingredients
              </h2>
              <ul className="flex flex-col gap-1.5">
                {recipe.ingredients.map((ing, idx) => (
                  <li key={idx} className="flex items-center gap-3 rounded-xl bg-card px-4 py-3">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-ember" />
                    <span className="text-xl font-semibold">{ing}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {recipe.instructions && (
            <div>
              <h2 className="mb-2 font-display text-2xl font-bold text-ink-faint uppercase tracking-wide">
                Instructions
              </h2>
              <p className="whitespace-pre-wrap rounded-2xl bg-card p-5 text-xl font-medium leading-relaxed">
                {recipe.instructions}
              </p>
            </div>
          )}

          {recipe.sourceUrl && (
            <p className="mt-4 text-sm text-ink-faint">
              Source:{' '}
              <a href={recipe.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                {recipe.sourceUrl}
              </a>
            </p>
          )}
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

function AddRecipeDialog({
  open,
  onClose
}: {
  open: boolean
  onClose: () => void
}) {
  const mutations = useRecipeMutations()
  const toasts = useToasts()
  const [title, setTitle] = useState('')
  const [ingredientsText, setIngredientsText] = useState('')
  const [instructions, setInstructions] = useState('')
  const [importUrl, setImportUrl] = useState('')
  const [mode, setMode] = useState<'manual' | 'url'>('manual')
  const [importing, setImporting] = useState(false)

  const reset = () => {
    setTitle('')
    setIngredientsText('')
    setInstructions('')
    setImportUrl('')
    setMode('manual')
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
        instructions: instructions.trim() || null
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
      </div>

      {mode === 'manual' ? (
        <div className="flex flex-col gap-3">
          <div>
            <FieldLabel>Title</FieldLabel>
            <OskInput value={title} onChange={setTitle} placeholder="e.g. Tacos" />
          </div>
          <div>
            <FieldLabel>Ingredients (one per line)</FieldLabel>
            <textarea
              value={ingredientsText}
              onChange={(e) => setIngredientsText(e.target.value)}
              placeholder="ground beef&#10;taco shells&#10;cheese"
              rows={4}
              className="w-full rounded-xl border border-line bg-card px-4 py-3 text-base"
            />
          </div>
          <div>
            <FieldLabel>Instructions</FieldLabel>
            <textarea
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Brown the meat…"
              rows={4}
              className="w-full rounded-xl border border-line bg-card px-4 py-3 text-base"
            />
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <BigButton variant="ghost" onClick={onClose}>Cancel</BigButton>
            <BigButton onClick={handleCreate} disabled={!title.trim()}>Add</BigButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div>
            <FieldLabel>Recipe URL</FieldLabel>
            <OskInput
              value={importUrl}
              onChange={setImportUrl}
              placeholder="https://example.com/recipe"
            />
          </div>
          <p className="text-sm text-ink-faint">
            Imports title, ingredients, and instructions from a recipe page using schema.org markup.
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <BigButton variant="ghost" onClick={onClose}>Cancel</BigButton>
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

type ViewState =
  | { mode: 'browser' }
  | { mode: 'detail'; recipe: RecipeDto }
  | { mode: 'cook'; recipe: RecipeDto }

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

  const filtered = search.trim()
    ? recipes.filter(
        (r) =>
          r.title.toLowerCase().includes(search.toLowerCase()) ||
          r.tags?.some((t) => t.toLowerCase().includes(search.toLowerCase()))
      )
    : recipes

  // Cook mode is full-screen overlay
  if (viewState.mode === 'cook') {
    return (
      <CookMode
        recipe={viewState.recipe}
        onExit={() => setViewState({ mode: 'detail', recipe: viewState.recipe })}
      />
    )
  }

  if (viewState.mode === 'detail') {
    return (
      <RecipeDetail
        recipe={viewState.recipe}
        onBack={() => setViewState({ mode: 'browser' })}
        onCook={() => setViewState({ mode: 'cook', recipe: viewState.recipe })}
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
        <OskInput
          value={search}
          onChange={setSearch}
          placeholder="Search recipes…"
          className="w-64"
        />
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
            {!search && (
              <p className="mt-2 text-lg text-ink-faint">
                Add one manually or import from a URL
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap gap-4">
            {filtered.map((recipe) => (
              <RecipeCard
                key={recipe.id}
                recipe={recipe}
                onOpen={() => setViewState({ mode: 'detail', recipe })}
              />
            ))}
          </div>
        )}
      </div>

      <AddRecipeDialog open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  )
}
