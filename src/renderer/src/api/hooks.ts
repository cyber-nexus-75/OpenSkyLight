import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ipcInvoke } from './client'
import type {
  AvatarSetInput,
  CalendarCreateInput,
  CalendarUpdateInput,
  EventCreateInput,
  EventDeleteInput,
  EventReminderAckInput,
  MessageCreateInput,
  EventUpdateInput,
  PersonCreateInput,
  PersonUpdateInput,
  AppSettings
} from '@shared/types'
import type { DateRange } from '@shared/dates'
import { useToasts } from '../stores/toastStore'

export function useAppInfo() {
  return useQuery({ queryKey: ['appInfo'], queryFn: () => ipcInvoke('app:getInfo', undefined), staleTime: Infinity })
}

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => ipcInvoke('settings:getAll', undefined) })
}

export function usePeople() {
  return useQuery({ queryKey: ['people'], queryFn: () => ipcInvoke('people:list', undefined) })
}

export function useCalendars() {
  return useQuery({ queryKey: ['calendars'], queryFn: () => ipcInvoke('calendars:list', undefined) })
}

export function useEventDetail(id: string | null) {
  return useQuery({
    queryKey: ['event', id],
    queryFn: () => ipcInvoke('events:get', { id: id! }),
    enabled: id !== null
  })
}

export function useOccurrences(range: DateRange) {
  return useQuery({
    queryKey: ['occurrences', range.start, range.end],
    queryFn: () => ipcInvoke('events:getOccurrences', { start: range.start, end: range.end }),
    placeholderData: (prev) => prev
  })
}

function useInvalidatingMutation<TInput, TOutput>(
  fn: (input: TInput) => Promise<TOutput>,
  keys: string[][]
) {
  const queryClient = useQueryClient()
  const pushToast = useToasts((s) => s.push)
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const key of keys) void queryClient.invalidateQueries({ queryKey: key })
    },
    onError: (err: Error) => pushToast(err.message)
  })
}

export function useEventMutations() {
  const create = useInvalidatingMutation((input: EventCreateInput) => ipcInvoke('events:create', input), [
    ['occurrences']
  ])
  const update = useInvalidatingMutation((input: EventUpdateInput) => ipcInvoke('events:update', input), [
    ['occurrences']
  ])
  const remove = useInvalidatingMutation((input: EventDeleteInput) => ipcInvoke('events:delete', input), [
    ['occurrences']
  ])
  return { create, update, remove }
}

export function usePeopleMutations() {
  const keys = [['people'], ['occurrences']]
  return {
    create: useInvalidatingMutation((input: PersonCreateInput) => ipcInvoke('people:create', input), keys),
    update: useInvalidatingMutation((input: PersonUpdateInput) => ipcInvoke('people:update', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('people:delete', input), keys)
  }
}

export function useAvatarMutations() {
  const keys = [['people'], ['occurrences']]
  return {
    set: useInvalidatingMutation((input: AvatarSetInput) => ipcInvoke('people:setAvatar', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('people:removeAvatar', input), keys)
  }
}

export function useCalendarMutations() {
  const keys = [['calendars'], ['occurrences']]
  return {
    create: useInvalidatingMutation((input: CalendarCreateInput) => ipcInvoke('calendars:create', input), keys),
    update: useInvalidatingMutation((input: CalendarUpdateInput) => ipcInvoke('calendars:update', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('calendars:delete', input), keys)
  }
}

export function useSettingsMutation() {
  return useInvalidatingMutation(
    (patch: Partial<AppSettings>) => ipcInvoke('settings:set', { patch }),
    [['settings'], ['occurrences'], ['weather']]
  )
}

export function useGoogleStatus() {
  return useQuery({ queryKey: ['googleStatus'], queryFn: () => ipcInvoke('google:getStatus', undefined) })
}

export function useRemoteCalendars(accountId: string | null) {
  return useQuery({
    queryKey: ['remoteCalendars', accountId],
    queryFn: () => ipcInvoke('google:listRemoteCalendars', { accountId: accountId! }),
    enabled: accountId !== null,
    staleTime: 60_000
  })
}

export function useSyncStatus() {
  return useQuery({
    queryKey: ['syncStatus'],
    queryFn: () => ipcInvoke('sync:getStatus', undefined),
    refetchInterval: 15_000
  })
}

export function useGoogleMutations() {
  const calendarKeys = [['googleStatus'], ['remoteCalendars'], ['calendars'], ['occurrences'], ['syncStatus']]
  return {
    setCredentials: useInvalidatingMutation(
      (input: { clientId: string; clientSecret: string }) => ipcInvoke('google:setCredentials', input),
      [['googleStatus']]
    ),
    connect: useInvalidatingMutation(() => ipcInvoke('google:connect', undefined), calendarKeys),
    disconnect: useInvalidatingMutation(
      (input: { accountId: string }) => ipcInvoke('google:disconnect', input),
      calendarKeys
    ),
    setCalendarSelected: useInvalidatingMutation(
      (input: {
        accountId: string
        googleCalendarId: string
        name: string
        color: string
        readOnly: boolean
        selected: boolean
      }) => ipcInvoke('google:setCalendarSelected', input),
      calendarKeys
    )
  }
}

export function useCaldavStatus() {
  return useQuery({
    queryKey: ['caldavStatus'],
    queryFn: () => ipcInvoke('caldav:getStatus', undefined),
    staleTime: 30_000
  })
}

export function useCaldavRemoteCalendars(accountId: string | null) {
  return useQuery({
    queryKey: ['caldavRemoteCalendars', accountId],
    queryFn: () => ipcInvoke('caldav:listRemoteCalendars', { accountId: accountId! }),
    enabled: accountId !== null,
    staleTime: 60_000
  })
}

export function useCaldavMutations() {
  const calendarKeys = [['caldavStatus'], ['caldavRemoteCalendars'], ['calendars'], ['occurrences'], ['syncStatus']]
  return {
    connect: useInvalidatingMutation(
      (input: { baseUrl: string; username: string; password: string }) =>
        ipcInvoke('caldav:connect', input),
      calendarKeys
    ),
    disconnect: useInvalidatingMutation(
      (input: { accountId: string }) => ipcInvoke('caldav:disconnect', input),
      calendarKeys
    ),
    setCalendarSelected: useInvalidatingMutation(
      (input: {
        accountId: string
        calendarUrl: string
        name: string
        color: string
        readOnly: boolean
        selected: boolean
        personId: string | null
      }) => ipcInvoke('caldav:setCalendarSelected', input),
      calendarKeys
    ),
    setCalendarPerson: useInvalidatingMutation(
      (input: { calendarId: string; personId: string | null }) =>
        ipcInvoke('caldav:setCalendarPerson', input),
      [['calendars'], ['occurrences']]
    )
  }
}

export function useIcsMutations() {
  return {
    add: useInvalidatingMutation(
      (input: { url: string; name: string; color: string }) => ipcInvoke('ics:add', input),
      [['calendars'], ['occurrences'], ['syncStatus']]
    )
  }
}

export function useAiImport() {
  const calendarKeys = [['calendars'], ['occurrences']]
  return {
    setConfig: useInvalidatingMutation(
      (input: { endpointUrl: string; model: string; apiKey: string }) => ipcInvoke('ai:setConfig', input),
      [['aiStatus']]
    ),
    clearConfig: useInvalidatingMutation(() => ipcInvoke('ai:clearConfig', undefined), [['aiStatus']]),
    importEvents: useInvalidatingMutation(
      (input: { text: string; images: string[]; tz: string }) => ipcInvoke('ai:importEvents', input),
      calendarKeys
    )
  }
}

export function useWebdavMutations() {
  const keys = [['webdavStatus']]
  return {
    connect: useInvalidatingMutation(
      (input: { url: string; username: string; password: string }) => ipcInvoke('webdav:connect', input),
      keys
    ),
    disconnect: useInvalidatingMutation(() => ipcInvoke('webdav:disconnect', undefined), keys),
    syncNow: useInvalidatingMutation(() => ipcInvoke('webdav:syncNow', undefined), keys)
  }
}

export function useImmichMutations() {
  const keys = [['immichStatus']]
  return {
    connect: useInvalidatingMutation(
      (input: { url: string; apiKey: string }) => ipcInvoke('immich:connect', input),
      keys
    ),
    disconnect: useInvalidatingMutation(() => ipcInvoke('immich:disconnect', undefined), keys),
    syncNow: useInvalidatingMutation(() => ipcInvoke('immich:syncNow', undefined), keys)
  }
}

export function useSyncNow() {
  return useInvalidatingMutation(() => ipcInvoke('sync:now', undefined), [['syncStatus']])
}

export function useChores() {
  return useQuery({ queryKey: ['chores'], queryFn: () => ipcInvoke('chores:list', undefined) })
}

export function useChoresDay(date: string) {
  return useQuery({
    queryKey: ['choresDay', date],
    queryFn: () => ipcInvoke('chores:getDay', { date }),
    placeholderData: (prev) => prev
  })
}

export function useStreaks(date: string) {
  return useQuery({
    queryKey: ['streaks', date],
    queryFn: () => ipcInvoke('chores:streaks', { date }),
    placeholderData: (prev) => prev
  })
}

export function useChoresTasks(date: string) {
  return useQuery({
    queryKey: ['choresTasks', date],
    queryFn: () => ipcInvoke('chores:getTasks', { date }),
    placeholderData: (prev) => prev
  })
}

export function useBalances() {
  return useQuery({ queryKey: ['balances'], queryFn: () => ipcInvoke('stars:balances', undefined) })
}

export function useChoreMutations() {
  const defKeys = [['chores'], ['choresDay'], ['choresTasks']]
  const checkKeys = [['choresDay'], ['choresTasks'], ['balances']]
  return {
    create: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'chores:create'>>[1]) => ipcInvoke('chores:create', input),
      defKeys
    ),
    update: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'chores:update'>>[1]) => ipcInvoke('chores:update', input),
      defKeys
    ),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('chores:delete', input), defKeys),
    complete: useInvalidatingMutation(
      (input: { choreId: string; date: string; personId?: string }) => ipcInvoke('chores:complete', input),
      checkKeys
    ),
    uncomplete: useInvalidatingMutation(
      (input: { choreId: string; date: string; personId?: string }) => ipcInvoke('chores:uncomplete', input),
      checkKeys
    )
  }
}

export function useRewards(includeInactive = false) {
  return useQuery({
    queryKey: ['rewards', includeInactive],
    queryFn: () => ipcInvoke('rewards:list', { includeInactive })
  })
}

export function useRedemptions() {
  return useQuery({ queryKey: ['redemptions'], queryFn: () => ipcInvoke('rewards:redemptions', undefined) })
}

/** Every redemption, newest first — the rewards page's history. */
export function useRedemptionHistory(limit = 50) {
  return useQuery({
    queryKey: ['redemptionHistory', limit],
    queryFn: () => ipcInvoke('rewards:history', { limit })
  })
}

export function useRewardMutations() {
  return {
    create: useInvalidatingMutation(
      (input: { title: string; costStars: number }) => ipcInvoke('rewards:create', input),
      [['rewards']]
    ),
    update: useInvalidatingMutation(
      (input: { id: string; title?: string; costStars?: number; active?: boolean }) =>
        ipcInvoke('rewards:update', input),
      [['rewards']]
    ),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('rewards:delete', input), [['rewards']]),
    redeem: useInvalidatingMutation(
      (input: { rewardId: string; personId: string }) => ipcInvoke('rewards:redeem', input),
      [['balances'], ['redemptions'], ['redemptionHistory']]
    ),
    grant: useInvalidatingMutation(
      (input: { redemptionId: string }) => ipcInvoke('rewards:grant', input),
      [['redemptions'], ['redemptionHistory']]
    )
  }
}

export function useReminders() {
  return useQuery({ queryKey: ['reminders'], queryFn: () => ipcInvoke('reminders:list', undefined) })
}

/** Next occurrence of every reminder in the week ahead — the tile and the page header. */
export function useUpcomingReminders(days = 7) {
  return useQuery({
    queryKey: ['reminderUpcoming', days],
    queryFn: () => ipcInvoke('reminders:upcoming', { days }),
    refetchInterval: 60_000
  })
}

/**
 * Occurrences that have come due. Polled, because a reminder has to reach the
 * kiosk whether or not anyone has touched it this hour.
 */
export function useDueReminders(enabled = true) {
  return useQuery({
    queryKey: ['reminderDue'],
    queryFn: () => ipcInvoke('reminders:due', {}),
    enabled,
    refetchInterval: 15_000
  })
}

/**
 * Event lead-time reminders. Polled like due reminders: nothing in the main
 * process owns a timer, so the kiosk's tick is what makes a nudge appear.
 */
export function useDueEventReminders(enabled = true) {
  return useQuery({
    queryKey: ['eventReminderDue'],
    queryFn: () => ipcInvoke('events:dueReminders', undefined),
    enabled,
    refetchInterval: 15_000
  })
}

/** Messages waiting to be shown on the display, oldest first. */
export function useDueMessages() {
  return useQuery({
    queryKey: ['messagesDue'],
    queryFn: () => ipcInvoke('messages:due', undefined),
    refetchInterval: 20_000
  })
}

export function useMessages() {
  return useQuery({
    queryKey: ['messages'],
    queryFn: () => ipcInvoke('messages:list', undefined)
  })
}

export function useMessageMutations() {
  const keys = [['messages'], ['messagesDue']]
  return {
    create: useInvalidatingMutation((input: MessageCreateInput) => ipcInvoke('messages:create', input), keys),
    dismiss: useInvalidatingMutation((input: { id: string }) => ipcInvoke('messages:dismiss', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('messages:delete', input), keys)
  }
}

/** Events being counted down to, nearest first. Cheap: one row per event. */
export function useCountdowns() {
  return useQuery({
    queryKey: ['countdowns'],
    queryFn: () => ipcInvoke('events:countdowns', undefined),
    refetchInterval: 60_000
  })
}

export function useEventReminderAck() {
  return useInvalidatingMutation(
    (input: EventReminderAckInput) => ipcInvoke('events:ackReminder', input),
    [['eventReminderDue']]
  )
}

export function useReminderMutations() {
  const defKeys = [['reminders'], ['reminderUpcoming'], ['reminderDue']]
  return {
    create: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'reminders:create'>>[1]) => ipcInvoke('reminders:create', input),
      defKeys
    ),
    update: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'reminders:update'>>[1]) => ipcInvoke('reminders:update', input),
      defKeys
    ),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('reminders:delete', input), defKeys),
    ack: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'reminders:ack'>>[1]) => ipcInvoke('reminders:ack', input),
      [['reminderDue'], ['reminderUpcoming']]
    )
  }
}

export function useLists() {
  return useQuery({ queryKey: ['lists'], queryFn: () => ipcInvoke('lists:getAll', undefined) })
}

export function useListMutations() {
  const keys = [['lists']]
  return {
    create: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'lists:create'>>[1]) => ipcInvoke('lists:create', input),
      keys
    ),
    update: useInvalidatingMutation(
      (input: { id: string; name?: string; color?: string }) => ipcInvoke('lists:update', input),
      keys
    ),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('lists:delete', input), keys),
    addItem: useInvalidatingMutation(
      (input: { listId: string; text: string }) => ipcInvoke('listItems:add', input),
      keys
    ),
    toggleItem: useInvalidatingMutation((input: { id: string }) => ipcInvoke('listItems:toggle', input), keys),
    removeItem: useInvalidatingMutation((input: { id: string }) => ipcInvoke('listItems:delete', input), keys),
    clearChecked: useInvalidatingMutation(
      (input: { listId: string }) => ipcInvoke('listItems:clearChecked', input),
      keys
    )
  }
}

export function useGroceries() {
  return useQuery({ queryKey: ['groceries'], queryFn: () => ipcInvoke('groceries:getState', undefined) })
}

export function useReceipts() {
  return useQuery({
    queryKey: ['groceries', 'receipts'],
    queryFn: () => ipcInvoke('groceries:listReceipts', undefined)
  })
}

export function useGroceriesMutations() {
  const keys = [['groceries']]
  return {
    pantryAdd: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'pantry:add'>>[1]) => ipcInvoke('pantry:add', input),
      keys
    ),
    pantryUpdate: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'pantry:update'>>[1]) => ipcInvoke('pantry:update', input),
      keys
    ),
    pantryAdjust: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'pantry:adjust'>>[1]) => ipcInvoke('pantry:adjust', input),
      keys
    ),
    pantryRemove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('pantry:remove', input), keys),
    shoppingAdd: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'shopping:add'>>[1]) => ipcInvoke('shopping:add', input),
      keys
    ),
    shoppingUpdate: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'shopping:update'>>[1]) => ipcInvoke('shopping:update', input),
      keys
    ),
    shoppingToggle: useInvalidatingMutation((input: { id: string }) => ipcInvoke('shopping:toggle', input), keys),
    shoppingRemove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('shopping:remove', input), keys),
    shoppingClear: useInvalidatingMutation(() => ipcInvoke('shopping:clearChecked', undefined), keys),
    addLowStock: useInvalidatingMutation(() => ipcInvoke('shopping:addLowStock', undefined), keys),
    applyReceipt: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'groceries:applyReceipt'>>[1]) => ipcInvoke('groceries:applyReceipt', input),
      keys
    ),
    scanReceipt: useInvalidatingMutation(
      (data: string) => ipcInvoke('groceries:scanReceipt', { data }),
      keys
    ),
    openFrys: useMutation({ mutationFn: (query?: string) => ipcInvoke('groceries:openFrys', { query }) }),
    copyList: useMutation({ mutationFn: (format: 'text' | 'csv') => ipcInvoke('groceries:copyList', { format }) }),
    receiptDetail: useMutation({ mutationFn: (scanId: string) => ipcInvoke('groceries:receiptDetail', { scanId }) })
  }
}

export function useMeals(start: string, end: string) {
  return useQuery({
    queryKey: ['meals', start, end],
    queryFn: () => ipcInvoke('meals:getRange', { start, end }),
    placeholderData: (prev) => prev
  })
}

export function useMealMutations() {
  return {
    set: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'meals:set'>>[1]) => ipcInvoke('meals:set', input),
      [['meals']]
    ),
    move: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'meals:move'>>[1]) => ipcInvoke('meals:move', input),
      [['meals']]
    ),
    addIngredients: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'meals:addIngredients'>>[1]) => ipcInvoke('meals:addIngredients', input),
      [['meals'], ['lists']]
    )
  }
}

export function useRecipes() {
  return useQuery({ queryKey: ['recipes'], queryFn: () => ipcInvoke('recipes:list', undefined) })
}

export function useRecipeMutations() {
  const keys = [['recipes'], ['meals']]
  return {
    create: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'recipes:create'>>[1]) => ipcInvoke('recipes:create', input),
      keys
    ),
    update: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'recipes:update'>>[1]) => ipcInvoke('recipes:update', input),
      keys
    ),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('recipes:delete', input), keys)
  }
}

export function useWeather() {
  return useQuery({
    queryKey: ['weather'],
    queryFn: () => ipcInvoke('weather:get', undefined),
    refetchInterval: 10 * 60_000,
    retry: 2
  })
}

export function useCitySearch() {
  return useMutation({
    mutationFn: (query: string) => ipcInvoke('weather:searchCity', { query })
  })
}

/**
 * Ask the assistant. Not an invalidating mutation: it writes nothing, it only
 * answers and proposes actions, which the caller applies through their own
 * channels once a person confirms.
 */
export function useAssistant() {
  const pushToast = useToasts((s) => s.push)
  return useMutation({
    mutationFn: (input: Parameters<typeof ipcInvoke<'assistant:ask'>>[1]) =>
      ipcInvoke('assistant:ask', input),
    onError: (err: Error) => pushToast(err.message)
  })
}

export function useAuthStatus() {
  return useQuery({ queryKey: ['authStatus'], queryFn: () => ipcInvoke('auth:getStatus', undefined) })
}

export function useAuthMutations() {
  const keys = [['authStatus']]
  return {
    verifyPin: useInvalidatingMutation((input: { pin: string }) => ipcInvoke('auth:verifyPin', input), keys),
    setPin: useInvalidatingMutation((input: { pin: string | null }) => ipcInvoke('auth:setPin', input), keys),
    lock: useInvalidatingMutation(() => ipcInvoke('auth:lock', undefined), keys)
  }
}

export function useCompanionStatus() {
  return useQuery({
    queryKey: ['companionStatus'],
    queryFn: () => ipcInvoke('companion:getStatus', undefined),
    refetchInterval: 5_000 // cheap local IPC; tracks server start/stop + pair count
  })
}

export function useCompanionMutations() {
  const keys = [['companionStatus']]
  return {
    issueToken: useInvalidatingMutation(() => ipcInvoke('companion:issueToken', undefined), keys),
    pairCode: useInvalidatingMutation(() => ipcInvoke('companion:pairCode', undefined), keys),
    unpairAll: useInvalidatingMutation(() => ipcInvoke('companion:unpairAll', undefined), keys)
  }
}

/** Refetch when the main process announces data changes (sync engine, other windows). */
export function usePushInvalidation(): void {
  const queryClient = useQueryClient()
  const pushToast = useToasts((s) => s.push)
  useEffect(() => {
    const offData = window.osl.on('push:dataChanged', (data) => {
      const domain = (data as { domain?: string })?.domain
      if (domain === 'events') {
        void queryClient.invalidateQueries({ queryKey: ['occurrences'] })
        void queryClient.invalidateQueries({ queryKey: ['countdowns'] })
      }
      else if (domain) void queryClient.invalidateQueries({ queryKey: [domain] })
      if (domain === 'calendars') void queryClient.invalidateQueries({ queryKey: ['occurrences'] })
      if (domain === 'messages') {
        void queryClient.invalidateQueries({ queryKey: ['messages'] })
        void queryClient.invalidateQueries({ queryKey: ['messagesDue'] })
      }
      if (domain === 'reminders') {
        void queryClient.invalidateQueries({ queryKey: ['reminderUpcoming'] })
        void queryClient.invalidateQueries({ queryKey: ['reminderDue'] })
      }
      if (domain === 'chores') {
        // chore day views and star balances key off their own roots
        void queryClient.invalidateQueries({ queryKey: ['choresDay'] })
        void queryClient.invalidateQueries({ queryKey: ['choresTasks'] })
        void queryClient.invalidateQueries({ queryKey: ['balances'] })
        void queryClient.invalidateQueries({ queryKey: ['streaks'] })
      }
    })
    const offStatus = window.osl.on('push:syncStatus', () => {
      void queryClient.invalidateQueries({ queryKey: ['syncStatus'] })
    })
    const offConflict = window.osl.on('push:syncConflict', (data) => {
      const title = (data as { title?: string })?.title ?? 'An event'
      pushToast(`"${title}" was changed elsewhere — showing the latest version`)
    })
    // server mode: the Google consent URL arrives as a push; open it on this device
    const offAuthUrl = window.osl.on('push:googleAuthUrl', (data) => {
      const url = (data as { url?: string })?.url
      if (url) window.open(url, '_blank', 'noopener')
    })
    return () => {
      offData()
      offStatus()
      offConflict()
      offAuthUrl()
    }
  }, [queryClient, pushToast])
}
