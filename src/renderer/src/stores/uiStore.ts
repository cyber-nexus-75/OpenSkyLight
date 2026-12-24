import { create } from 'zustand'
import { DateTime } from 'luxon'
import type { CalendarViewKind, OccurrenceDto } from '@shared/types'
import { viewMovement } from '@shared/views'

export const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

export type EditorState =
  | { mode: 'closed' }
  | { mode: 'create'; date: string }
  | { mode: 'edit'; occurrence: OccurrenceDto }

interface UiState {
  view: CalendarViewKind
  /** YYYY-MM-DD in the device zone */
  focusedDate: string
  hiddenPeople: string[]
  editor: EditorState
  settingsOpen: boolean
  /** When set, the Recipes view opens this recipe in Cook Mode, then clears it. */
  cookRecipeId: string | null

  setView(view: CalendarViewKind): void
  setFocusedDate(date: string): void
  goToday(): void
  /** Roll the focused date into a new day — only while it still sits on the
   *  old today; a date the user browsed to on purpose is left alone. */
  rollDay(previousToday: string, newToday: string): void
  step(direction: 1 | -1): void
  togglePerson(id: string): void
  openCreate(date?: string): void
  openEdit(occurrence: OccurrenceDto): void
  closeEditor(): void
  setSettingsOpen(open: boolean): void
  /** Jump to a recipe's Cook Mode from anywhere (e.g. a meal slot). */
  openCookMode(recipeId: string): void
  clearCookRecipe(): void
}

const today = (): string => DateTime.now().setZone(ZONE).toISODate()!

export const useUi = create<UiState>((set, get) => ({
  view: 'home',
  focusedDate: today(),
  hiddenPeople: [],
  editor: { mode: 'closed' },
  settingsOpen: false,
  cookRecipeId: null,

  setView: (view) => set({ view }),
  setFocusedDate: (focusedDate) => set({ focusedDate }),
  goToday: () => set({ focusedDate: today() }),
  rollDay: (previousToday, newToday) =>
    set((s) => (s.focusedDate === previousToday ? { focusedDate: newToday } : s)),
  step: (direction) => {
    const { view, focusedDate } = get()
    // How a screen moves is the view table's answer, so the header's arrows and
    // the store cannot disagree about what pressing one does.
    const movement = viewMovement(view)
    if (movement === 'none') return
    const d = DateTime.fromISO(focusedDate, { zone: ZONE })
    const next =
      movement === 'day'
        ? d.plus({ days: direction })
        : movement === 'month'
          ? d.plus({ months: direction })
          : d.plus({ weeks: direction })
    set({ focusedDate: next.toISODate()! })
  },
  togglePerson: (id) =>
    set((s) => ({
      hiddenPeople: s.hiddenPeople.includes(id)
        ? s.hiddenPeople.filter((p) => p !== id)
        : [...s.hiddenPeople, id]
    })),
  openCreate: (date) => set({ editor: { mode: 'create', date: date ?? get().focusedDate } }),
  openEdit: (occurrence) => set({ editor: { mode: 'edit', occurrence } }),
  closeEditor: () => set({ editor: { mode: 'closed' } }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  openCookMode: (recipeId) => set({ view: 'recipes', cookRecipeId: recipeId }),
  clearCookRecipe: () => set({ cookRecipeId: null })
}))
