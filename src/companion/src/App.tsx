import { useEffect, useState } from 'react'
import { DateTime } from 'luxon'
import { getToken, setUnauthorizedHandler } from './api/client'
import { ListsPage } from './pages/ListsPage'
import { MealsPage } from './pages/MealsPage'
import { ChoresPage } from './pages/ChoresPage'
import { CalendarPage } from './pages/CalendarPage'
import { GroceriesPage } from './pages/GroceriesPage'
import { RecipesPage } from './pages/RecipesPage'
import { MessagesPage } from './pages/MessagesPage'
import { SettingsPage } from './pages/SettingsPage'
import { PairScreen } from './pages/PairScreen'
import { AmbientPage } from './pages/AmbientPage'
import { TABS, type TabId } from '@shared/companionTabs'
import { useToday } from './lib/dayClock'


export default function App() {
  const [paired, setPaired] = useState(() => getToken() !== null)
  const [tab, setTab] = useState<TabId>('lists')
  const today = useToday()

  useEffect(() => {
    // any 401 (unpaired on the kiosk, evicted storage) drops back to pairing
    setUnauthorizedHandler(() => setPaired(false))
  }, [])

  // A TV opens /ambient#t=<token> for the non-interactive screensaver dashboard
  // instead of the phone tabs; the token was stashed from the fragment at boot.
  // This page handles its own auth state, so it routes before the pair gate.
  if (window.location.pathname.startsWith('/ambient')) {
    return <AmbientPage />
  }

  if (!paired) return <PairScreen onRetry={() => setPaired(getToken() !== null)} />

  return (
    <div className="flex h-full flex-col">
      <header
        className="mx-auto flex w-full max-w-3xl items-baseline gap-2 px-5 pt-5 pb-3"
        style={{ paddingTop: 'max(1.25rem, env(safe-area-inset-top))' }}
      >
        <h1 className="font-display text-2xl font-semibold">{TABS.find((t) => t.id === tab)?.label}</h1>
        <span className="text-sm font-bold text-ink-faint">{DateTime.fromISO(today).toFormat('ccc, LLL d')}</span>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div key={tab} className="animate-rise mx-auto w-full max-w-3xl">
          {tab === 'lists' && <ListsPage />}
          {tab === 'meals' && <MealsPage />}
          {tab === 'chores' && <ChoresPage />}
          {tab === 'calendar' && <CalendarPage />}
          {tab === 'groceries' && <GroceriesPage />}
          {tab === 'recipes' && <RecipesPage />}
          {tab === 'messages' && <MessagesPage />}
          {tab === 'settings' && <SettingsPage />}
        </div>
      </main>

      <nav
        className="flex border-t border-line bg-card"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? 'page' : undefined}
            className={`pressable flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 font-extrabold ${
              tab === t.id ? 'text-ember' : 'text-ink-faint'
            }`}
          >
            <span aria-hidden className="text-lg leading-none">
              {t.icon}
            </span>
            <span className="w-full truncate text-center text-[11px] leading-none whitespace-nowrap">
              {t.label}
            </span>
          </button>
        ))}
      </nav>
    </div>
  )
}
