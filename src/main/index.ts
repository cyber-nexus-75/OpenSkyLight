import { app, BrowserWindow, protocol } from 'electron'
import { join } from 'path'
import { hostname } from 'os'
import { DateTime } from 'luxon'
import { openDatabase } from './db/client'
import { createSettingsService } from './services/settingsService'
import { createPeopleService } from './services/peopleService'
import { createAvatarService } from './services/avatarService'
import { createCalendarService } from './services/calendarService'
import { createEventService } from './services/eventService'
import { buildChannelTable, dispatch, type ChannelTable, type Services } from './ipc/router'
import { registerIpcHandlers } from './ipc/electronIpc'
import { addBroadcastSink, broadcast } from './ipc/bus'
import { OSL_SCHEMES } from '@shared/webBridgeUrls'
import { createCompanionTokens } from './companion/companionTokens'
import { createCompanionServer } from './companion/companionServer'
import { createMainWindow } from './window'
import { createWeatherService } from './services/weatherService'
import { createAmbientService } from './services/ambientService'
import { AppError } from './services/errors'
import { createAuthService } from './services/authService'
import { createChoresService } from './services/choresService'
import { createRewardsService } from './services/rewardsService'
import { createRemindersService } from './services/remindersService'
import { createEventRemindersService } from './services/eventRemindersService'
import { createCountdownService } from './services/countdownService'
import { createMessagesService } from './services/messagesService'
import { createHolidayService } from './services/holidayService'
import { createAssistantService } from './services/assistantService'
import { createListsService } from './services/listsService'
import { createMealsService } from './services/mealsService'
import { createRecipeService } from './services/recipeService'
import { createKiosk } from './kiosk/kiosk'
import { createUpdater } from './updater'
import { createRssService } from './services/rssService'
import { createCameraService } from './services/cameraService'
import { createUnifiService, decryptSecret, fetchSnapshot } from './services/unifiService'
import { createWebdavService } from './services/webdavService'
import { createImmichService } from './services/immichService'
import { createAiService } from './services/aiService'
import { importIntegrations } from './services/integrationImport'
import { createDoorbellService } from './services/doorbellService'
import { createBackupService } from './services/backupService'
import { createAiScanService } from './services/aiScanService'
import { createBirdNetService } from './services/birdnetService'
import { createCalDavAuth } from './sync/caldavAuth'
import { createCalDavSync } from './sync/caldavSync'
import { createOutboxWorker } from './sync/outboxWorker'
import { createIcsSync } from './sync/icsSync'
import { createSyncManager } from './sync/scheduler'
import { createGroceriesService } from './services/groceriesService'
import { createReceiptService } from './services/receiptService'

// Test harnesses point this at a temp dir so smoke runs never touch real data
if (process.env.OSL_USER_DATA) {
  app.setPath('userData', process.env.OSL_USER_DATA)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  // A custom scheme must be declared privileged BEFORE app ready, or the renderer
// refuses to load it: the photo, bird and avatar <img> tags fail and the avatar
// silently falls back to initials. The list lives in shared/webBridgeUrls so the
// browser rewrite and this registration cannot drift.
protocol.registerSchemesAsPrivileged(
  OSL_SCHEMES.map((scheme) => ({
    scheme,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  }))
)

app.whenReady().then(() => {
    addBroadcastSink((channel, payload) => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.send(channel, payload)
    })
    const { db, sqlite } = openDatabase(join(app.getPath('userData'), 'openskylight.db'))
    const deviceTz = (): string => DateTime.local().zoneName ?? 'UTC'

    const settings = createSettingsService(db)
    const backupService = createBackupService({
      sqlite,
      getAllSettings: () => settings.getAll() as unknown as Record<string, unknown>,
      getRaw: (key) => settings.getRaw(key),
      setRaw: (key, value) => settings.setRaw(key, value),
      wall: () => hostname(),
      applySettings: (patch) => settings.apply(patch)
    })
    const avatars = createAvatarService({ rootDir: app.getPath('userData') })
    const webdavService = createWebdavService({
      settings,
      cacheDir: join(app.getPath('userData'), 'screensaver-cache')
    })
    const immichService = createImmichService({
      settings,
      cacheDir: join(app.getPath('userData'), 'screensaver-cache-immich')
    })
    const aiService = createAiService({ settings })
    const aiScanService = createAiScanService({
      settings,
      ai: aiService,
      webdav: webdavService,
      onDrafts: (drafts, source) => {
        // queue for the kiosk review screen; never auto-committed
        const raw = settings.getRaw('aiScan.pending') ?? '[]'
        try {
          const pending = JSON.parse(raw) as { drafts: unknown[]; source: string }[]
          pending.push({ drafts, source })
          settings.setRaw('aiScan.pending', JSON.stringify(pending.slice(-20)))
        } catch {
          settings.setRaw('aiScan.pending', JSON.stringify([{ drafts, source }]))
        }
        broadcast('push:aiDrafts', { count: drafts.length, source })
      }
    })
    const doorbellService = createDoorbellService({
      settings,
      port: () => companion.boundPort() ?? settings.getAll().companion.port
    })
    const kiosk = createKiosk({
      settings,
      broadcast,
      avatars,
      webdavCacheDir: join(app.getPath('userData'), 'screensaver-cache'),
      immichCacheDir: join(app.getPath('userData'), 'screensaver-cache-immich')
    })
    const updater = createUpdater({ broadcast, settings })
    const cameraService = createCameraService(settings)
    const unifiService = createUnifiService({
      settings,
      addCamera: (name, url) => cameraService.add(name, url).id,
      hasCamera: (cameraId) => cameraService.list().some((c) => c.id === cameraId),
      setCameraUrl: (cameraId, url) => cameraService.setUrl(cameraId, url)
    })
    app.on('will-quit', () => cameraService.shutdown())
    const choresService = createChoresService(db, deviceTz)
    const weatherService = createWeatherService(settings)
    const listsService = createListsService(db)
    const caldavAuth = createCalDavAuth({ db, settings })
    const caldavSync = createCalDavSync({ db, auth: caldavAuth, deviceTz })
    const outbox = createOutboxWorker({
      db,
      caldav: caldavSync,
      onConflict: (title) => broadcast('push:syncConflict', { title })
    })
    const icsSync = createIcsSync({ db, deviceTz })
    const syncManager = createSyncManager({
      db,
      caldav: caldavSync,
      webdav: webdavService,
      immich: immichService,
      backup: {
        autoBackup: () => backupService.autoBackup(webdavService.backupStore())
      },
      aiScan: { scanNow: () => aiScanService.scanNow() },
      outbox,
      ics: icsSync,
      settings,
      broadcast
    })

    const groceriesService = createGroceriesService(db)
    const receiptService = createReceiptService({ rootDir: app.getPath('userData'), db })
    const peopleService = createPeopleService(db)
    const eventService = createEventService(db)
    const calendarService = createCalendarService(db)
    const mealsService = createMealsService(db, listsService)
    const rewardsService = createRewardsService(db, choresService)
    const remindersService = createRemindersService(db, deviceTz)
    const messagesService = createMessagesService(db)
    const holidayService = createHolidayService({
      db,
      calendarService,
      eventService,
      deviceTz
    })
    const countdownService = createCountdownService({
      db,
      events: eventService,
      settings,
      deviceTz
    })
    const eventRemindersService = createEventRemindersService({
      db,
      events: eventService,
      settings
    })
    const assistantService = createAssistantService({
      ai: aiService,
      readers: {
        deviceTz,
        today: () => DateTime.now().setZone(deviceTz()).toISODate()!,
        people: () => peopleService.list(),
        occurrences: (start, end) => eventService.getOccurrences({ start, end }),
        choresToday: (date) => choresService.getDay(date),
        balances: () => choresService.balances(),
        meals: (start, end) => mealsService.getRange(start, end),
        lists: () => listsService.getAll(),
        rewards: () => rewardsService.list(),
        reminders: () => remindersService.upcoming(7)
      }
    })

    // companion dispatches through the same channel table built below; the
    // closure resolves after boot, before any HTTP request can arrive
    let channelTable: ChannelTable
    const ambientService = createAmbientService({
      deviceTz,
      weather: weatherService,
      events: eventService,
      calendars: calendarService,
      people: peopleService,
      chores: choresService,
      countdowns: countdownService,
      photoDirs: {
        webdav: join(app.getPath('userData'), 'screensaver-cache'),
        immich: join(app.getPath('userData'), 'screensaver-cache-immich')
      }
    })
    const companion = createCompanionServer({
      settings,
      tokens: createCompanionTokens(settings),
      dispatch: (channel, payload) => dispatch(services, channelTable, channel, payload, { gate: 'none' }),
      version: app.getVersion(),
      staticRoot: join(__dirname, '../companion'),
      avatarBytes: (personId) => avatars.get(personId),
      uploadPhoto: (fileName, bytes) => webdavService.upload(fileName, bytes),
      scanReceipt: (bytes) => receiptService.scan(bytes),
      setAvatar: async (personId, bytes) => {
        // the same validated people:setAvatar pipeline as the RPC route, just
        // with the large-body limit — AppError codes surface to the HTTP layer
        const result = await dispatch(
          services,
          channelTable,
          'people:setAvatar',
          { personId, data: bytes.toString('base64') },
          { gate: 'none' }
        )
        if (!result.ok) throw new AppError(result.error.code, result.error.message)
      },
      acceptDoorbellRing: (token) => doorbellService.acceptRing(token),
      verifyDoorbellToken: (token) => doorbellService.verifyToken(token),
      ambient: () => ambientService.get(),
      ambientPhotoBytes: (source, name) => ambientService.photoBytes(source, name),
      onDoorbellRing: () => {
        broadcast('push:doorbellRing', { at: new Date().toISOString() })
        // snapshot the visitor for Nextcloud (best-effort; never blocks the ring)
        const unifiId = doorbellService.unifiCameraId()
        const unifiHost = settings.getRaw('unifi.host')
        const unifiKeyEnc = settings.getRaw('unifi.apiKeyEnc')
        if (unifiId && unifiHost && unifiKeyEnc) {
          void (async () => {
            try {
              const apiKey = decryptSecret(unifiKeyEnc)
              const bytes = await fetchSnapshot(unifiHost, apiKey, unifiId)
              const stamp = new Date().toISOString().replace(/[:.]/g, '-')
              await webdavService.uploadFile(`visitor-${stamp}.jpg`, bytes, { subfolder: 'doorbell' })
            } catch {
              // snapshot is a bonus, never a failure of the ring itself
            }
          })()
        }
      }
    })
    app.on('will-quit', () => companion.shutdown())

    // Every committed settings change is applied, whoever wrote it — the IPC
    // handler, kiosk pickFolder, or a backup restore all cross the settings
    // module's commit path (ADR-0004). Registered here because kiosk and
    // companion only exist now; settings.apply reads the list at call time.
    settings.onApply((patch) => {
      if (patch.launchOnStartup !== undefined) kiosk.setLaunchOnStartup(patch.launchOnStartup)
      if (patch.companion !== undefined) companion.applySettings()
    })

    const services: Services = {
      settings,
      people: peopleService,
      avatars,
      calendars: calendarService,
      events: eventService,
      caldavAuth,
      caldavSync,
      icsSync,
      syncManager,
      weather: weatherService,
      auth: createAuthService(settings),
      chores: choresService,
      rewards: rewardsService,
      reminders: remindersService,
    eventReminders: eventRemindersService,
    countdowns: countdownService,
    messages: messagesService,
    holidays: holidayService,
      assistant: assistantService,
      lists: listsService,
      meals: mealsService,
      recipeLibrary: createRecipeService(db),
      kiosk,
      updater,
      rss: createRssService(),
      camera: cameraService,
      unifi: unifiService,
      webdav: webdavService,
      immich: immichService,
      ai: aiService,
      doorbell: doorbellService,
      backup: backupService,
      birdnet: createBirdNetService(),
      companion,
      groceries: groceriesService,
      receipts: receiptService
    }
    channelTable = buildChannelTable(services, app.getVersion())
    registerIpcHandlers(services, channelTable)
    createMainWindow()
    syncManager.start()
    kiosk.start()
    updater.start()
    companion.applySettings()

    // root-installed integration credentials (openskylight-admin configure):
    // imported through the same connect paths the settings UI uses, so the
    // secrets are probed and encrypted inside this session
    void importIntegrations({
      settings,
      connectors: {
        caldav: (input) => caldavAuth.connect(input),
        webdav: (input) => webdavService.connect(input),
        immich: (input) => immichService.connect(input),
        ai: (input) => aiService.setConfig(input)
      }
    })
      .then((result) => {
        if (result.imported.length > 0 || result.errors.length > 0) {
          console.log('[main] integration import:', JSON.stringify(result))
        }
      })
      .catch((err: unknown) => console.error('[main] integration import failed:', err))

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  // A wall display should restart its UI if the renderer ever crashes
  app.on('render-process-gone', (_event, _webContents, details) => {
    console.error('[main] renderer gone:', details.reason)
    if (details.reason !== 'clean-exit') {
      for (const win of BrowserWindow.getAllWindows()) win.destroy()
      createMainWindow()
    }
  })

  app.on('window-all-closed', () => {
    app.quit()
  })
}
