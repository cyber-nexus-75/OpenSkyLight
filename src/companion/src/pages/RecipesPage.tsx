import { useState } from 'react'
import type { RecipeDto } from '@shared/types'
import { useRecipeMutations, useRecipes } from '../api/hooks'
import { Card, EmptyNote, GhostButton, PrimaryButton, TextInput } from '../components/ui'

export function RecipesPage() {
  const { data: recipes = [], isPending } = useRecipes()
  const mutations = useRecipeMutations()
  const [selected, setSelected] = useState<RecipeDto | null>(null)
  const [search, setSearch] = useState('')
  const [checked, setChecked] = useState<Set<number>>(new Set())

  const filtered = search.trim()
    ? recipes.filter(
        (r) =>
          r.title.toLowerCase().includes(search.toLowerCase()) ||
          r.tags?.some((t) => t.toLowerCase().includes(search.toLowerCase()))
      )
    : recipes

  if (selected) {
    const ingredients = selected.ingredients ?? []
    return (
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => { setSelected(null); setChecked(new Set()) }}
          className="self-start text-sm font-bold text-ember"
        >
          ← All recipes
        </button>
        <Card>
          <h2 className="font-display text-2xl font-semibold">{selected.title}</h2>
          {selected.tags && selected.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {selected.tags.map((tag) => (
                <span key={tag} className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-bold text-ink-faint">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </Card>
        {ingredients.length > 0 && (
          <Card>
            <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-ink-faint">Ingredients</h3>
            <div className="flex flex-col gap-1">
              {ingredients.map((ing, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setChecked((prev) => {
                      const next = new Set(prev)
                      if (next.has(idx)) next.delete(idx)
                      else next.add(idx)
                      return next
                    })
                  }}
                  className="flex items-center gap-3 rounded-xl px-2 py-2 text-left active:bg-paper-deep"
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${
                      checked.has(idx) ? 'border-ember bg-ember text-white' : 'border-line'
                    }`}
                  >
                    {checked.has(idx) && '✓'}
                  </span>
                  <span className={`text-base font-semibold ${checked.has(idx) ? 'text-ink-faint line-through' : ''}`}>
                    {ing}
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}
        {selected.instructions && (
          <Card>
            <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-ink-faint">Instructions</h3>
            <p className="whitespace-pre-wrap text-base font-medium leading-relaxed">{selected.instructions}</p>
          </Card>
        )}
        <GhostButton
          onClick={() => {
            if (confirm(`Delete "${selected.title}"?`)) {
              mutations.remove.mutate({ id: selected.id })
              setSelected(null)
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
      <TextInput
        value={search}
        onChange={setSearch}
        placeholder="Search recipes…"
      />
      {isPending ? (
        <EmptyNote>Loading…</EmptyNote>
      ) : filtered.length === 0 ? (
        <EmptyNote>
          {search ? 'No recipes match your search.' : 'No recipes yet. Add one from the wall display.'}
        </EmptyNote>
      ) : (
        filtered.map((recipe) => (
          <button
            key={recipe.id}
            type="button"
            onClick={() => setSelected(recipe)}
            className="text-left"
          >
            <Card>
              <div className="flex items-center gap-3">
                <span className="text-2xl">🍳</span>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-display text-xl font-semibold">{recipe.title}</h2>
                  <p className="text-sm font-semibold text-ink-faint">
                    {recipe.ingredients?.length ?? 0} ingredients
                    {recipe.instructions ? ' · instructions' : ''}
                  </p>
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
