import { clipboard, dialog, shell } from 'electron'
import { DateTime } from 'luxon'
import { ZodError } from 'zod'
import type { IpcChannel, IpcContract, IpcResult } from '@shared/ipc/contract'
import { CHANNELS } from '@shared/ipc/channels'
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

interface ChannelEntry {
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
  // The channel's metadata — gate, schema, mutation domain — is declared once in
  // @shared/ipc/channels; the lists that used to be hand-maintained here derive
  // from it, so a transport cannot drift from the contract.
  const meta = CHANNELS[channel]
  try {
    if (opts.gate === 'pin' && meta.parentGated) services.auth.assertUnlocked()
    const req = meta.schema ? meta.schema.parse(payload) : payload
    const data = (await entry.fn(req)) as IpcContract[K]['res']
    if (meta.domain) broadcast('push:dataChanged', { domain: meta.domain })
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

/** The single channel → handler map consumed by ipcMain AND the companion HTTP API. */
export function buildChannelTable(services: Services, version: string): ChannelTable {
  const table: ChannelTable = new Map()
  function handle<K extends IpcChannel>(
    channel: K,
    fn: (req: IpcContract[K]['req']) => IpcContract[K]['res'] | Promise<IpcContract[K]['res']>
  ): void {
    // A duplicate registration used to overwrite silently (recipes:list was
    // registered twice and the winner depended on file order). Now it throws.
    if (table.has(channel)) throw new Error(`duplicate registration for channel '${channel}'`)
    table.set(channel, { fn: fn as (req: unknown) => unknown })
  }

  handle('app:getInfo', () => ({
    version,
    platform: process.platform,
    zone: DateTime.local().zoneName ?? 'UTC',
    plaintextSecrets: secretsStoredAsPlainText()
  }))
  handle('app:installUpdate', () => services.updater.installNow())
  handle('app:checkForUpdates', () => services.updater.checkNow())
  handle('app:copyText', (req) => {
    clipboard.writeText(req.text)
  })
  handle('app:readClipboard', () => ({ text: clipboard.readText() }))

  handle('settings:getAll', () => {
    const all = services.settings.getAll()
    // on Linux the XDG autostart file is the source of truth for this toggle
    return { ...all, launchOnStartup: services.kiosk.getLaunchOnStartup(all.launchOnStartup) }
  })
  handle('settings:set', (req) => {
    const result = services.settings.set(req.patch)
    if (req.patch.launchOnStartup !== undefined) services.kiosk.setLaunchOnStartup(req.patch.launchOnStartup)
    if (req.patch.companion !== undefined) services.companion.applySettings()
    return result
  })

  handle('people:list', () => services.people.list())
  handle('people:create', (req) => services.people.create(req))
  handle('people:update', (req) => services.people.update(req))
  handle('people:delete', (req) => {
    services.people.remove(req.id)
    services.avatars.remove(req.id) // no orphaned avatar files behind a tombstone
  })
  handle('people:setAvatar', (req) => {
    if (!services.people.exists(req.personId)) throw notFound('Person')
    const bytes = decodeBase64Image(req.data)
    services.avatars.set(req.personId, bytes)
    return services.people.markAvatar(req.personId, true)
  })
  handle('people:removeAvatar', (req) => {
    if (!services.people.exists(req.id)) throw notFound('Person')
    services.avatars.remove(req.id)
    return services.people.markAvatar(req.id, false)
  })

  handle('calendars:list', () => services.calendars.list())
  handle('calendars:create', (req) => services.calendars.create(req))
  handle('calendars:update', (req) => services.calendars.update(req))
  handle('calendars:delete', (req) => services.calendars.remove(req.id))

  handle('events:getOccurrences', (req) => services.events.getOccurrences(req))
  handle('events:get', (req) => services.events.getEvent(req.id))
  handle('events:create', (req) => services.events.create(req))
  handle('events:update', (req) => services.events.update(req))
  handle('events:delete', (req) => services.events.remove(req))

  handle('ics:add', (req) => {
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

  handle('caldav:getStatus', () => ({ accounts: services.caldavAuth.listAccounts() }))
  handle('caldav:connect', async (req) => {
    const result = await services.caldavAuth.connect(req)
    services.syncManager.syncNow()
    return result
  })
  handle('caldav:disconnect', (req) => services.caldavAuth.disconnect(req.accountId))
  handle('caldav:listRemoteCalendars', (req) =>
    services.caldavSync.listRemoteCalendars(req.accountId)
  )
  handle('caldav:setCalendarSelected', (req) => {
    services.caldavSync.setCalendarSelected(req)
    if (req.selected) services.syncManager.syncNow()
  })
  handle('caldav:setCalendarPerson', (req) =>
    services.calendars.setCalendarPerson(req.calendarId, req.personId)
  )
  handle('sync:now', () => services.syncManager.syncNow())
  handle('sync:getStatus', () => services.syncManager.getStatus())

  handle('chores:list', () => services.chores.list())
  handle('chores:create', (req) => services.chores.create(req))
  handle('chores:update', (req) => services.chores.update(req))
  handle('chores:delete', (req) => services.chores.remove(req.id))
  handle('chores:getDay', (req) => services.chores.getDay(req.date))
  handle('chores:streaks', (req) => services.chores.streaks(req.date))
  handle('chores:getTasks', (req) => services.chores.getTasks(req.date))
  handle('chores:complete', (req) => services.chores.complete(req.choreId, req.date, req.personId))
  handle('chores:uncomplete', (req) => services.chores.uncomplete(req.choreId, req.date, req.personId))

  handle('stars:balances', () => services.chores.balances())

  handle('rewards:list', (req) => services.rewards.list(req.includeInactive))
  handle('rewards:create', (req) => services.rewards.create(req))
  handle('rewards:update', (req) => services.rewards.update(req))
  handle('rewards:delete', (req) => services.rewards.remove(req.id))
  handle('rewards:redeem', (req) => services.rewards.redeem(req.rewardId, req.personId))
  handle('rewards:redemptions', () => services.rewards.pendingRedemptions())
  handle('rewards:grant', (req) => services.rewards.grant(req.redemptionId))
  handle('rewards:history', (req) => services.rewards.history(req.limit))

  handle('events:dueReminders', () => services.eventReminders.due())
  handle('events:countdowns', () => services.countdowns.list())
  handle('calendars:addUsHolidays', () => services.holidays.subscribe())
  handle('events:ackReminder', (req) => services.eventReminders.ack(req))

  handle('messages:list', () => services.messages.list())
  handle('messages:create', (req) => services.messages.create(req))
  handle('messages:due', () => services.messages.due())
  handle('messages:dismiss', (req) => services.messages.dismiss(req.id))
  handle('messages:delete', (req) => services.messages.remove(req.id))

  handle('reminders:list', () => services.reminders.list())
  handle('reminders:create', (req) => services.reminders.create(req))
  handle('reminders:update', (req) => services.reminders.update(req))
  handle('reminders:delete', (req) => services.reminders.remove(req.id))
  handle('reminders:due', (req) => services.reminders.due(req.lookbackMinutes))
  handle('reminders:upcoming', (req) => services.reminders.upcoming(req.days))
  handle('reminders:ack', (req) => services.reminders.ack(req))

  handle('assistant:ask', (req) => services.assistant.ask(req))

  handle('lists:getAll', () => services.lists.getAll())
  handle('lists:create', (req) => services.lists.create(req))
  handle('lists:update', (req) => services.lists.update(req))
  handle('lists:delete', (req) => services.lists.remove(req.id))
  handle('listItems:add', (req) => services.lists.addItem(req.listId, req.text))
  handle('listItems:toggle', (req) => services.lists.toggleItem(req.id))
  handle('listItems:delete', (req) => services.lists.removeItem(req.id))
  handle('listItems:clearChecked', (req) => services.lists.clearChecked(req.listId))

  handle('meals:getRange', (req) => services.meals.getRange(req.start, req.end))
  handle('meals:set', (req) => services.meals.set(req.date, req.slot, req))
  handle('meals:move', (req) => services.meals.move(req.id, req.date, req.slot))
  handle('meals:addIngredients', (req) => services.meals.addIngredients(req.mealSlotId, req.listId))

  handle('groceries:getState', () => services.groceries.getState())
  handle('pantry:add', (req) =>
    services.groceries.pantryAdd({ ...req, source: 'manual' })
  )
  handle('pantry:update', (req) => services.groceries.pantryUpdate(req))
  handle('pantry:adjust', (req) => services.groceries.pantryAdjust(req.id, req.delta))
  handle('pantry:remove', (req) => services.groceries.pantryRemove(req.id))
  handle('shopping:add', (req) => services.groceries.shoppingAdd(req))
  handle('shopping:update', (req) => services.groceries.shoppingUpdate(req))
  handle('shopping:toggle', (req) => services.groceries.shoppingToggle(req.id))
  handle('shopping:remove', (req) => services.groceries.shoppingRemove(req.id))
  handle('shopping:clearChecked', () => services.groceries.shoppingClearChecked())
  handle('shopping:addLowStock', () => services.groceries.shoppingAddLowStock())
  handle('groceries:scanReceipt', async (req) => {
    const bytes = decodeReceiptImage(req.data)
    return services.receipts.scan(bytes)
  })
  handle('groceries:applyReceipt', (req) => services.groceries.applyReceipt(req.scanId, req.items))
  handle('groceries:listReceipts', () => services.groceries.listReceipts())
  handle('groceries:receiptDetail', (req) => services.receipts.getScanDetail(req.scanId))
  handle('groceries:receiptImage', (req) => ({ dataUrl: services.receipts.getImageDataUrl(req.scanId) }))
  handle('groceries:openFrys', (req) => {
    const base = services.settings.getAll().groceries.storeBaseUrl
    const url = req.query ? frysSearchUrl(base, req.query) : frysSearchUrl(base, '')
    void shell.openExternal(url)
    return { url }
  })
  handle('groceries:copyList', (req) => {
    const base = services.settings.getAll().groceries.storeBaseUrl
    const lines: FrysLine[] = services.groceries
      .getState()
      .shopping.filter((i) => !i.checked)
      .map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit }))
    const text = req.format === 'csv' ? frysCsv(base, lines) : frysTextList(lines)
    clipboard.writeText(text)
    return { text }
  })

  handle('rss:getFeed', (req) => services.rss.getFeed(req.feedId))

  handle('birdnet:getDetections', (req) => services.birdnet.getDetections(req.url))

  handle('camera:list', () => services.camera.list())
  handle('camera:status', () => services.camera.status())
  handle('camera:add', (req) => services.camera.add(req.name, req.url))
  handle('camera:remove', (req) => services.camera.remove(req.cameraId))
  handle('camera:start', (req) => services.camera.start(req.cameraId))
  handle('camera:stop', (req) => services.camera.stop(req.sessionId))
  handle('unifi:getStatus', () => services.unifi.getStatus())
  handle('unifi:connect', (req) => services.unifi.connect(req))
  handle('unifi:disconnect', () => services.unifi.disconnect())
  handle('unifi:listCameras', () => services.unifi.listCameras())
  handle('unifi:importCamera', (req) => services.unifi.importCamera(req.unifiCameraId))
  handle('unifi:recentMotion', (req) => services.unifi.recentMotion(req))
  handle('webdav:getStatus', () => services.webdav.getStatus())
  handle('webdav:connect', async (req) => {
    await services.webdav.connect(req)
    services.syncManager.syncNow()
  })
  handle('webdav:disconnect', () => services.webdav.disconnect())
  handle('webdav:syncNow', async () => ({ changed: await services.webdav.pull() }))
  handle('immich:getStatus', () => services.immich.getStatus())
  handle('immich:connect', async (req) => {
    await services.immich.connect(req)
    services.syncManager.syncNow()
  })
  handle('immich:disconnect', () => services.immich.disconnect())
  handle('immich:syncNow', async () => ({ changed: await services.immich.pull() }))
  handle('ai:getStatus', () => services.ai.getStatus())
  handle('recipes:list', () => services.recipeLibrary.list())
  handle('recipes:create', (req) => services.recipeLibrary.create(req))
  handle('recipes:update', (req) => services.recipeLibrary.update(req))
  handle('recipes:importUrl', (req) => services.recipeLibrary.importUrl(req.url))
  handle('recipes:delete', (req) => services.recipeLibrary.remove(req.id))
  handle('aiScan:getPending', () => {
    const raw = services.settings.getRaw('aiScan.pending')
    try {
      return (raw ? JSON.parse(raw) : []) as { drafts: AiEventDraft[]; source: string }[]
    } catch {
      return []
    }
  })
  handle('aiScan:clear', () => services.settings.setRaw('aiScan.pending', '[]'))
  handle('aiScan:removeDraft', (req) => {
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
  handle('ai:setConfig', (req) => services.ai.setConfig(req))
  handle('ai:clearConfig', () => services.ai.clearConfig())
  handle('ai:importEvents', async (req) => ({
    drafts: await services.ai.importEvents(req)
  }))
  handle('backup:exportToFile', async () => {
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
  handle('backup:restoreFromFile', async () => {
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
  handle('backup:uploadNow', async () => {
    const file = services.backup.exportBackup()
    const fileName = `openskylight-backup-${DateTime.now().toFormat('yyyyMMdd-HHmm')}.json`
    await services.webdav.uploadFile(fileName, Buffer.from(JSON.stringify(file)))
    return { fileName }
  })
  handle('backup:listRemote', async () => {
    const files = await services.webdav.listBackups()
    return files.sort((a, b) => b.name.localeCompare(a.name)).slice(0, 30)
  })
  handle('backup:restoreFromRemote', async (req) => {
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
  handle('backup:getStatus', () => services.backup.autoStatus())
  handle('wallnote:get', () => {
    const raw = services.settings.getRaw('wallnote.v1')
    if (!raw) return { text: '', updatedAt: null }
    try {
      return JSON.parse(raw) as { text: string; updatedAt: string }
    } catch {
      return { text: '', updatedAt: null }
    }
  })
  handle('wallnote:set', (req) => {
    const updatedAt = new Date().toISOString()
    services.settings.setRaw('wallnote.v1', JSON.stringify({ text: req.text, updatedAt }))
    broadcast('push:wallnoteChanged', { text: req.text, updatedAt })
    return { text: req.text, updatedAt }
  })
  handle('doorbell:getStatus', () => services.doorbell.getStatus())
  handle('doorbell:setCamera', (req) => {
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
  handle('doorbell:rotateToken', () => services.doorbell.rotateToken())

  handle('weather:get', () => services.weather.get())
  handle('weather:searchCity', (req) => services.weather.searchCity(req.query))

  handle('screensaver:pickFolder', () => services.kiosk.pickFolder())
  handle('screensaver:listMedia', () => services.kiosk.listMedia())
  handle('screensaver:listAlbums', () => services.kiosk.listAlbums())
  handle('screensaver:setCaption', (req) => services.kiosk.setCaption(req))
  handle('kiosk:previewScreensaver', () => services.kiosk.previewScreensaver())
  handle('kiosk:reportIdle', (req) => services.kiosk.reportIdle(req.seconds))
  handle('kiosk:activity', () => services.kiosk.reportActivity())

  handle('companion:getStatus', () => services.companion.getStatus())
  handle('companion:issueToken', () => services.companion.issueToken())
  handle('companion:pairCode', () => services.companion.issuePairCode())
  handle('companion:unpairAll', () => services.companion.unpairAll())

  handle('auth:getStatus', () => ({
    pinSet: services.auth.pinSet(),
    unlocked: services.auth.isUnlocked()
  }))
  handle('auth:verifyPin', (req) => ({ valid: services.auth.verifyPin(req.pin) }))
  handle('auth:setPin', (req) => services.auth.setPin(req.pin))
  handle('auth:lock', () => services.auth.lock())

  return table
}
