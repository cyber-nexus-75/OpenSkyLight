import { useEffect, useRef } from 'react'
import { usePushInvalidation, useSettings } from './api/hooks'
import { startWallDayClock } from './lib/dayClock'
import { useTheme } from './lib/useTheme'
import { useUi } from './stores/uiStore'
import { isCalendarView } from '@shared/views'
import { HomeView } from './features/home/HomeView'
import { Header, Fab } from './features/shell/Header'
import { Toasts } from './features/shell/Toasts'
import { StarShower } from './components/StarShower'
import { UpdateBanner } from './features/shell/UpdateBanner'
import { WeekView } from './features/calendar/WeekView'
import { DayView } from './features/calendar/DayView'
import { MonthView } from './features/calendar/MonthView'
import { AgendaView } from './features/calendar/AgendaView'
import { ChoresView } from './features/chores/ChoresView'
import { TasksView } from './features/chores/TasksView'
import { ListsView } from './features/lists/ListsView'
import { GroceriesView } from './features/groceries/GroceriesView'
import { RemindersView } from './features/reminders/RemindersView'
import { RewardsView } from './features/rewards/RewardsView'
import { RecipesView } from './features/recipes/RecipesView'
import { AssistantView } from './features/assistant/AssistantView'
import { EventEditor } from './features/calendar/EventEditor'
import { CountdownBar } from './features/calendar/CountdownBar'
import { SettingsSheet } from './features/settings/SettingsSheet'
import { KioskOverlays } from './features/kiosk/KioskOverlays'
import { OskTray } from './components/Osk'

export default function App() {
  usePushInvalidation()
  useTheme()
  // The focused date is pinned at boot; the day clock rolls it (and every
  // "today" tile) into the new day at midnight.
  useEffect(() => {
    startWallDayClock()
  }, [])
  const view = useUi((s) => s.view)
  const { data: settings } = useSettings()

  // Apply the configured default screen once at boot (only if the user
  // hasn't already navigated away from the initial view).
  const bootApplied = useRef(false)
  useEffect(() => {
    if (!settings || bootApplied.current) return
    bootApplied.current = true
    const state = useUi.getState()
    if (settings.defaultView !== state.view && state.view === 'home') {
      state.setView(settings.defaultView)
    }
  }, [settings])

  return (
    <div className="relative flex h-full flex-col">
      <Header />
      <CountdownBar />
      <main className="min-h-0 flex-1">
        {view === 'home' && <HomeView />}
        {view === 'week' && <WeekView />}
        {view === 'day' && <DayView />}
        {view === 'month' && <MonthView />}
        {view === 'agenda' && <AgendaView />}
        {view === 'chores' && <ChoresView />}
        {view === 'tasks' && <TasksView />}
        {view === 'lists' && <ListsView />}
        {view === 'groceries' && <GroceriesView />}
        {view === 'reminders' && <RemindersView />}
        {view === 'rewards' && <RewardsView />}
        {view === 'recipes' && <RecipesView />}
        {view === 'assistant' && <AssistantView />}
      </main>
      {/* the Fab adds an event, so only the screens that show events carry it */}
      {isCalendarView(view) && view !== 'home' && <Fab />}
      <EventEditor />
      <SettingsSheet />
      <OskTray />
      <Toasts />
      <StarShower />
      <UpdateBanner />
      <KioskOverlays />
    </div>
  )
}
