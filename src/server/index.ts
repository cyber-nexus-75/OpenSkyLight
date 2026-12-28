import { mkdirSync, readFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join, resolve } from 'node:path'
import { DateTime } from 'luxon'
import { openDatabase } from '../main/db/client'
import { createSettingsService } from '../main/services/settingsService'
import { createPeopleService } from '../main/services/peopleService'
import { createAvatarService } from '../main/services/avatarService'
import { createCalendarService } from '../main/services/calendarService'
import { createEventService } from '../main/services/eventService'
import { buildChannelTable, dispatch, type Services } from '../main/ipc/router'
import { broadcast } from '../main/ipc/bus'
import { createCompanionTokens } from '../main/companion/companionTokens'
import { createCompanionServer } from '../main/companion/companionServer'
import { pickLanAddresses } from '../main/companion/lanAddress'
import { createWeatherService } from '../main/services/weatherService'
import { createAmbientService } from '../main/services/ambientService'
import { createAuthService } from '../main/services/authService'
import { createChoresService } from '../main/services/choresService'
import { createRewardsService } from '../main/services/rewardsService'
import { createRemindersService } from '../main/services/remindersService'
import { createEventRemindersService } from '../main/services/eventRemindersService'
import { createCountdownService } from '../main/services/countdownService'
import { createMessagesService } from '../main/services/messagesService'
import { createHolidayService } from '../main/services/holidayService'
import { createAssistantService } from '../main/services/assistantService'
import { createListsService } from '../main/services/listsService'
import { createMealsService } from '../main/services/mealsService'
import { createKiosk } from '../main/kiosk/kiosk'
import { createUpdater } from '../main/updater'
import { createRssService } from '../main/services/rssService'
import { createCameraService } from '../main/services/cameraService'
import { createUnifiService, decryptSecret, fetchSnapshot } from '../main/services/unifiService'
import { createWebdavService } from '../main/services/webdavService'
import { createImmichService } from '../main/services/immichService'
import { createAiService } from '../main/services/aiService'
import { createDoorbellService } from '../main/services/doorbellService'
import { createBackupService } from '../main/services/backupService'
import { createAiScanService } from '../main/services/aiScanService'
import { createRecipeService } from '../main/services/recipeService'
import { createGroceriesService } from '../main/services/groceriesService'
import { createReceiptService } from '../main/services/receiptService'
import { createWallnoteService } from '../main/services/wallnoteService'
import { AppError } from '../main/services/errors'
import { createBirdNetService } from '../main/services/birdnetService'
import { createCalDavAuth } from '../main/sync/caldavAuth'
import { createCalDavSync } from '../main/sync/caldavSync'
import { createOutboxWorker } from '../main/sync/outboxWorker'
import { createIcsSync } from '../main/sync/icsSync'
import { createSyncManager } from '../main/sync/scheduler'
import { createWebServer } from './webServer'
import { getProtocolHandler } from './electronStub'

/**
 * OpenSkyLight server mode: the whole app (database, sync, services) runs
 * headless on a server and any device on the network opens the web app in a
 * browser — no Electron, no local install on the display device.
 *
 *   node out/server/index.js            # after npm run build
 *
 * Env: OSL_DATA_DIR (default ./data), OSL_PORT (8080), OSL_HOST (0.0.0.0),
 *      OSL_SERVER_TOKEN (optional LAN access token).
 */

function readPkgVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as { version?: string }
    return pkg.version ?? '0.0.0-server'
  } catch {
    return '0.0.0-server'
  }
}

const dataDir = resolve(process.env.OSL_DATA_DIR ?? join(process.cwd(), 'data'))
const version = process.env.OSL_VERSION ?? readPkgVersion()
process.env.OSL_USER_DATA = dataDir
process.env.OSL_VERSION = version
mkdirSync(dataDir, { recursive: true })

const port = Number(process.env.OSL_PORT ?? 8080)
const host = process.env.OSL_HOST ?? '0.0.0.0'
const token = process.env.OSL_SERVER_TOKEN?.trim() || undefined

const { db, sqlite } = openDatabase(join(dataDir, 'openskylight.db'))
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
const avatars = createAvatarService({ rootDir: dataDir })
const webdavService = createWebdavService({
  settings,
  cacheDir: join(dataDir, 'screensaver-cache')
})
const immichService = createImmichService({
  settings,
  cacheDir: join(dataDir, 'screensaver-cache-immich')
})
const aiService = createAiService({ settings })
const aiScanService = createAiScanService({
  settings,
  ai: aiService,
  webdav: webdavService,
  // the queue itself lives in the aiScan module; this is the notification
  onDrafts: (drafts, source) => {
    broadcast('push:aiDrafts', { count: drafts.length, source })
  }
})
const doorbellService = createDoorbellService({
  settings,
  port: () => companion.boundPort() ?? settings.getAll().companion.port
})
const groceriesService = createGroceriesService(db)
const receiptService = createReceiptService({ rootDir: dataDir, db })
const recipeLibrary = createRecipeService(db, { imagesDir: join(dataDir, 'recipe-images') })
const kiosk = createKiosk({
  settings,
  broadcast,
  avatars,
  webdavCacheDir: join(dataDir, 'screensaver-cache'),
  immichCacheDir: join(dataDir, 'screensaver-cache-immich'),
  recipeImagesDir: join(dataDir, 'recipe-images')
})
const updater = createUpdater({ broadcast, settings })
const cameraService = createCameraService(settings, { noServer: true, pathPrefix: '/camera-ws' })
const unifiService = createUnifiService({
  settings,
  addCamera: (name, url) => cameraService.add(name, url).id,
  hasCamera: (cameraId) => cameraService.list().some((c) => c.id === cameraId)
})
const choresService = createChoresService(db, deviceTz)
const listsService = createListsService(db)
const peopleService = createPeopleService(db)
const eventService = createEventService(db)
const calendarService = createCalendarService(db)
const mealsService = createMealsService(db)
const rewardsService = createRewardsService(db, choresService)
const remindersService = createRemindersService(db, deviceTz)
const eventRemindersService = createEventRemindersService({ db, events: eventService, settings })
const countdownService = createCountdownService({ db, events: eventService, settings, deviceTz })
const messagesService = createMessagesService(db)
const holidayService = createHolidayService({ db, calendarService, eventService, deviceTz })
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

const weatherService = createWeatherService(settings)

let channelTable: ReturnType<typeof buildChannelTable>
const ambientService = createAmbientService({
  deviceTz,
  weather: weatherService,
  events: eventService,
  calendars: calendarService,
  people: peopleService,
  chores: choresService,
  countdowns: countdownService,
  photoDirs: {
    webdav: join(dataDir, 'screensaver-cache'),
    immich: join(dataDir, 'screensaver-cache-immich')
  }
})
const companion = createCompanionServer({
  settings,
  tokens: createCompanionTokens(settings),
  dispatch: (channel, payload) => dispatch(services, channelTable, channel, payload, { gate: 'none' }),
  version,
  staticRoot: join(__dirname, '../companion'),
  avatarBytes: (personId) => avatars.get(personId),
  recipeImageBytes: (recipeId) => recipeLibrary.imageBytes(recipeId),
  uploadPhoto: (fileName, bytes) => webdavService.upload(fileName, bytes),
  scanReceipt: (bytes) => receiptService.scan(bytes),
  setAvatar: async (personId, bytes) => {
    const result = await dispatch(services, channelTable, 'people:setAvatar', { personId, data: bytes.toString('base64') }, { gate: 'none' })
    if (!result.ok) throw new AppError(result.error.code, result.error.message)
  },
  acceptDoorbellRing: (token) => doorbellService.acceptRing(token),
  verifyDoorbellToken: (token) => doorbellService.verifyToken(token),
  ambient: () => ambientService.get(),
  ambientPhotoBytes: (source, name) => ambientService.photoBytes(source, name),
  onDoorbellRing: () => {
    broadcast('push:doorbellRing', { at: new Date().toISOString() })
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
  recipeLibrary,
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
  receipts: receiptService,
  aiScan: aiScanService,
  wallnote: createWallnoteService({ settings, broadcast })
}
channelTable = buildChannelTable(services, version)

const server = createWebServer({
  version,
  staticRoot: join(__dirname, '../renderer'),
  dispatch: (channel, payload) => dispatch(services, channelTable, channel, payload, { gate: 'pin' }),
  protocolHandler: getProtocolHandler,
  handleUpgrade: (req, socket, head) => cameraService.handleUpgrade(req, socket, head),
  token,
  onListen: (bound) => {
    const lan = pickLanAddresses().map((ip) => `http://${ip}:${bound}/`)
    console.log(`[server] OpenSkyLight web app listening on ${host}:${bound}`)
    for (const u of lan) console.log(`[server] open on a device: ${u}${token ? ' (then /api/login?t=<OSL_SERVER_TOKEN>)' : ''}`)
    if (token) console.log('[server] LAN token auth is ON (OSL_SERVER_TOKEN)')
  }
})

async function main(): Promise<void> {
  await server.listen(port, host)
  syncManager.start()
  kiosk.start()
  updater.start()
  companion.applySettings()
}

function shutdown(): void {
  cameraService.shutdown()
  companion.shutdown()
  server.close()
  syncManager.stop()
  kiosk.stop()
}

process.on('SIGTERM', () => {
  shutdown()
  process.exit(0)
})
process.on('SIGINT', () => {
  shutdown()
  process.exit(0)
})

main().catch((err) => {
  console.error('[server] failed to start:', err)
  process.exit(1)
})
