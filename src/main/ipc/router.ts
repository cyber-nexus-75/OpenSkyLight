import { clipboard, dialog, shell } from 'electron'
import { DateTime } from 'luxon'
import type { ZodType } from 'zod'
import { ZodError } from 'zod'
import type { IpcChannel, IpcContract, IpcResult } from '@shared/ipc/contract'
import * as s from '@shared/ipc/schemas'
import { frysCsv, frysSearchUrl, frysTextList, type FrysLine } from '@shared/groceries/frys'
import { AppError, notFound } from '../services/errors'
import { secretsStoredAsPlainText } from '../secretStorage'
import { decodeBase64Image } from '../services/avatarService'
import { readFileSync, writeFileSync } from 'node:fs'
import { decodeReceiptImage } from '../services/receiptService'
import type { SettingsService } from '../services/settingsService'
import type { PeopleService } from '../services/peopleService'
import type { AvatarService } from '../services/avatarService'
import type { CalendarService } from '../services/calendarService'
import type { EventService } from '../services/eventService'
import type { GoogleAuth } from '../sync/googleAuth'
import type { GoogleSync } from '../sync/googleSync'
import type { CalDavAuth } from '../sync/caldavAuth'
import type { CalDavSync } from '../sync/caldavSync'
import type { IcsSync } from '../sync/icsSync'
import type { SyncManager } from '../sync/scheduler'
import type { WeatherService } from '../services/weatherService'
import type { AuthService } from '../services/authService'
import type { ChoresService } from '../services/choresService'
import type { RewardsService } from '../services/rewardsService'
import type { RemindersService } from '../services/remindersService'
import type { EventRemindersService } from '../services/eventRemindersService'
import type { CountdownService } from '../services/countdownService'
import type { MessagesService } from '../services/messagesService'
import type { HolidayService } from '../services/holidayService'
import type { AssistantService } from '../services/assistantService'
import type { ListsService } from '../services/listsService'
import type { MealsService } from '../services/mealsService'
import type { Kiosk } from '../kiosk/kiosk'
import type { Updater } from '../updater'
import type { RssService } from '../services/rssService'
import type { CameraService } from '../services/cameraService'
import type { UnifiService } from '../services/unifiService'
import type { WebdavService } from '../services/webdavService'
import type { ImmichService } from '../services/immichService'
import type { AiService } from '../services/aiService'
import type { AiEventDraft } from '@shared/types'
import type { DoorbellService } from '../services/doorbellService'
import type { BackupService } from '../services/backupService'
import type { RecipeService } from '../services/recipeService'
import type { BirdNetService } from '../services/birdnetService'
import type { CompanionServer } from '../companion/companionServer'
import { broadcast } from './bus'
import type { GroceriesService } from '../services/groceriesService'
import type { ReceiptService } from '../services/receiptService'

export interface Services {
  settings: SettingsService
  people: PeopleService
  avatars: AvatarService
  calendars: CalendarService
  events: EventService
  googleAuth: GoogleAuth
  googleSync: GoogleSync
  caldavAuth: CalDavAuth
  caldavSync: CalDavSync
  icsSync: IcsSync
  syncManager: SyncManager
  weather: WeatherService
  auth: AuthService
  chores: ChoresService
  rewards: RewardsService
  reminders: RemindersService
  eventReminders: EventRemindersService
  countdowns: CountdownService
  messages: MessagesService
  holidays: HolidayService
  assistant: AssistantService
  lists: ListsService
  meals: MealsService
  kiosk: Kiosk
  updater: Updater
  rss: RssService
  camera: CameraService
  unifi: UnifiService
  webdav: WebdavService
  immich: ImmichService
  ai: AiService
  doorbell: DoorbellService
  backup: BackupService
  recipeLibrary: RecipeService
  birdnet: BirdNetService
  companion: CompanionServer
  groceries: GroceriesService
  receipts: ReceiptService
}

/**
 * Channels behind the parental PIN gate. Enforced here in the main process —
 * the renderer's lock screen is UX, this is the security boundary.
 */
const PARENT_GATED: Set<IpcChannel> = new Set([
  'settings:set',
  'auth:setPin',
  'google:setCredentials',
  'google:connect',
  'google:disconnect',
  'google:setCalendarSelected',
  'caldav:connect',
  'caldav:disconnect',
  'caldav:setCalendarSelected',
  'caldav:setCalendarPerson',
  'ics:add',
  'calendars:create',
  'calendars:addUsHolidays',
  'calendars:update',
  'calendars:delete',
  'people:create',
  'people:update',
  'people:delete',
  'people:setAvatar',
  'people:removeAvatar',
  'chores:create',
  'chores:update',
  'chores:delete',
  'recipes:create',
  'recipes:update',
  'recipes:delete',
  'rewards:create',
  'rewards:update',
  'rewards:delete',
  'rewards:grant',
  'reminders:create',
  'reminders:update',
  'reminders:delete',
  'screensaver:pickFolder',
  'screensaver:setCaption',
  'camera:add',
  'camera:remove',
  'unifi:connect',
  'unifi:disconnect',
  'unifi:importCamera',
  'webdav:connect',
  'webdav:disconnect',
  'immich:connect',
  'immich:disconnect',
  'ai:setConfig',
  'ai:clearConfig',
  'doorbell:setCamera',
  'doorbell:rotateToken',
  'backup:restoreFromFile',
  'backup:restoreFromRemote',
  'recipes:importUrl',
  'recipes:delete',
  'companion:issueToken',
  'companion:pairCode',
  'companion:unpairAll'
])

/** Channels that mutate data, mapped to the domain the renderer should refetch. */
type MutationDomain =
  | 'events'
  | 'people'
  | 'calendars'
  | 'settings'
  | 'lists'
  | 'meals'
  | 'chores'
  | 'groceries'
  | 'reminders'
  | 'messages'
const MUTATION_DOMAINS: Partial<Record<IpcChannel, MutationDomain>> = {
  'settings:set': 'settings',
  'people:create': 'people',
  'people:update': 'people',
  'people:delete': 'people',
  'people:setAvatar': 'people',
  'people:removeAvatar': 'people',
  'calendars:create': 'calendars',
  'calendars:update': 'calendars',
  'calendars:delete': 'calendars',
  'calendars:addUsHolidays': 'calendars',
  'events:create': 'events',
  'events:update': 'events',
  'events:delete': 'events',
  'events:ackReminder': 'events',
  'google:connect': 'calendars',
  'google:disconnect': 'calendars',
  'google:setCalendarSelected': 'calendars',
  'caldav:setCalendarSelected': 'calendars',
  'caldav:setCalendarPerson': 'calendars',
  'ics:add': 'calendars',
  'lists:create': 'lists',
  'lists:update': 'lists',
  'lists:delete': 'lists',
  'listItems:add': 'lists',
  'listItems:toggle': 'lists',
  'listItems:delete': 'lists',
  'listItems:clearChecked': 'lists',
  'meals:set': 'meals',
  'meals:move': 'meals',
  'meals:addIngredients': 'lists',
  'recipes:create': 'meals',
  'recipes:update': 'meals',
  'recipes:delete': 'meals',
  'chores:create': 'chores',
  'chores:update': 'chores',
  'chores:delete': 'chores',
  'chores:complete': 'chores',
  'chores:uncomplete': 'chores',
  'rewards:create': 'chores',
  'rewards:update': 'chores',
  'rewards:delete': 'chores',
  'rewards:redeem': 'chores',
  'rewards:grant': 'chores',
  'reminders:create': 'reminders',
  'reminders:update': 'reminders',
  'reminders:delete': 'reminders',
  'reminders:ack': 'reminders',
  'messages:create': 'messages',
  'messages:dismiss': 'messages',
  'messages:delete': 'messages',
  'pantry:add': 'groceries',
  'pantry:update': 'groceries',
  'pantry:adjust': 'groceries',
  'pantry:remove': 'groceries',
  'shopping:add': 'groceries',
  'shopping:update': 'groceries',
  'shopping:toggle': 'groceries',
  'shopping:remove': 'groceries',
  'shopping:clearChecked': 'groceries',
  'shopping:addLowStock': 'groceries',
  'groceries:scanReceipt': 'groceries',
  'groceries:applyReceipt': 'groceries'
}

interface ChannelEntry {
  schema: ZodType | null
  fn: (req: unknown) => unknown
}
export type ChannelTable = Map<IpcChannel, ChannelEntry>

/**
 * Run one request through the full pipeline: gate → validate → handler →
 * change broadcast → envelope. Shared by ipcMain (gate: 'pin') and the
 * companion HTTP server (gate: 'none' — its bearer token IS the parent
 * credential, since issuing it required the PIN).
 */
export async function dispatch<K extends IpcChannel>(
  services: Services,
  table: ChannelTable,
  channel: K,
  payload: unknown,
  opts: { gate: 'pin' | 'none' }
): Promise<IpcResult<IpcContract[K]['res']>> {
  const entry = table.get(channel)
  if (!entry) return { ok: false, error: { code: 'NOT_FOUND', message: 'Unknown channel' } }
  try {
    if (opts.gate === 'pin' && PARENT_GATED.has(channel)) services.auth.assertUnlocked()
    const req = entry.schema ? entry.schema.parse(payload) : payload
    const data = (await entry.fn(req)) as IpcContract[K]['res']
    const domain = MUTATION_DOMAINS[channel]
    if (domain) broadcast('push:dataChanged', { domain })
    return { ok: true, data }
  } catch (err) {
    if (err instanceof AppError) {
      return { ok: false, error: { code: err.code, message: err.message } }
    }
    if (err instanceof ZodError) {
      return { ok: false, error: { code: 'INVALID', message: err.issues[0]?.message ?? 'Invalid input' } }
    }
    console.error(`[ipc] ${channel} failed:`, err)
    return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong' } }
  }
}

/** The single channel → {schema, handler} map consumed by ipcMain AND the companion HTTP API. */
export function buildChannelTable(services: Services, version: string): ChannelTable {
  const table: ChannelTable = new Map()
  function handle<K extends IpcChannel>(
    channel: K,
    schema: ZodType | null,
    fn: (req: IpcContract[K]['req']) => IpcContract[K]['res'] | Promise<IpcContract[K]['res']>
  ): void {
    table.set(channel, { schema, fn: fn as (req: unknown) => unknown })
  }

  handle('app:getInfo', null, () => ({
    version,
    platform: process.platform,
    zone: DateTime.local().zoneName ?? 'UTC',
    plaintextSecrets: secretsStoredAsPlainText()
  }))
  handle('app:installUpdate', null, () => services.updater.installNow())
  handle('app:checkForUpdates', null, () => services.updater.checkNow())
  handle('app:copyText', s.copyTextSchema, (req) => {
    clipboard.writeText(req.text)
  })
  handle('app:readClipboard', null, () => ({ text: clipboard.readText() }))

  handle('settings:getAll', null, () => {
    const all = services.settings.getAll()
    // on Linux the XDG autostart file is the source of truth for this toggle
    return { ...all, launchOnStartup: services.kiosk.getLaunchOnStartup(all.launchOnStartup) }
  })
  handle('settings:set', s.settingsPatchSchema, (req) => {
    const result = services.settings.set(req.patch)
    if (req.patch.launchOnStartup !== undefined) services.kiosk.setLaunchOnStartup(req.patch.launchOnStartup)
    if (req.patch.companion !== undefined) services.companion.applySettings()
    return result
  })

  handle('people:list', null, () => services.people.list())
  handle('people:create', s.personCreateSchema, (req) => services.people.create(req))
  handle('people:update', s.personUpdateSchema, (req) => services.people.update(req))
  handle('people:delete', s.idSchema, (req) => {
    services.people.remove(req.id)
    services.avatars.remove(req.id) // no orphaned avatar files behind a tombstone
  })
  handle('people:setAvatar', s.avatarSetSchema, (req) => {
    if (!services.people.exists(req.personId)) throw notFound('Person')
    const bytes = decodeBase64Image(req.data)
    services.avatars.set(req.personId, bytes)
    return services.people.markAvatar(req.personId, true)
  })
  handle('people:removeAvatar', s.idSchema, (req) => {
    if (!services.people.exists(req.id)) throw notFound('Person')
    services.avatars.remove(req.id)
    return services.people.markAvatar(req.id, false)
  })

  handle('calendars:list', null, () => services.calendars.list())
  handle('calendars:create', s.calendarCreateSchema, (req) => services.calendars.create(req))
  handle('calendars:update', s.calendarUpdateSchema, (req) => services.calendars.update(req))
  handle('calendars:delete', s.idSchema, (req) => services.calendars.remove(req.id))

  handle('events:getOccurrences', s.occurrenceQuerySchema, (req) => services.events.getOccurrences(req))
  handle('events:get', s.idSchema, (req) => services.events.getEvent(req.id))
  handle('events:create', s.eventCreateSchema, (req) => services.events.create(req))
  handle('events:update', s.eventUpdateSchema, (req) => services.events.update(req))
  handle('events:delete', s.eventDeleteSchema, (req) => services.events.remove(req))

  handle('google:getStatus', null, () => ({
    configured: services.googleAuth.isConfigured(),
    notice: services.googleAuth.getNotice(),
    accounts: services.googleAuth.listAccounts()
  }))
  handle('google:setCredentials', s.googleCredentialsSchema, (req) =>
    services.googleAuth.setCredentials(req.clientId, req.clientSecret)
  )
  handle('google:connect', null, async () => {
    const result = await services.googleAuth.connect()
    services.syncManager.syncNow()
    return result
  })
  handle('google:disconnect', s.accountIdSchema, (req) => services.googleAuth.disconnect(req.accountId))
  handle('google:listRemoteCalendars', s.accountIdSchema, (req) =>
    services.googleSync.listRemoteCalendars(req.accountId)
  )
  handle('google:setCalendarSelected', s.googleCalendarSelectSchema, (req) => {
    services.googleSync.setCalendarSelected(req)
    if (req.selected) services.syncManager.syncNow()
  })

  handle('ics:add', s.icsAddSchema, (req) => {
    const row = services.icsSync.addFeed(req)
    services.syncManager.syncNow()
    return {
      id: row.id,
      provider: row.provider,
      name: row.name,
      color: row.color,
      readOnly: row.readOnly,
      visible: row.visible,
      personId: row.personId
    }
  })

  handle('caldav:getStatus', null, () => ({ accounts: services.caldavAuth.listAccounts() }))
  handle('caldav:connect', s.caldavConnectSchema, async (req) => {
    const result = await services.caldavAuth.connect(req)
    services.syncManager.syncNow()
    return result
  })
  handle('caldav:disconnect', s.accountIdSchema, (req) => services.caldavAuth.disconnect(req.accountId))
  handle('caldav:listRemoteCalendars', s.accountIdSchema, (req) =>
    services.caldavSync.listRemoteCalendars(req.accountId)
  )
  handle('caldav:setCalendarSelected', s.caldavCalendarSelectSchema, (req) => {
    services.caldavSync.setCalendarSelected(req)
    if (req.selected) services.syncManager.syncNow()
  })
  handle('caldav:setCalendarPerson', s.caldavCalendarPersonSchema, (req) =>
    services.calendars.setCalendarPerson(req.calendarId, req.personId)
  )
  handle('sync:now', null, () => services.syncManager.syncNow())
  handle('sync:getStatus', null, () => services.syncManager.getStatus())

  handle('chores:list', null, () => services.chores.list())
  handle('chores:create', s.choreCreateSchema, (req) => services.chores.create(req))
  handle('chores:update', s.choreUpdateSchema, (req) => services.chores.update(req))
  handle('chores:delete', s.idSchema, (req) => services.chores.remove(req.id))
  handle('chores:getDay', s.choreDaySchema, (req) => services.chores.getDay(req.date))
  handle('chores:streaks', s.choreDaySchema, (req) => services.chores.streaks(req.date))
  handle('chores:getTasks', s.choreDaySchema, (req) => services.chores.getTasks(req.date))
  handle('chores:complete', s.choreCheckSchema, (req) => services.chores.complete(req.choreId, req.date, req.personId))
  handle('chores:uncomplete', s.choreCheckSchema, (req) => services.chores.uncomplete(req.choreId, req.date, req.personId))

  handle('stars:balances', null, () => services.chores.balances())

  handle('rewards:list', s.rewardListSchema, (req) => services.rewards.list(req.includeInactive))
  handle('rewards:create', s.rewardCreateSchema, (req) => services.rewards.create(req))
  handle('rewards:update', s.rewardUpdateSchema, (req) => services.rewards.update(req))
  handle('rewards:delete', s.idSchema, (req) => services.rewards.remove(req.id))
  handle('rewards:redeem', s.redeemSchema, (req) => services.rewards.redeem(req.rewardId, req.personId))
  handle('rewards:redemptions', null, () => services.rewards.pendingRedemptions())
  handle('rewards:grant', s.grantSchema, (req) => services.rewards.grant(req.redemptionId))
  handle('rewards:history', s.rewardHistorySchema, (req) => services.rewards.history(req.limit))

  handle('events:dueReminders', null, () => services.eventReminders.due())
  handle('events:countdowns', null, () => services.countdowns.list())
  handle('calendars:addUsHolidays', null, () => services.holidays.subscribe())
  handle('events:ackReminder', s.eventReminderAckSchema, (req) => services.eventReminders.ack(req))

  handle('messages:list', null, () => services.messages.list())
  handle('messages:create', s.messageCreateSchema, (req) => services.messages.create(req))
  handle('messages:due', null, () => services.messages.due())
  handle('messages:dismiss', s.idSchema, (req) => services.messages.dismiss(req.id))
  handle('messages:delete', s.idSchema, (req) => services.messages.remove(req.id))

  handle('reminders:list', null, () => services.reminders.list())
  handle('reminders:create', s.reminderCreateSchema, (req) => services.reminders.create(req))
  handle('reminders:update', s.reminderUpdateSchema, (req) => services.reminders.update(req))
  handle('reminders:delete', s.idSchema, (req) => services.reminders.remove(req.id))
  handle('reminders:due', s.reminderDueSchema, (req) => services.reminders.due(req.lookbackMinutes))
  handle('reminders:upcoming', s.reminderUpcomingSchema, (req) => services.reminders.upcoming(req.days))
  handle('reminders:ack', s.reminderAckSchema, (req) => services.reminders.ack(req))

  handle('assistant:ask', s.assistantAskSchema, (req) => services.assistant.ask(req))

  handle('lists:getAll', null, () => services.lists.getAll())
  handle('lists:create', s.listCreateSchema, (req) => services.lists.create(req))
  handle('lists:update', s.listUpdateSchema, (req) => services.lists.update(req))
  handle('lists:delete', s.idSchema, (req) => services.lists.remove(req.id))
  handle('listItems:add', s.listItemAddSchema, (req) => services.lists.addItem(req.listId, req.text))
  handle('listItems:toggle', s.idSchema, (req) => services.lists.toggleItem(req.id))
  handle('listItems:delete', s.idSchema, (req) => services.lists.removeItem(req.id))
  handle('listItems:clearChecked', s.listIdSchema, (req) => services.lists.clearChecked(req.listId))

  handle('meals:getRange', s.mealsRangeSchema, (req) => services.meals.getRange(req.start, req.end))
  handle('meals:set', s.mealSetSchema, (req) => services.meals.set(req.date, req.slot, req))
  handle('meals:move', s.mealMoveSchema, (req) => services.meals.move(req.id, req.date, req.slot))
  handle('meals:addIngredients', s.mealAddIngredientsSchema, (req) => services.meals.addIngredients(req.mealSlotId, req.listId))

  handle('recipes:list', null, () => services.meals.listRecipes())
  handle('recipes:create', s.recipeCreateSchema, (req) => services.meals.createRecipe(req))
  handle('recipes:update', s.recipeUpdateSchema, (req) => services.meals.updateRecipe(req))
  handle('recipes:delete', s.idSchema, (req) => services.meals.removeRecipe(req.id))

  handle('groceries:getState', null, () => services.groceries.getState())
  handle('pantry:add', s.pantryAddSchema, (req) =>
    services.groceries.pantryAdd({ ...req, source: 'manual' })
  )
  handle('pantry:update', s.pantryUpdateSchema, (req) => services.groceries.pantryUpdate(req))
  handle('pantry:adjust', s.pantryAdjustSchema, (req) => services.groceries.pantryAdjust(req.id, req.delta))
  handle('pantry:remove', s.idSchema, (req) => services.groceries.pantryRemove(req.id))
  handle('shopping:add', s.shoppingAddSchema, (req) => services.groceries.shoppingAdd(req))
  handle('shopping:update', s.shoppingUpdateSchema, (req) => services.groceries.shoppingUpdate(req))
  handle('shopping:toggle', s.idSchema, (req) => services.groceries.shoppingToggle(req.id))
  handle('shopping:remove', s.idSchema, (req) => services.groceries.shoppingRemove(req.id))
  handle('shopping:clearChecked', null, () => services.groceries.shoppingClearChecked())
  handle('shopping:addLowStock', null, () => services.groceries.shoppingAddLowStock())
  handle('groceries:scanReceipt', s.scanReceiptSchema, async (req) => {
    const bytes = decodeReceiptImage(req.data)
    return services.receipts.scan(bytes)
  })
  handle('groceries:applyReceipt', s.applyReceiptSchema, (req) => services.groceries.applyReceipt(req.scanId, req.items))
  handle('groceries:listReceipts', null, () => services.groceries.listReceipts())
  handle('groceries:receiptDetail', s.scanIdSchema, (req) => services.receipts.getScanDetail(req.scanId))
  handle('groceries:receiptImage', s.scanIdSchema, (req) => ({ dataUrl: services.receipts.getImageDataUrl(req.scanId) }))
  handle('groceries:openFrys', s.openFrysSchema, (req) => {
    const base = services.settings.getAll().groceries.storeBaseUrl
    const url = req.query ? frysSearchUrl(base, req.query) : frysSearchUrl(base, '')
    void shell.openExternal(url)
    return { url }
  })
  handle('groceries:copyList', s.copyListSchema, (req) => {
    const base = services.settings.getAll().groceries.storeBaseUrl
    const lines: FrysLine[] = services.groceries
      .getState()
      .shopping.filter((i) => !i.checked)
      .map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit }))
    const text = req.format === 'csv' ? frysCsv(base, lines) : frysTextList(lines)
    clipboard.writeText(text)
    return { text }
  })

  handle('rss:getFeed', s.rssFeedSchema, (req) => services.rss.getFeed(req.feedId))

  handle('birdnet:getDetections', s.birdnetUrlSchema, (req) => services.birdnet.getDetections(req.url))

  handle('camera:list', null, () => services.camera.list())
  handle('camera:status', null, () => services.camera.status())
  handle('camera:add', s.cameraAddSchema, (req) => services.camera.add(req.name, req.url))
  handle('camera:remove', s.cameraIdSchema, (req) => services.camera.remove(req.cameraId))
  handle('camera:start', s.cameraIdSchema, (req) => services.camera.start(req.cameraId))
  handle('camera:stop', s.cameraSessionSchema, (req) => services.camera.stop(req.sessionId))
  handle('unifi:getStatus', null, () => services.unifi.getStatus())
  handle('unifi:connect', s.unifiConnectSchema, (req) => services.unifi.connect(req))
  handle('unifi:disconnect', null, () => services.unifi.disconnect())
  handle('unifi:listCameras', null, () => services.unifi.listCameras())
  handle('unifi:importCamera', s.unifiImportSchema, (req) => services.unifi.importCamera(req.unifiCameraId))
  handle('unifi:recentMotion', s.unifiRecentMotionSchema, (req) => services.unifi.recentMotion(req))
  handle('webdav:getStatus', null, () => services.webdav.getStatus())
  handle('webdav:connect', s.webdavConnectSchema, async (req) => {
    await services.webdav.connect(req)
    services.syncManager.syncNow()
  })
  handle('webdav:disconnect', null, () => services.webdav.disconnect())
  handle('webdav:syncNow', null, async () => ({ changed: await services.webdav.pull() }))
  handle('immich:getStatus', null, () => services.immich.getStatus())
  handle('immich:connect', s.immichConnectSchema, async (req) => {
    await services.immich.connect(req)
    services.syncManager.syncNow()
  })
  handle('immich:disconnect', null, () => services.immich.disconnect())
  handle('immich:syncNow', null, async () => ({ changed: await services.immich.pull() }))
  handle('ai:getStatus', null, () => services.ai.getStatus())
  handle('recipes:list', null, () => services.recipeLibrary.list())
  handle('recipes:importUrl', s.recipeImportSchema, (req) => services.recipeLibrary.importUrl(req.url))
  handle('recipes:delete', s.idSchema, (req) => services.recipeLibrary.remove(req.id))
  handle('aiScan:getPending', null, () => {
    const raw = services.settings.getRaw('aiScan.pending')
    try {
      return (raw ? JSON.parse(raw) : []) as { drafts: AiEventDraft[]; source: string }[]
    } catch {
      return []
    }
  })
  handle('aiScan:clear', null, () => services.settings.setRaw('aiScan.pending', '[]'))
  handle('aiScan:removeDraft', s.aiScanRemoveSchema, (req) => {
    const raw = services.settings.getRaw('aiScan.pending')
    try {
      const pending = (raw ? JSON.parse(raw) : []) as { drafts: unknown[]; source: string }[]
      const batch = pending[req.batch]
      if (batch) {
        batch.drafts.splice(req.index, 1)
        const cleaned = pending.filter((b) => b.drafts.length > 0)
        services.settings.setRaw('aiScan.pending', JSON.stringify(cleaned))
      }
    } catch {
      services.settings.setRaw('aiScan.pending', '[]')
    }
  })
  handle('ai:setConfig', s.aiConfigSchema, (req) => services.ai.setConfig(req))
  handle('ai:clearConfig', null, () => services.ai.clearConfig())
  handle('ai:importEvents', s.aiImportSchema, async (req) => ({
    drafts: await services.ai.importEvents(req)
  }))
  handle('backup:exportToFile', null, async () => {
    const file = services.backup.exportBackup()
    const path = `openskylight-backup-${DateTime.now().toFormat('yyyyMMdd-HHmm')}.json`
    const result = await dialog.showSaveDialog({
      title: 'Save backup',
      defaultPath: path,
      filters: [{ name: 'OpenSkyLight backup', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) throw new AppError('CANCELLED', 'Export cancelled')
    writeFileSync(result.filePath, JSON.stringify(file, null, 2))
    return { path: result.filePath }
  })
  handle('backup:restoreFromFile', null, async () => {
    const result = await dialog.showOpenDialog({
      title: 'Choose a backup to restore',
      filters: [{ name: 'OpenSkyLight backup', extensions: ['json'] }],
      properties: ['openFile']
    })
    if (result.canceled || result.filePaths.length === 0) throw new AppError('CANCELLED', 'Restore cancelled')
    const raw = JSON.parse(readFileSync(result.filePaths[0], 'utf8'))
    const counts = services.backup.restoreBackup(raw)
    broadcast('push:dataChanged', { domain: 'events' })
    broadcast('push:dataChanged', { domain: 'people' })
    broadcast('push:dataChanged', { domain: 'chores' })
    broadcast('push:dataChanged', { domain: 'calendars' })
    broadcast('push:dataChanged', { domain: 'settings' })
    return counts
  })
  handle('backup:uploadNow', null, async () => {
    const file = services.backup.exportBackup()
    const fileName = `openskylight-backup-${DateTime.now().toFormat('yyyyMMdd-HHmm')}.json`
    await services.webdav.uploadFile(fileName, Buffer.from(JSON.stringify(file)))
    return { fileName }
  })
  handle('backup:listRemote', null, async () => {
    const files = await services.webdav.listBackups()
    return files.sort((a, b) => b.name.localeCompare(a.name)).slice(0, 30)
  })
  handle('backup:restoreFromRemote', s.backupRestoreSchema, async (req) => {
    const bytes = await services.webdav.downloadBackup(req.name)
    const raw = JSON.parse(bytes.toString('utf8'))
    const counts = services.backup.restoreBackup(raw)
    broadcast('push:dataChanged', { domain: 'events' })
    broadcast('push:dataChanged', { domain: 'people' })
    broadcast('push:dataChanged', { domain: 'chores' })
    broadcast('push:dataChanged', { domain: 'calendars' })
    broadcast('push:dataChanged', { domain: 'settings' })
    return counts
  })
  handle('backup:getStatus', null, () => services.backup.autoStatus())
  handle('wallnote:get', null, () => {
    const raw = services.settings.getRaw('wallnote.v1')
    if (!raw) return { text: '', updatedAt: null }
    try {
      return JSON.parse(raw) as { text: string; updatedAt: string }
    } catch {
      return { text: '', updatedAt: null }
    }
  })
  handle('wallnote:set', s.wallnoteSetSchema, (req) => {
    const updatedAt = new Date().toISOString()
    services.settings.setRaw('wallnote.v1', JSON.stringify({ text: req.text, updatedAt }))
    broadcast('push:wallnoteChanged', { text: req.text, updatedAt })
    return { text: req.text, updatedAt }
  })
  handle('doorbell:getStatus', null, () => services.doorbell.getStatus())
  handle('doorbell:setCamera', s.doorbellCameraSchema, (req) => {
    // if the chosen camera came from UniFi Protect, remember its native id for snapshots
    let unifiId: string | null | undefined = undefined
    if (req.cameraId) {
      const raw = services.settings.getRaw('unifi.imports.v1')
      try {
        const map = raw ? (JSON.parse(raw) as Record<string, string>) : {}
        unifiId = Object.entries(map).find(([, localId]) => localId === req.cameraId)?.[0] ?? null
      } catch {
        unifiId = null
      }
    } else {
      unifiId = null
    }
    return services.doorbell.setCamera(req.cameraId, unifiId)
  })
  handle('doorbell:rotateToken', null, () => services.doorbell.rotateToken())

  handle('weather:get', null, () => services.weather.get())
  handle('weather:searchCity', s.citySearchSchema, (req) => services.weather.searchCity(req.query))

  handle('screensaver:pickFolder', null, () => services.kiosk.pickFolder())
  handle('screensaver:listMedia', null, () => services.kiosk.listMedia())
  handle('screensaver:listAlbums', null, () => services.kiosk.listAlbums())
  handle('screensaver:setCaption', s.screensaverCaptionSchema, (req) => services.kiosk.setCaption(req))
  handle('kiosk:previewScreensaver', null, () => services.kiosk.previewScreensaver())
  handle('kiosk:reportIdle', s.idleReportSchema, (req) => services.kiosk.reportIdle(req.seconds))
  handle('kiosk:activity', null, () => services.kiosk.reportActivity())

  handle('companion:getStatus', null, () => services.companion.getStatus())
  handle('companion:issueToken', null, () => services.companion.issueToken())
  handle('companion:pairCode', null, () => services.companion.issuePairCode())
  handle('companion:unpairAll', null, () => services.companion.unpairAll())

  handle('auth:getStatus', null, () => ({
    pinSet: services.auth.pinSet(),
    unlocked: services.auth.isUnlocked()
  }))
  handle('auth:verifyPin', s.pinVerifySchema, (req) => ({ valid: services.auth.verifyPin(req.pin) }))
  handle('auth:setPin', s.pinSetSchema, (req) => services.auth.setPin(req.pin))
  handle('auth:lock', null, () => services.auth.lock())

  return table
}
