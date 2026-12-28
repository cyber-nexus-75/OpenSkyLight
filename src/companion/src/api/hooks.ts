import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { IpcChannel, IpcContract } from '@shared/ipc/contract'
import { CHANNELS } from '@shared/ipc/channels'
import { DOMAIN_KEYS } from '@shared/ipc/domainKeys'
import type { AppSettings } from '@shared/types'
import { rpc, uploadAvatar } from './client'

/** Phone tabs get suspended constantly — focus/reconnect refetch is the real
 * freshness mechanism; the 20s interval covers a phone left on the counter. */
const LIVE = { refetchInterval: 20_000, refetchOnWindowFocus: true, refetchOnReconnect: true } as const

export function usePeople() {
  return useQuery({ queryKey: ['people'], queryFn: () => rpc('people:list', undefined), ...LIVE })
}

export function useLists() {
  return useQuery({ queryKey: ['lists'], queryFn: () => rpc('lists:getAll', undefined), ...LIVE })
}

export function useMeals(start: string, end: string) {
  return useQuery({
    queryKey: ['meals', start, end],
    queryFn: () => rpc('meals:getRange', { start, end }),
    ...LIVE
  })
}

export function useChoresDay(date: string) {
  return useQuery({ queryKey: ['choresDay', date], queryFn: () => rpc('chores:getDay', { date }), ...LIVE })
}

export function useChores() {
  return useQuery({ queryKey: ['chores'], queryFn: () => rpc('chores:list', undefined), ...LIVE })
}

export function useChoresTasks(date: string) {
  return useQuery({ queryKey: ['choresTasks', date], queryFn: () => rpc('chores:getTasks', { date }), ...LIVE })
}

export function useBalances() {
  return useQuery({ queryKey: ['balances'], queryFn: () => rpc('stars:balances', undefined), ...LIVE })
}

export function useOccurrences(start: string, end: string) {
  return useQuery({
    queryKey: ['occurrences', start, end],
    queryFn: () => rpc('events:getOccurrences', { start, end }),
    ...LIVE
  })
}

export function useInvalidatingMutation<TInput, TOutput>(
  fn: (input: TInput) => Promise<TOutput>,
  keys: string[][]
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const key of keys) void queryClient.invalidateQueries({ queryKey: key })
    }
  })
}

/**
 * A mutation parameterized by channel, over the phone's rpc transport. The
 * invalidation list derives from the channel's declared domain via DOMAIN_KEYS
 * — the same map the Wall's push subscription and mutation hooks use — so the
 * phone's lists can no longer drift from the Wall's (the phone used to
 * invalidate ['history'], a key no query anywhere uses). Channels that declare
 * no domain pass their status keys as extras.
 */
function useChannelMutation<K extends IpcChannel>(channel: K, extraKeys: string[][] = []) {
  const domain = CHANNELS[channel].domain
  const keys = [...(domain ? DOMAIN_KEYS[domain] : []), ...extraKeys]
  return useInvalidatingMutation((input: IpcContract[K]['req']) => rpc(channel, input), keys)
}

export function useListMutations() {
  return {
    create: useChannelMutation('lists:create'),
    addItem: useChannelMutation('listItems:add'),
    toggleItem: useChannelMutation('listItems:toggle'),
    clearChecked: useChannelMutation('listItems:clearChecked')
  }
}

export function useMealMutations() {
  return {
    set: useChannelMutation('meals:set'),
    move: useChannelMutation('meals:move'),
    addIngredients: useChannelMutation('meals:addIngredients')
  }
}

export function useRecipes() {
  return useQuery({ queryKey: ['recipes'], queryFn: () => rpc('recipes:list', undefined), ...LIVE })
}

export function useChoreMutations() {
  return {
    create: useChannelMutation('chores:create'),
    update: useChannelMutation('chores:update'),
    complete: useChannelMutation('chores:complete'),
    uncomplete: useChannelMutation('chores:uncomplete')
  }
}

export function useCalendars() {
  return useQuery({ queryKey: ['calendars'], queryFn: () => rpc('calendars:list', undefined), ...LIVE })
}

export interface EventDraft {
  calendarId: string
  title: string
  location: string
  date: string // yyyy-MM-dd
  startTime: string // HH:mm
  endTime: string // HH:mm
  allDay: boolean
  personIds: string[]
  repeat: 'once' | 'daily' | 'weekly' | 'monthly' | 'yearly'
}

export function useEventMutations() {
  return {
    create: useChannelMutation('events:create'),
    update: useChannelMutation('events:update'),
    remove: useChannelMutation('events:delete')
  }
}

export function useAiImport() {
  return useInvalidatingMutation(
    (input: { text: string; images: string[]; tz: string }) => rpc('ai:importEvents', input),
    DOMAIN_KEYS['events']
  )
}

export function useAvatarMutation() {
  // raw bytes over the dedicated large-body route — a 256px PNG busts the 64 KB RPC cap
  return useInvalidatingMutation(
    (input: { personId: string; bytes: ArrayBuffer }) => uploadAvatar(input.personId, input.bytes),
    DOMAIN_KEYS['people']
  )
}

export function useWallNote() {
  return useQuery({
    queryKey: ['wallnote'],
    queryFn: () => rpc('wallnote:get', undefined),
    ...LIVE
  })
}

export function useWallNoteMutation() {
  return useInvalidatingMutation(
    (input: { text: string }) => rpc('wallnote:set', input),
    [['wallnote']]
  )
}

export function useMessages() {
  return useQuery({ queryKey: ['messages'], queryFn: () => rpc('messages:list', undefined), ...LIVE })
}

export function useMessageMutations() {
  return {
    create: useChannelMutation('messages:create'),
    remove: useChannelMutation('messages:delete')
  }
}

export function useRecipeMutations() {
  return {
    importUrl: useChannelMutation('recipes:importUrl'),
    remove: useChannelMutation('recipes:delete')
  }
}

export function useGroceries() {
  return useQuery({ queryKey: ['groceries'], queryFn: () => rpc('groceries:getState', undefined), ...LIVE })
}

export function useReceipts() {
  return useQuery({ queryKey: ['groceries', 'receipts'], queryFn: () => rpc('groceries:listReceipts', undefined), ...LIVE })
}

export function useGroceriesMutations() {
  return {
    pantryAdd: useChannelMutation('pantry:add'),
    pantryUpdate: useChannelMutation('pantry:update'),
    pantryAdjust: useChannelMutation('pantry:adjust'),
    pantryRemove: useChannelMutation('pantry:remove'),
    shoppingAdd: useChannelMutation('shopping:add'),
    shoppingToggle: useChannelMutation('shopping:toggle'),
    shoppingRemove: useChannelMutation('shopping:remove'),
    shoppingClear: useChannelMutation('shopping:clearChecked'),
    addLowStock: useChannelMutation('shopping:addLowStock'),
    applyReceipt: useChannelMutation('groceries:applyReceipt'),
    receiptDetail: useMutation({ mutationFn: (scanId: string) => rpc('groceries:receiptDetail', { scanId }) })
  }
}

/** The display's settings, and the one way to change them from the phone. */
export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => rpc('settings:getAll', undefined), ...LIVE })
}

export function useSettingsPatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<AppSettings>) => rpc('settings:set', { patch }),
    onSuccess: (settings) => {
      queryClient.setQueryData(['settings'], settings)
      // what a settings change refetches is declared once in DOMAIN_KEYS; the
      // phone polls every 20s regardless, so anything the map misses self-heals
      for (const key of DOMAIN_KEYS['settings']) {
        void queryClient.invalidateQueries({ queryKey: key })
      }
    }
  })
}

/** Rewards are the other half of the star mechanic: what a child saves for. */
export function useRewards() {
  return useQuery({
    queryKey: ['rewards'],
    queryFn: () => rpc('rewards:list', { includeInactive: true }),
    ...LIVE
  })
}

/** Redemptions waiting for a grown-up to hand the thing over. */
export function useRedemptions() {
  return useQuery({ queryKey: ['redemptions'], queryFn: () => rpc('rewards:redemptions', undefined), ...LIVE })
}

export function useRewardMutations() {
  return {
    create: useChannelMutation('rewards:create'),
    update: useChannelMutation('rewards:update'),
    remove: useChannelMutation('rewards:delete'),
    grant: useChannelMutation('rewards:grant')
  }
}

export function useCalendarMutations() {
  return {
    create: useChannelMutation('calendars:create', [['syncStatus']]),
    update: useChannelMutation('calendars:update', [['syncStatus']]),
    remove: useChannelMutation('calendars:delete', [['syncStatus']]),
    addUsHolidays: useChannelMutation('calendars:addUsHolidays', [['syncStatus']]),
    setPerson: useChannelMutation('caldav:setCalendarPerson', [['syncStatus']])
  }
}

/** Whether the last sync actually worked — the phone's only way to tell. */
export function useSyncStatus() {
  return useQuery({ queryKey: ['syncStatus'], queryFn: () => rpc('sync:getStatus', undefined), ...LIVE })
}

export function useSyncNow() {
  return useInvalidatingMutation(() => rpc('sync:now', undefined), [
    ['syncStatus'],
    ['occurrences'],
    ['calendars']
  ])
}

/**
 * Family members, which is where a household starts: chores hang off a person,
 * so a phone that cannot add one cannot set anything else up.
 */
export function usePeopleMutations() {
  return {
    create: useChannelMutation('people:create'),
    update: useChannelMutation('people:update'),
    remove: useChannelMutation('people:delete'),
    removeAvatar: useChannelMutation('people:removeAvatar'),
    /** The photo goes through the large-body route; main crops it to 256×256. */
    setAvatar: useInvalidatingMutation(
      (input: { personId: string; bytes: ArrayBuffer }) => uploadAvatar(input.personId, input.bytes),
      DOMAIN_KEYS['people']
    )
  }
}
