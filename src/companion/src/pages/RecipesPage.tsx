import { useState } from 'react'
import type { RecipeDto } from '@shared/types'
import { useRecipeMutations, useRecipes } from '../api/hooks'
import { Card, EmptyNote, GhostButton, TextInput, companionRecipeImageUrl } from '../components/ui'
import { formatIngredient, scaleParsed } from '@shared/recipes/scale'

function totalMinutes(r: RecipeDto): number | null {
  const parts = [r.prepMinutes, r.cookMinutes, r.otherMinutes].filter((n): n is number => typeof n === 'number')
  return parts.length ? parts.reduce((a, b) => a + b, 0) : null
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h}:${String(m).padStart(2, '0')}h` : `${h}h`
}

function glanceLine(recipe: RecipeDto): string {
  const parts: string[] = []
  const total = totalMinutes(recipe)
  if (total !== null) parts.push(formatDuration(total))
  if (recipe.servings) parts.push(`${recipe.servings} servings`)
  if (recipe.nutrition) parts.push(`${recipe.nutrition.calories} cal`)
  parts.push(`${recipe.ingredientRows.length} ingredients`)
  return parts.join(' · ')
}

export function RecipesPage() {
  const { data: recipes = [], isPending } = useRecipes()
  const mutations = useRecipeMutations()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [servings, setServings] = useState(0)

  const selected = recipes.find((r) => r.id === selectedId) ?? null
  const filtered = search.trim()
    ? recipes.filter(
        (r) =>
          r.title.toLowerCase().includes(search.toLowerCase()) ||
          r.tags.some((t) => t.toLowerCase().includes(search.toLowerCase()))
      )
    : recipes

  if (selected) {
    const factor = selected.servings && servings > 0 ? servings / selected.servings : 1
    const shownServings = servings || selected.servings || 0
    const steps = (selected.instructions ?? '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    return (
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => {
            setSelectedId(null)
            setChecked(new Set())
            setServings(0)
          }}
          className="self-start text-sm font-bold text-ember"
        >
          ← All recipes
        </button>
        {selected.imageUrl && (
          <img
            src={companionRecipeImageUrl(selected.imageUrl)}
            alt={selected.title}
            className="max-h-56 w-full rounded-card object-cover shadow-card"
          />
        )}
        <Card>
          <h2 className="font-display text-2xl font-semibold">{selected.title}</h2>
          <p className="mt-1 text-sm font-semibold text-ink-faint">{glanceLine(selected)}</p>
          {selected.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {selected.tags.map((tag) => (
                <span key={tag} className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-bold text-ink-faint">
                  {tag}
                </span>
              ))}
            </div>
          )}
          {selected.rating ? <p className="mt-2 text-lg text-ember">{'★'.repeat(selected.rating)}</p> : null}
        </Card>
        {selected.servings ? (
          <Card>
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold uppercase tracking-wide text-ink-faint">Servings</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setServings(Math.max(1, shownServings - 1))}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-paper-deep text-lg font-bold"
                  aria-label="Fewer servings"
                >
                  −
                </button>
                <span className="w-8 text-center font-display text-xl font-bold">{shownServings}</span>
                <button
                  type="button"
                  onClick={() => setServings(shownServings + 1)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-paper-deep text-lg font-bold"
                  aria-label="More servings"
                >
                  +
                </button>
              </div>
            </div>
          </Card>
        ) : null}
        {selected.ingredientRows.length > 0 && (
          <Card>
            <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-ink-faint">Ingredients</h3>
            <div className="flex flex-col gap-1">
              {selected.ingredientRows.map((row) =>
                row.heading ? (
                  <p key={row.id} className="mt-1 font-display text-base font-bold text-ink-soft">
                    {row.name}
                  </p>
                ) : (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => {
                      setChecked((prev) => {
                        const next = new Set(prev)
                        if (next.has(row.id)) next.delete(row.id)
                        else next.add(row.id)
                        return next
                      })
                    }}
                    className="flex items-center gap-3 rounded-xl px-2 py-2 text-left active:bg-paper-deep"
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${
                        checked.has(row.id) ? 'border-ember bg-ember text-white' : 'border-line'
                      }`}
                    >
                      {checked.has(row.id) && '✓'}
                    </span>
                    <span
                      className={`text-base font-semibold ${checked.has(row.id) ? 'text-ink-faint line-through' : ''}`}
                    >
                      {formatIngredient(scaleParsed(row, factor))}
                    </span>
                  </button>
                )
              )}
            </div>
          </Card>
        )}
        {steps.length > 0 && (
          <Card>
            <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-ink-faint">Steps</h3>
            <ol className="flex flex-col gap-2">
              {steps.map((step, i) => (
                <li key={i} className="flex gap-2 text-base font-medium leading-relaxed">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-paper-deep text-xs font-bold text-ink-soft">
                    {i + 1}
                  </span>
                  <span className="whitespace-pre-wrap">{step}</span>
                </li>
              ))}
            </ol>
          </Card>
        )}
        {selected.nutrition && (
          <Card>
            <h3 className="mb-1 text-sm font-extrabold uppercase tracking-wide text-ink-faint">
              Nutrition per serving{selected.nutrition.estimated ? ' (estimated)' : ''}
            </h3>
            <p className="text-base font-semibold">
              {selected.nutrition.calories} cal · {selected.nutrition.carbsG} g carbs · {selected.nutrition.fatG} g fat ·{' '}
              {selected.nutrition.proteinG} g protein
            </p>
          </Card>
        )}
        {selected.sourceUrl && (
          <a href={selected.sourceUrl} target="_blank" rel="noreferrer" className="truncate text-sm font-semibold text-ink-faint underline">
            {selected.sourceUrl}
          </a>
        )}
        <GhostButton
          onClick={() => {
            if (confirm(`Delete "${selected.title}"?`)) {
              mutations.remove.mutate({ id: selected.id })
              setSelectedId(null)
            }
          }}
        >
          Delete recipe
        </GhostButton>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <TextInput value={search} onChange={setSearch} placeholder="Search recipes…" />
      {isPending ? (
        <EmptyNote>Loading…</EmptyNote>
      ) : filtered.length === 0 ? (
        <EmptyNote>{search ? 'No recipes match your search.' : 'No recipes yet. Add one from the wall display.'}</EmptyNote>
      ) : (
        filtered.map((recipe) => (
          <button key={recipe.id} type="button" onClick={() => setSelectedId(recipe.id)} className="text-left">
            <Card>
              <div className="flex items-center gap-3">
                {recipe.imageUrl ? (
                  <img
                    src={companionRecipeImageUrl(recipe.imageUrl)}
                    alt=""
                    className="h-14 w-14 shrink-0 rounded-xl object-cover"
                  />
                ) : (
                  <span className="text-2xl">🍳</span>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-display text-xl font-semibold">{recipe.title}</h2>
                  <p className="truncate text-sm font-semibold text-ink-faint">{glanceLine(recipe)}</p>
                </div>
                <span className="text-ink-faint">→</span>
              </div>
            </Card>
          </button>
        ))
      )}
    </div>
  )
}
