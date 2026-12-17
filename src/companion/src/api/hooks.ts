import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  AppSettings,
  ChoreCreateInput,
  ChoreUpdateInput,
  EventCreateInput,
  EventDeleteInput,
  EventUpdateInput,
  MessageCreateInput
} from '@shared/types'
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

export function useListMutations() {
  const keys = [['lists']]
  return {
    create: useInvalidatingMutation(
      (input: { name: string; color: string; kind: 'grocery' | 'todo' | 'custom' }) => rpc('lists:create', input),
      keys
    ),
    addItem: useInvalidatingMutation((input: { listId: string; text: string }) => rpc('listItems:add', input), keys),
    toggleItem: useInvalidatingMutation((input: { id: string }) => rpc('listItems:toggle', input), keys),
    clearChecked: useInvalidatingMutation((input: { listId: string }) => rpc('listItems:clearChecked', input), keys)
  }
}

export function useMealMutations() {
  return {
    set: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'meals:set'>>[1]) => rpc('meals:set', input),
      [['meals']]
    ),
    move: useInvalidatingMutation((input: Parameters<typeof rpc<'meals:move'>>[1]) => rpc('meals:move', input), [
      ['meals']
    ]),
    addIngredients: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'meals:addIngredients'>>[1]) => rpc('meals:addIngredients', input),
      [['meals'], ['lists']]
    )
  }
}

export function useRecipes() {
  return useQuery({ queryKey: ['recipes'], queryFn: () => rpc('recipes:list', undefined), ...LIVE })
}

export function useChoreMutations() {
  const keys = [['choresDay'], ['choresTasks'], ['chores'], ['balances']]
  return {
    create: useInvalidatingMutation((input: ChoreCreateInput) => rpc('chores:create', input), keys),
    update: useInvalidatingMutation((input: ChoreUpdateInput) => rpc('chores:update', input), keys),
    complete: useInvalidatingMutation(
      (input: { choreId: string; date: string; personId?: string }) => rpc('chores:complete', input),
      keys
    ),
    uncomplete: useInvalidatingMutation(
      (input: { choreId: string; date: string }) => rpc('chores:uncomplete', input),
      keys
    )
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
  const keys = [['occurrences']]
  const create = useInvalidatingMutation(
    (input: EventCreateInput) => rpc('events:create', input),
    keys
  )
  const update = useInvalidatingMutation(
    (input: EventUpdateInput) => rpc('events:update', input),
    keys
  )
  const remove = useInvalidatingMutation(
    (input: EventDeleteInput) => rpc('events:delete', input),
    keys
  )
  return { create, update, remove }
}

export function useAiImport() {
  return useInvalidatingMutation(
    (input: { text: string; images: string[]; tz: string }) => rpc('ai:importEvents', input),
    [['occurrences']]
  )
}

export function useAvatarMutation() {
  // raw bytes over the dedicated large-body route — a 256px PNG busts the 64 KB RPC cap
  return useInvalidatingMutation(
    (input: { personId: string; bytes: ArrayBuffer }) => uploadAvatar(input.personId, input.bytes),
    [['people']]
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
  const keys = [['messages']]
  return {
    create: useInvalidatingMutation((input: MessageCreateInput) => rpc('messages:create', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => rpc('messages:delete', input), keys)
  }
}

export function useRecipeMutations() {
  return {
    importUrl: useInvalidatingMutation(
      (input: { url: string }) => rpc('recipes:importUrl', input),
      [['recipes']]
    ),
    remove: useInvalidatingMutation((input: { id: string }) => rpc('recipes:delete', input), [['recipes']])
  }
}

export function useGroceries() {
  return useQuery({ queryKey: ['groceries'], queryFn: () => rpc('groceries:getState', undefined), ...LIVE })
}

export function useReceipts() {
  return useQuery({ queryKey: ['groceries', 'receipts'], queryFn: () => rpc('groceries:listReceipts', undefined), ...LIVE })
}

export function useGroceriesMutations() {
  const keys = [['groceries']]
  return {
    pantryAdd: useInvalidatingMutation((input: Parameters<typeof rpc<'pantry:add'>>[1]) => rpc('pantry:add', input), keys),
    pantryUpdate: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'pantry:update'>>[1]) => rpc('pantry:update', input),
      keys
    ),
    pantryAdjust: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'pantry:adjust'>>[1]) => rpc('pantry:adjust', input),
      keys
    ),
    pantryRemove: useInvalidatingMutation((input: { id: string }) => rpc('pantry:remove', input), keys),
    shoppingAdd: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'shopping:add'>>[1]) => rpc('shopping:add', input),
      keys
    ),
    shoppingToggle: useInvalidatingMutation((input: { id: string }) => rpc('shopping:toggle', input), keys),
    shoppingRemove: useInvalidatingMutation((input: { id: string }) => rpc('shopping:remove', input), keys),
    shoppingClear: useInvalidatingMutation(() => rpc('shopping:clearChecked', undefined), keys),
    addLowStock: useInvalidatingMutation(() => rpc('shopping:addLowStock', undefined), keys),
    applyReceipt: useInvalidatingMutation(
      (input: Parameters<typeof rpc<'groceries:applyReceipt'>>[1]) => rpc('groceries:applyReceipt', input),
      keys
    ),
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
      // the palette and the frame change what every other page looks like
      void queryClient.invalidateQueries()
    }
  })
}
