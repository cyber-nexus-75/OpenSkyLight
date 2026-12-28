import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ipcInvoke } from './client'
import type { IpcChannel, IpcContract } from '@shared/ipc/contract'
import { CHANNELS } from '@shared/ipc/channels'
import { DOMAIN_KEYS } from '@shared/ipc/domainKeys'
import type { AppSettings } from '@shared/types'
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

/**
 * A mutation parameterized by channel. The invalidation list derives from the
 * channel's declared domain via DOMAIN_KEYS, so a local mutation can never
 * drift from what a push for the same change invalidates on every other
 * surface. Channels that declare no domain (status and config mutations) pass
 * their status keys as extras.
 */
function useChannelMutation<K extends IpcChannel>(channel: K, extraKeys: string[][] = []) {
  const domain = CHANNELS[channel].domain
  const keys = [...(domain ? DOMAIN_KEYS[domain] : []), ...extraKeys]
  return useInvalidatingMutation((input: IpcContract[K]['req']) => ipcInvoke(channel, input), keys)
}

export function useEventMutations() {
  return {
    create: useChannelMutation('events:create'),
    update: useChannelMutation('events:update'),
    remove: useChannelMutation('events:delete')
  }
}

export function usePeopleMutations() {
  return {
    create: useChannelMutation('people:create'),
    update: useChannelMutation('people:update'),
    remove: useChannelMutation('people:delete')
  }
}

export function useAvatarMutations() {
  return {
    set: useChannelMutation('people:setAvatar'),
    remove: useChannelMutation('people:removeAvatar')
  }
}

export function useCalendarMutations() {
  return {
    create: useChannelMutation('calendars:create'),
    update: useChannelMutation('calendars:update'),
    remove: useChannelMutation('calendars:delete')
  }
}

export function useSettingsMutation() {
  return useInvalidatingMutation(
    (patch: Partial<AppSettings>) => ipcInvoke('settings:set', { patch }),
    DOMAIN_KEYS['settings']
  )
}

export function useSyncStatus() {
  return useQuery({
    queryKey: ['syncStatus'],
    queryFn: () => ipcInvoke('sync:getStatus', undefined),
    refetchInterval: 15_000
  })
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
    setCalendarSelected: useChannelMutation('caldav:setCalendarSelected', [
      ['caldavStatus'],
      ['caldavRemoteCalendars'],
      ['syncStatus']
    ]),
    setCalendarPerson: useChannelMutation('caldav:setCalendarPerson')
  }
}

export function useIcsMutations() {
  return {
    add: useChannelMutation('ics:add', [['syncStatus']])
  }
}

export function useAiImport() {
  return {
    setConfig: useInvalidatingMutation(
      (input: { endpointUrl: string; model: string; apiKey: string }) => ipcInvoke('ai:setConfig', input),
      [['aiStatus']]
    ),
    clearConfig: useInvalidatingMutation(() => ipcInvoke('ai:clearConfig', undefined), [['aiStatus']]),
    importEvents: useChannelMutation('ai:importEvents', [['calendars']])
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
  return {
    create: useChannelMutation('chores:create'),
    update: useChannelMutation('chores:update'),
    remove: useChannelMutation('chores:delete'),
    complete: useChannelMutation('chores:complete'),
    uncomplete: useChannelMutation('chores:uncomplete')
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
    create: useChannelMutation('rewards:create'),
    update: useChannelMutation('rewards:update'),
    remove: useChannelMutation('rewards:delete'),
    redeem: useChannelMutation('rewards:redeem'),
    grant: useChannelMutation('rewards:grant')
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
  return {
    create: useChannelMutation('messages:create'),
    dismiss: useChannelMutation('messages:dismiss'),
    remove: useChannelMutation('messages:delete')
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
  return useChannelMutation('events:ackReminder')
}

export function useReminderMutations() {
  return {
    create: useChannelMutation('reminders:create'),
    update: useChannelMutation('reminders:update'),
    remove: useChannelMutation('reminders:delete'),
    ack: useChannelMutation('reminders:ack')
  }
}

export function useLists() {
  return useQuery({ queryKey: ['lists'], queryFn: () => ipcInvoke('lists:getAll', undefined) })
}

export function useListMutations() {
  return {
    create: useChannelMutation('lists:create'),
    update: useChannelMutation('lists:update'),
    remove: useChannelMutation('lists:delete'),
    addItem: useChannelMutation('listItems:add'),
    toggleItem: useChannelMutation('listItems:toggle'),
    removeItem: useChannelMutation('listItems:delete'),
    clearChecked: useChannelMutation('listItems:clearChecked')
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
  return {
    pantryAdd: useChannelMutation('pantry:add'),
    pantryUpdate: useChannelMutation('pantry:update'),
    pantryAdjust: useChannelMutation('pantry:adjust'),
    consumeIngredient: useChannelMutation('pantry:consumeIngredient'),
    pantryRemove: useChannelMutation('pantry:remove'),
    shoppingAdd: useChannelMutation('shopping:add'),
    shoppingUpdate: useChannelMutation('shopping:update'),
    shoppingToggle: useChannelMutation('shopping:toggle'),
    shoppingRemove: useChannelMutation('shopping:remove'),
    shoppingClear: useChannelMutation('shopping:clearChecked'),
    addLowStock: useChannelMutation('shopping:addLowStock'),
    setAisle: useChannelMutation('shopping:setAisle'),
    storeCreate: useChannelMutation('stores:create'),
    storeUpdate: useChannelMutation('stores:update'),
    storeRemove: useChannelMutation('stores:remove'),
    applyReceipt: useChannelMutation('groceries:applyReceipt'),
    scanReceipt: useInvalidatingMutation(
      (data: string) => ipcInvoke('groceries:scanReceipt', { data }),
      DOMAIN_KEYS['groceries']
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
    set: useChannelMutation('meals:set'),
    move: useChannelMutation('meals:move'),
    addIngredients: useChannelMutation('meals:addIngredients')
  }
}

export function useRecipes() {
  return useQuery({ queryKey: ['recipes'], queryFn: () => ipcInvoke('recipes:list', undefined) })
}

export function useRecipeMutations() {
  return {
    create: useChannelMutation('recipes:create'),
    update: useChannelMutation('recipes:update'),
    remove: useChannelMutation('recipes:delete'),
    rate: useChannelMutation('recipes:rate'),
    setImage: useChannelMutation('recipes:setImage')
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
      // data is typed by MainPushEvents — no cast; the domain union is shared
      // with main (@shared/ipc/channels), and what the domain refetches is
      // declared once in DOMAIN_KEYS (@shared/ipc/domainKeys) — the if-chain
      // that used to live here drifted from the mutation hooks' hand lists.
      for (const key of DOMAIN_KEYS[data.domain]) {
        void queryClient.invalidateQueries({ queryKey: key })
      }
    })
    const offStatus = window.osl.on('push:syncStatus', () => {
      void queryClient.invalidateQueries({ queryKey: ['syncStatus'] })
    })
    const offConflict = window.osl.on('push:syncConflict', (data) => {
      const title = data.title
      pushToast(`"${title}" was changed elsewhere — showing the latest version`)
    })
    return () => {
      offData()
      offStatus()
      offConflict()
    }
  }, [queryClient, pushToast])
}
