import type { ZodType } from 'zod'
import type { IpcChannel } from './contract'
import * as s from './schemas'

/**
 * The domain the renderer should refetch when a channel mutates data. One union,
 * shared by main (which broadcasts it) and the surfaces (which invalidate
 * against it) — the two used to keep separate copies and drift.
 *
 * The runtime array is the source; the type derives from it, so a domain added
 * to the union exists at runtime for the restore broadcast to enumerate.
 * What each domain refetches is declared once in ./domainKeys (DOMAIN_KEYS).
 */
export const MUTATION_DOMAINS = [
  'events',
  'people',
  'calendars',
  'settings',
  'lists',
  'meals',
  'recipes',
  'chores',
  'groceries',
  'reminders',
  'messages',
  'cameras'
] as const
export type MutationDomain = (typeof MUTATION_DOMAINS)[number]

/**
 * Everything a transport or client must know about one channel, declared once.
 * The gate set, the mutation-domain map and the companion policy all derive
 * from these entries — they used to be hand-maintained lists that drifted
 * (recipes:list was registered twice; push events were missing from their
 * type; a phone recipe edit left the wall's recipe list stale).
 *
 * Defaults are deliberate and preserve current behavior exactly:
 * - parentGated absent = false: the channel needs no parent credential.
 * - domain absent: read-only channel, no change broadcast.
 * - companion absent = allowed. The house asked for default-allow — a phone is
 *   easier than a wall for typing a CalDAV password, and pairing is minted from
 *   a QR behind the kiosk's PIN, so a phone holding a token is already the
 *   credential. Only what cannot work without someone standing at the wall is
 *   declared `companion: false`.
 */
export interface ChannelMeta {
  /** zod schema the transport validates the request with, or null for no input. */
  schema: ZodType | null
  /** true when dispatch must assert the parent credential (the PIN) first. */
  parentGated?: boolean
  /** the domain a mutation broadcasts for the renderer to refetch. */
  domain?: MutationDomain
  /** false when the companion HTTP API must refuse the channel. */
  companion?: false
}

/**
 * The channel metadata, keyed by contract channel. `Record<IpcChannel, …>`
 * makes the key set agree with IpcContract at compile time: a channel added to
 * the contract without an entry here — or an entry without a contract channel —
 * is a type error, not a silent drift.
 */
export const CHANNELS: Record<IpcChannel, ChannelMeta> = {
  'app:getInfo': { schema: null },
  'app:installUpdate': { schema: null, companion: false },
  'app:checkForUpdates': { schema: null },
  'app:copyText': { schema: s.copyTextSchema, companion: false },
  'app:readClipboard': { schema: null, companion: false },
  'settings:getAll': { schema: null },
  'settings:set': { schema: s.settingsPatchSchema, parentGated: true, domain: 'settings' },
  'people:list': { schema: null },
  'people:create': { schema: s.personCreateSchema, parentGated: true, domain: 'people' },
  'people:update': { schema: s.personUpdateSchema, parentGated: true, domain: 'people' },
  'people:delete': { schema: s.idSchema, parentGated: true, domain: 'people' },
  'people:setAvatar': { schema: s.avatarSetSchema, parentGated: true, domain: 'people' },
  'people:removeAvatar': { schema: s.idSchema, parentGated: true, domain: 'people' },
  'calendars:list': { schema: null },
  'calendars:create': { schema: s.calendarCreateSchema, parentGated: true, domain: 'calendars' },
  'calendars:update': { schema: s.calendarUpdateSchema, parentGated: true, domain: 'calendars' },
  'calendars:delete': { schema: s.idSchema, parentGated: true, domain: 'calendars' },
  'calendars:addUsHolidays': { schema: null, parentGated: true, domain: 'calendars' },
  'events:getOccurrences': { schema: s.occurrenceQuerySchema },
  'events:get': { schema: s.idSchema },
  'events:create': { schema: s.eventCreateSchema, domain: 'events' },
  'events:update': { schema: s.eventUpdateSchema, domain: 'events' },
  'events:delete': { schema: s.eventDeleteSchema, domain: 'events' },
  'events:dueReminders': { schema: null },
  'events:countdowns': { schema: null },
  'events:ackReminder': { schema: s.eventReminderAckSchema, domain: 'events' },
  'ics:add': { schema: s.icsAddSchema, parentGated: true, domain: 'calendars' },
  'caldav:getStatus': { schema: null },
  'caldav:connect': { schema: s.caldavConnectSchema, parentGated: true },
  'caldav:disconnect': { schema: s.accountIdSchema, parentGated: true },
  'caldav:listRemoteCalendars': { schema: s.accountIdSchema },
  'caldav:setCalendarSelected': { schema: s.caldavCalendarSelectSchema, parentGated: true, domain: 'calendars' },
  'caldav:setCalendarPerson': { schema: s.caldavCalendarPersonSchema, parentGated: true, domain: 'calendars' },
  'chores:list': { schema: null },
  'chores:create': { schema: s.choreCreateSchema, parentGated: true, domain: 'chores' },
  'chores:update': { schema: s.choreUpdateSchema, parentGated: true, domain: 'chores' },
  'chores:delete': { schema: s.idSchema, parentGated: true, domain: 'chores' },
  'chores:getDay': { schema: s.choreDaySchema },
  'chores:getTasks': { schema: s.choreDaySchema },
  'chores:streaks': { schema: s.choreDaySchema },
  'chores:complete': { schema: s.choreCheckSchema, domain: 'chores' },
  'chores:uncomplete': { schema: s.choreCheckSchema, domain: 'chores' },
  'stars:balances': { schema: null },
  'lists:getAll': { schema: null },
  'lists:create': { schema: s.listCreateSchema, domain: 'lists' },
  'lists:update': { schema: s.listUpdateSchema, domain: 'lists' },
  'lists:delete': { schema: s.idSchema, domain: 'lists' },
  'listItems:add': { schema: s.listItemAddSchema, domain: 'lists' },
  'listItems:toggle': { schema: s.idSchema, domain: 'lists' },
  'listItems:delete': { schema: s.idSchema, domain: 'lists' },
  'listItems:clearChecked': { schema: s.listIdSchema, domain: 'lists' },
  'meals:getRange': { schema: s.mealsRangeSchema },
  'meals:set': { schema: s.mealSetSchema, domain: 'meals' },
  'meals:move': { schema: s.mealMoveSchema, domain: 'meals' },
  'meals:addIngredients': { schema: s.mealAddIngredientsSchema, domain: 'meals' },
  'recipes:list': { schema: null },
  'recipes:create': { schema: s.recipeCreateSchema, parentGated: true, domain: 'recipes' },
  'recipes:update': { schema: s.recipeUpdateSchema, parentGated: true, domain: 'recipes' },
  'recipes:importUrl': { schema: s.recipeImportSchema, parentGated: true, domain: 'recipes' },
  'recipes:delete': { schema: s.idSchema, parentGated: true, domain: 'recipes' },
  'recipes:rate': { schema: s.recipeRateSchema, parentGated: true, domain: 'recipes' },
  'recipes:setImage': { schema: s.recipeSetImageSchema, parentGated: true, domain: 'recipes' },
  'recipes:importAi': { schema: s.aiRecipeImportSchema, parentGated: true },
  'groceries:getState': { schema: null },
  'pantry:add': { schema: s.pantryAddSchema, domain: 'groceries' },
  'pantry:update': { schema: s.pantryUpdateSchema, domain: 'groceries' },
  'pantry:adjust': { schema: s.pantryAdjustSchema, domain: 'groceries' },
  'pantry:consumeIngredient': { schema: s.pantryConsumeSchema, domain: 'groceries' },
  'pantry:remove': { schema: s.idSchema, domain: 'groceries' },
  'shopping:add': { schema: s.shoppingAddSchema, domain: 'groceries' },
  'shopping:update': { schema: s.shoppingUpdateSchema, domain: 'groceries' },
  'shopping:toggle': { schema: s.idSchema, domain: 'groceries' },
  'shopping:remove': { schema: s.idSchema, domain: 'groceries' },
  'shopping:clearChecked': { schema: null, domain: 'groceries' },
  'shopping:addLowStock': { schema: null, domain: 'groceries' },
  'shopping:setAisle': { schema: s.shoppingSetAisleSchema, domain: 'groceries' },
  'stores:list': { schema: null },
  'stores:create': { schema: s.storeCreateSchema, parentGated: true, domain: 'groceries' },
  'stores:update': { schema: s.storeUpdateSchema, parentGated: true, domain: 'groceries' },
  'stores:remove': { schema: s.idSchema, parentGated: true, domain: 'groceries' },
  'groceries:scanReceipt': { schema: s.scanReceiptSchema, domain: 'groceries' },
  'groceries:applyReceipt': { schema: s.applyReceiptSchema, domain: 'groceries' },
  'groceries:listReceipts': { schema: null },
  'groceries:receiptDetail': { schema: s.scanIdSchema },
  'groceries:receiptImage': { schema: s.scanIdSchema },
  'groceries:openFrys': { schema: s.openFrysSchema },
  'groceries:copyList': { schema: s.copyListSchema },
  'rewards:list': { schema: s.rewardListSchema },
  'rewards:create': { schema: s.rewardCreateSchema, parentGated: true, domain: 'chores' },
  'rewards:update': { schema: s.rewardUpdateSchema, parentGated: true, domain: 'chores' },
  'rewards:delete': { schema: s.idSchema, parentGated: true, domain: 'chores' },
  'rewards:redeem': { schema: s.redeemSchema, domain: 'chores' },
  'rewards:redemptions': { schema: null },
  'rewards:grant': { schema: s.grantSchema, parentGated: true, domain: 'chores' },
  'rewards:history': { schema: s.rewardHistorySchema },
  'reminders:list': { schema: null },
  'messages:list': { schema: null },
  'messages:create': { schema: s.messageCreateSchema, domain: 'messages' },
  'messages:due': { schema: null },
  'messages:dismiss': { schema: s.idSchema, domain: 'messages' },
  'messages:delete': { schema: s.idSchema, domain: 'messages' },
  'reminders:create': { schema: s.reminderCreateSchema, parentGated: true, domain: 'reminders' },
  'reminders:update': { schema: s.reminderUpdateSchema, parentGated: true, domain: 'reminders' },
  'reminders:delete': { schema: s.idSchema, parentGated: true, domain: 'reminders' },
  'reminders:due': { schema: s.reminderDueSchema },
  'reminders:upcoming': { schema: s.reminderUpcomingSchema },
  'reminders:ack': { schema: s.reminderAckSchema, domain: 'reminders' },
  'assistant:ask': { schema: s.assistantAskSchema },
  'camera:list': { schema: null },
  'camera:status': { schema: null },
  'camera:add': { schema: s.cameraAddSchema, parentGated: true, domain: 'cameras' },
  'camera:remove': { schema: s.cameraIdSchema, parentGated: true, domain: 'cameras' },
  'camera:start': { schema: s.cameraIdSchema },
  'camera:stop': { schema: s.cameraSessionSchema },
  'unifi:getStatus': { schema: null },
  'unifi:connect': { schema: s.unifiConnectSchema, parentGated: true },
  'unifi:disconnect': { schema: null, parentGated: true },
  'unifi:listCameras': { schema: null },
  'unifi:importCamera': { schema: s.unifiImportSchema, parentGated: true, domain: 'cameras' },
  'unifi:recentMotion': { schema: s.unifiRecentMotionSchema },
  'rss:getFeed': { schema: s.rssFeedSchema },
  'birdnet:getDetections': { schema: s.birdnetUrlSchema },
  'weather:get': { schema: null },
  'weather:searchCity': { schema: s.citySearchSchema },
  'screensaver:pickFolder': { schema: null, parentGated: true, companion: false },
  'screensaver:listMedia': { schema: null },
  'screensaver:listAlbums': { schema: null },
  'screensaver:setCaption': { schema: s.screensaverCaptionSchema, parentGated: true },
  'screensaver:savePhoto': { schema: s.screensaverSavePhotoSchema, parentGated: true },
  'webdav:getStatus': { schema: null },
  'webdav:connect': { schema: s.webdavConnectSchema, parentGated: true },
  'webdav:disconnect': { schema: null, parentGated: true },
  'webdav:syncNow': { schema: null },
  'immich:getStatus': { schema: null },
  'immich:connect': { schema: s.immichConnectSchema, parentGated: true },
  'immich:disconnect': { schema: null, parentGated: true },
  'immich:syncNow': { schema: null },
  'ai:getStatus': { schema: null },
  'ai:setConfig': { schema: s.aiConfigSchema, parentGated: true },
  'ai:clearConfig': { schema: null, parentGated: true },
  'backup:exportToFile': { schema: null, companion: false },
  'backup:restoreFromFile': { schema: null, parentGated: true, companion: false },
  'backup:uploadNow': { schema: null },
  'backup:listRemote': { schema: null },
  'backup:restoreFromRemote': { schema: s.backupRestoreSchema, parentGated: true },
  'wallnote:get': { schema: null },
  'wallnote:set': { schema: s.wallnoteSetSchema },
  'backup:getStatus': { schema: null },
  'doorbell:getStatus': { schema: null },
  'doorbell:setCamera': { schema: s.doorbellCameraSchema, parentGated: true, domain: 'cameras' },
  'doorbell:rotateToken': { schema: null, parentGated: true },
  'aiScan:getPending': { schema: null },
  'aiScan:clear': { schema: null },
  'aiScan:removeDraft': { schema: s.aiScanRemoveSchema },
  'ai:importEvents': { schema: s.aiImportSchema, domain: 'events' },
  'ai:commitDraft': { schema: s.aiCommitDraftSchema, domain: 'events' },
  'kiosk:previewScreensaver': { schema: null },
  'kiosk:reportIdle': { schema: s.idleReportSchema },
  'kiosk:activity': { schema: null },
  'companion:getStatus': { schema: null },
  'companion:issueToken': { schema: null, parentGated: true },
  'companion:pairCode': { schema: null, parentGated: true, companion: false },
  'companion:unpairAll': { schema: null, parentGated: true },
  'auth:getStatus': { schema: null },
  'auth:verifyPin': { schema: s.pinVerifySchema },
  'auth:setPin': { schema: s.pinSetSchema, parentGated: true },
  'auth:lock': { schema: null },
  'sync:now': { schema: null },
  'sync:getStatus': { schema: null }
}

/**
 * Channel prefixes the transports allow through, derived from the CHANNELS
 * key set — the same compile-time tie `Record<IpcChannel, ChannelMeta>`
 * gives the metadata. A domain added to the contract cannot be reachable
 * through a stale hand-maintained prefix list (and a prefix with no channel
 * cannot linger). The trailing colon keeps `startsWith` exact: 'ai:' never
 * matches 'aiScan:'.
 */
export const ALLOWED_CHANNEL_PREFIXES: readonly string[] = [
  ...new Set((Object.keys(CHANNELS) as IpcChannel[]).map((channel) => `${channel.split(':')[0]}:`))
]
