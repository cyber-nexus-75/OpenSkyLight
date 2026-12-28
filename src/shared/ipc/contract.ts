import type {
  AiEventDraft,
  AiRecipeDraft,
  AssistantAskInput,
  AssistantReply,
  AppSettings,
  AvatarSetInput,
  CalendarCreateInput,
  CalendarDto,
  CalendarUpdateInput,
  CountdownDto,
  ChoreCreateInput,
  ChoreDto,
  ChoreUpdateInput,
  DayChoreDto,
  DueEventReminderDto,
  DueReminderDto,
  EventCreateInput,
  EventDeleteInput,
  EventDto,
  EventReminderAckInput,
  EventUpdateInput,
  GroceriesStateDto,
  ListDto,
  ListItemDto,
  ListKind,
  MessageCreateInput,
  MessageDto,
  StreakDto,
  UpdateCheckDto,
  UpdateInstallDto,
  MealSlotDto,
  MealSlotKind,
  OccurrenceDto,
  PantryItemDto,
  RecipeCreateInput,
  ScreensaverItemDto,
  RecipeDto,
  RecipeUpdateInput,
  PersonCreateInput,
  PersonDto,
  PersonUpdateInput,
  ReceiptScanDto,
  ReceiptScanResultDto,
  RedemptionDto,
  ReminderAckInput,
  ReminderCreateInput,
  ReminderDto,
  ReminderUpdateInput,
  RewardCreateInput,
  RewardDto,
  RewardUpdateInput,
  ShoppingItemDto,
  StarBalanceDto,
  StoreCreateInput,
  StoreDto,
  StoreUpdateInput,
  TaskItemDto
} from '../types'
import type { ParsedReceipt } from '../groceries/receiptParse'

/**
 * The single source of truth for renderer <-> main communication.
 * Every operation appears here once; main registers a zod-validated handler per
 * channel and the renderer gets a fully typed `ipcInvoke`.
 */
export type IpcContract = {
  'app:getInfo': {
    req: void
    /** plaintextSecrets: Linux without a keyring — secrets are stored unencrypted. */
    res: { version: string; platform: string; zone: string; plaintextSecrets: boolean }
  }
  'app:installUpdate': { req: void; res: UpdateInstallDto }
  'app:checkForUpdates': { req: void; res: UpdateCheckDto }
  /**
   * The wall's clipboard, through main. The display is a touchscreen with no
   * physical keyboard: a copy is a tap on a button, and a paste is a key on the
   * on-screen keyboard, so both go where the OS clipboard already lives instead
   * of depending on what the sandboxed renderer is allowed to reach.
   */
  'app:copyText': { req: { text: string }; res: void }
  'app:readClipboard': { req: void; res: { text: string } }

  'settings:getAll': { req: void; res: AppSettings }
  'settings:set': { req: { patch: Partial<AppSettings> }; res: AppSettings }

  'people:list': { req: void; res: PersonDto[] }
  'people:create': { req: PersonCreateInput; res: PersonDto }
  'people:update': { req: PersonUpdateInput; res: PersonDto }
  'people:delete': { req: { id: string }; res: void }
  'people:setAvatar': { req: AvatarSetInput; res: PersonDto }
  'people:removeAvatar': { req: { id: string }; res: PersonDto }

  'calendars:list': { req: void; res: CalendarDto[] }
  'calendars:create': { req: CalendarCreateInput; res: CalendarDto }
  'calendars:update': { req: CalendarUpdateInput; res: CalendarDto }
  'calendars:delete': { req: { id: string }; res: void }
  'calendars:addUsHolidays': { req: void; res: { calendarId: string; created: number; skipped: number } }

  'events:getOccurrences': { req: { start: string; end: string }; res: OccurrenceDto[] }
  'events:get': { req: { id: string }; res: EventDto | null }
  'events:create': { req: EventCreateInput; res: EventDto }
  'events:update': { req: EventUpdateInput; res: void }
  'events:delete': { req: EventDeleteInput; res: void }
  'events:dueReminders': { req: void; res: DueEventReminderDto[] }
  'events:countdowns': { req: void; res: CountdownDto[] }
  'events:ackReminder': { req: EventReminderAckInput; res: void }


  'ics:add': { req: { url: string; name: string; color: string }; res: CalendarDto }
  'caldav:getStatus': {
    req: void
    res: {
      accounts: {
        id: string
        baseUrl: string
        username: string
        displayName: string | null
        error: string | null
      }[]
    }
  }
  'caldav:connect': {
    req: { baseUrl: string; username: string; password: string }
    res: { accountId: string; displayName: string | null }
  }
  'caldav:disconnect': { req: { accountId: string }; res: void }
  'caldav:listRemoteCalendars': {
    req: { accountId: string }
    res: {
      url: string
      name: string
      color: string
      readOnly: boolean
      selected: boolean
      personId: string | null
    }[]
  }
  'caldav:setCalendarSelected': {
    req: {
      accountId: string
      calendarUrl: string
      name: string
      color: string
      readOnly: boolean
      selected: boolean
      /** per-person mapping: null = shared family calendar */
      personId: string | null
    }
    res: void
  }
  'caldav:setCalendarPerson': { req: { calendarId: string; personId: string | null }; res: CalendarDto }

  'chores:list': { req: void; res: ChoreDto[] }
  'chores:create': { req: ChoreCreateInput; res: ChoreDto }
  'chores:update': { req: ChoreUpdateInput; res: ChoreDto }
  'chores:delete': { req: { id: string }; res: void }
  'chores:getDay': { req: { date: string }; res: DayChoreDto[] }
  'chores:getTasks': { req: { date: string }; res: TaskItemDto[] }
  'chores:streaks': { req: { date: string }; res: StreakDto[] }
  'chores:complete': {
    req: { choreId: string; date: string; /** claimer for up-for-grabs; the assignee for multi-assign */ personId?: string }
    res: { balance: number }
  }
  'chores:uncomplete': { req: { choreId: string; date: string; personId?: string }; res: { balance: number } }

  'stars:balances': { req: void; res: StarBalanceDto[] }

  'lists:getAll': { req: void; res: ListDto[] }
  'lists:create': { req: { name: string; color: string; kind: ListKind }; res: ListDto }
  'lists:update': { req: { id: string; name?: string; color?: string }; res: ListDto }
  'lists:delete': { req: { id: string }; res: void }
  'listItems:add': { req: { listId: string; text: string }; res: ListItemDto }
  'listItems:toggle': { req: { id: string }; res: void }
  'listItems:delete': { req: { id: string }; res: void }
  'listItems:clearChecked': { req: { listId: string }; res: void }

  'meals:getRange': { req: { start: string; end: string }; res: MealSlotDto[] }
  'meals:set': {
    req: {
      date: string
      slot: MealSlotKind
      text: string | null
      recipeId?: string | null
      personIds?: string[]
    }
    res: void
  }
  /** drag-and-drop: move a meal to another day/slot (swaps if occupied) */
  'meals:move': { req: { id: string; date: string; slot: MealSlotKind }; res: void }
  /** append a linked recipe's ingredients to the shopping list, pantry items excluded */
  'meals:addIngredients': { req: { mealSlotId: string }; res: { added: number; skipped: number } }

  'recipes:list': { req: void; res: RecipeDto[] }
  'recipes:create': { req: RecipeCreateInput; res: RecipeDto }
  'recipes:update': { req: RecipeUpdateInput; res: RecipeDto }
  'recipes:importUrl': { req: { url: string }; res: RecipeDto }
  'recipes:delete': { req: { id: string }; res: void }
  /** household star rating, 0–5 */
  'recipes:rate': { req: { id: string; rating: number }; res: RecipeDto }
  /** set the recipe photo (base64 PNG/JPEG/WebP); stored under the wall's recipe-images dir */
  'recipes:setImage': { req: { id: string; data: string }; res: RecipeDto }
  /** extract a recipe draft from pasted text and/or photo/PDF attachments (AI); review before create */
  'recipes:importAi': { req: { text: string; images: string[] }; res: AiRecipeDraft }

  'groceries:getState': { req: void; res: GroceriesStateDto }
  'pantry:add': {
    req: { name: string; quantity?: number; unit?: string | null; minQuantity?: number; category?: string | null }
    res: PantryItemDto
  }
  'pantry:update': {
    req: { id: string; name?: string; quantity?: number; unit?: string | null; minQuantity?: number; category?: string | null }
    res: PantryItemDto
  }
  /** relative quantity change (voice: "used 2 eggs"); floored at 0 */
  'pantry:adjust': { req: { id: string; delta: number }; res: PantryItemDto }
  /**
   * Cook-mode "used this ingredient": match the pantry row by normalized name,
   * deduct one, and add it to the shopping list when it drops to/below its
   * minimum — one main-side transaction, where the renderer used to compose
   * the same steps as a non-atomic saga.
   */
  'pantry:consumeIngredient': {
    req: { name: string; recipeTitle?: string }
    res: { consumed: boolean; item: PantryItemDto | null; addedToShopping: boolean }
  }
  'pantry:remove': { req: { id: string }; res: void }
  'shopping:add': { req: { name: string; quantity?: number; unit?: string | null; note?: string | null }; res: ShoppingItemDto }
  'shopping:update': { req: { id: string; name?: string; quantity?: number; note?: string | null }; res: ShoppingItemDto }
  'shopping:toggle': { req: { id: string }; res: void }
  'shopping:remove': { req: { id: string }; res: void }
  'shopping:clearChecked': { req: void; res: void }
  /** push every low-stock pantry item onto the shopping list */
  'shopping:addLowStock': { req: void; res: { added: number } }
  /** assign a shopping line to a store/aisle; remembered for that ingredient at that store */
  'shopping:setAisle': { req: { id: string; storeId: string | null; aisleId: string | null }; res: ShoppingItemDto }
  'stores:list': { req: void; res: StoreDto[] }
  'stores:create': { req: StoreCreateInput; res: StoreDto }
  'stores:update': { req: StoreUpdateInput; res: StoreDto }
  'stores:remove': { req: { id: string }; res: void }
  /** OCR a receipt photo (base64 PNG/JPEG); items are NOT applied until groceries:applyReceipt */
  'groceries:scanReceipt': { req: { data: string }; res: ReceiptScanResultDto }
  /** confirm (possibly edited) parsed receipt items into the pantry */
  'groceries:applyReceipt': {
    req: { scanId: string; items: { name: string; quantity: number; unit?: string | null }[] }
    res: { updated: number }
  }
  'groceries:listReceipts': { req: void; res: ReceiptScanDto[] }
  'groceries:receiptDetail': {
    req: { scanId: string }
    res: { scan: ReceiptScanDto; rawText: string; parsed: ParsedReceipt }
  }
  'groceries:receiptImage': { req: { scanId: string }; res: { dataUrl: string | null } }
  /** open the store's product search (or store home when query is empty) in the system browser */
  'groceries:openFrys': { req: { query?: string }; res: { url: string } }
  /** build the order export (text or CSV) from unchecked shopping items and put it on the clipboard */
  'groceries:copyList': { req: { format: 'text' | 'csv' }; res: { text: string } }

  /** `includeInactive` is the parent's catalogue: a paused reward still lists. */
  'rewards:list': { req: { includeInactive?: boolean }; res: RewardDto[] }
  'rewards:create': { req: RewardCreateInput; res: RewardDto }
  'rewards:update': { req: RewardUpdateInput; res: RewardDto }
  'rewards:delete': { req: { id: string }; res: void }
  'rewards:redeem': { req: { rewardId: string; personId: string }; res: RedemptionDto }
  'rewards:redemptions': { req: void; res: RedemptionDto[] }
  'rewards:grant': { req: { redemptionId: string }; res: void }
  /** Every redemption, newest first — the page's history, not just the queue. */
  'rewards:history': { req: { limit?: number }; res: RedemptionDto[] }

  'reminders:list': { req: void; res: ReminderDto[] }
  'messages:list': { req: void; res: MessageDto[] }
  'messages:create': { req: MessageCreateInput; res: MessageDto }
  'messages:due': { req: void; res: MessageDto[] }
  'messages:dismiss': { req: { id: string }; res: void }
  'messages:delete': { req: { id: string }; res: void }

  'reminders:create': { req: ReminderCreateInput; res: ReminderDto }
  'reminders:update': { req: ReminderUpdateInput; res: ReminderDto }
  'reminders:delete': { req: { id: string }; res: void }
  /** Occurrences that have come due and nobody has answered yet. */
  'reminders:due': { req: { lookbackMinutes?: number }; res: DueReminderDto[] }
  /** The next occurrences in the week ahead, soonest first. */
  'reminders:upcoming': { req: { days?: number }; res: DueReminderDto[] }
  'reminders:ack': { req: ReminderAckInput; res: void }

  /** Ask the family assistant. It answers and proposes actions; it writes nothing. */
  'assistant:ask': { req: AssistantAskInput; res: AssistantReply }

  'camera:list': { req: void; res: { id: string; name: string; needsUrl?: boolean }[] }
  /** The last thing ffmpeg said about a camera that failed, so a tile can say it. */
  'camera:status': { req: void; res: { cameraId: string; message: string; at: string }[] }
  'camera:add': { req: { name: string; url: string }; res: { id: string; name: string } }
  'camera:remove': { req: { cameraId: string }; res: void }
  /** Start (or join) the stream; returns the playable URL and a per-viewer session id. */
  'camera:start': { req: { cameraId: string }; res: { wsUrl: string; sessionId: string } }
  /** Stop must present the session id from start — stale stops can't kill newer streams. */
  'camera:stop': { req: { sessionId: string }; res: void }
  'unifi:getStatus': { req: void; res: { configured: boolean; host: string | null } }
  'unifi:connect': { req: { host: string; apiKey: string }; res: { host: string } }
  'unifi:disconnect': { req: void; res: void }
  'unifi:listCameras': {
    req: void
    res: { id: string; name: string; model: string; online: boolean; imported: boolean }[]
  }
  'unifi:importCamera': { req: { unifiCameraId: string }; res: { cameraId: string } }
  /** Recent Protect events mapped to local cameras, newest first — the auto camera tile polls this. */
  'unifi:recentMotion': {
    req: { withinMinutes?: number }
    res: {
      configured: boolean
      events: { cameraId: string; unifiCameraId: string; type: string; at: string }[]
    }
  }

  'rss:getFeed': {
    req: { feedId: string }
    res: {
      feedId: string
      label: string
      items: { title: string; link: string | null; publishedAt: string | null }[]
      fetchedAt: string
    }
  }

  'birdnet:getDetections': {
    req: { url: string }
    res: {
      /** normalized origin the tile should persist */
      url: string
      label: string
      detections: {
        id: number
        commonName: string
        scientificName: string
        confidence: number
        timestamp: string
        /** osl-bird:// proxy URL for the species photo */
        image: string
      }[]
      fetchedAt: string
    }
  }

  'weather:get': {
    req: void
    res: {
      temperature: number
      code: number
      isDay: boolean
      unit: 'f' | 'c'
      label: string
      daily: { date: string; code: number; high: number; low: number; precipProb: number | null }[]
      fetchedAt: string
    } | null
  }
  'weather:searchCity': { req: { query: string }; res: { label: string; lat: number; lon: number }[] }

  'screensaver:pickFolder': { req: void; res: { folder: string | null } }
  'screensaver:listMedia': { req: void; res: ScreensaverItemDto[] }
  'screensaver:listAlbums': { req: void; res: string[] }
  'screensaver:setCaption': { req: { name: string; caption: string }; res: void }
  'screensaver:savePhoto': { req: { data: string; caption?: string }; res: { name: string } }
  'webdav:getStatus': {
    req: void
    res: { configured: boolean; url: string | null; username: string | null; lastSyncedAt: string | null; cachedCount: number; lastError: string | null }
  }
  'webdav:connect': { req: { url: string; username: string; password: string }; res: void }
  'webdav:disconnect': { req: void; res: void }
  'webdav:syncNow': { req: void; res: { changed: number } }
  'immich:getStatus': {
    req: void
    res: { configured: boolean; url: string | null; lastSyncedAt: string | null; cachedCount: number; lastError: string | null }
  }
  'immich:connect': { req: { url: string; apiKey: string }; res: void }
  'immich:disconnect': { req: void; res: void }
  'immich:syncNow': { req: void; res: { changed: number } }
  'ai:getStatus': { req: void; res: { configured: boolean; endpointUrl: string | null; model: string | null } }
  'ai:setConfig': { req: { endpointUrl: string; model: string; apiKey: string }; res: void }
  'ai:clearConfig': { req: void; res: void }
  'backup:exportToFile': { req: void; res: { path: string } }
  'backup:restoreFromFile': { req: void; res: { counts: Record<string, number> } }
  'backup:uploadNow': { req: void; res: { fileName: string } }
  'backup:listRemote': { req: void; res: { name: string; etag: string; size: number }[] }
  'backup:restoreFromRemote': { req: { name: string }; res: { counts: Record<string, number> } }
  'wallnote:get': { req: void; res: { text: string; updatedAt: string | null } }
  'wallnote:set': { req: { text: string }; res: { text: string; updatedAt: string } }
  'backup:getStatus': {
    req: void
    res: { lastAutoBackupAt: string | null; lastAutoBackupError: string | null }
  }
  'doorbell:getStatus': {
    req: void
    res: { webhookToken: string | null; webhookUrl: string | null; cameraId: string | null }
  }
  /** The URL is only knowable when a token is minted: after a restart the
   * stored artifact is a hash, so both fields come back null until Rotate. */
  'doorbell:setCamera': {
    req: { cameraId: string | null }
    res: { webhookToken: string | null; webhookUrl: string | null }
  }
  'doorbell:rotateToken': { req: void; res: { webhookToken: string; webhookUrl: string } }
  'aiScan:getPending': {
    req: void
    res: { drafts: AiEventDraft[]; source: string }[]
  }
  'aiScan:clear': { req: void; res: void }
  'aiScan:removeDraft': { req: { batch: number; index: number }; res: void }
  'ai:importEvents': {
    req: { text: string; images: string[]; tz: string }
    res: { drafts: AiEventDraft[] }
  }
  /**
   * Commit one AI draft to a calendar. The draft→event conversion is the
   * shared pure function draftToEventInput; when `source` names a pending-queue
   * batch, the draft is also removed from the queue — the two steps the
   * renderer used to chain itself.
   */
  'ai:commitDraft': {
    req: { calendarId: string; draft: AiEventDraft; tz: string; source?: { batch: number; index: number } }
    res: EventDto
  }
  'kiosk:previewScreensaver': { req: void; res: void }
  /** Web-kiosk clients report their own idle time so the screensaver works without OS power APIs. */
  'kiosk:reportIdle': { req: { seconds: number }; res: void }
  /** Renderer-reported user activity (throttled); drives idle detection on Linux. */
  'kiosk:activity': { req: void; res: void }

  'companion:getStatus': {
    req: void
    res: { running: boolean; port: number; urls: string[]; pairedCount: number; lastError: string | null }
  }
  /** Mints a fresh pairing token (parent-gated); the token only ever lives in the URL fragment. */
  'companion:issueToken': { req: void; res: { url: string } }
  /** Six digits a computer types to pair, minted at the wall. */
  'companion:pairCode': { req: void; res: { code: string; expiresAt: string; urls: string[] } }
  'companion:unpairAll': { req: void; res: void }

  'auth:getStatus': { req: void; res: { pinSet: boolean; unlocked: boolean } }
  'auth:verifyPin': { req: { pin: string }; res: { valid: boolean } }
  'auth:setPin': { req: { pin: string | null }; res: void }
  'auth:lock': { req: void; res: void }

  'sync:now': { req: void; res: void }
  'sync:getStatus': {
    req: void
    res: {
      state: 'idle' | 'syncing' | 'error'
      lastError: string | null
      calendars: {
        id: string
        name: string
        provider: string
        lastSyncedAt: string | null
        syncError: string | null
      }[]
    }
  }
}

export type IpcChannel = keyof IpcContract
export type IpcReq<K extends IpcChannel> = IpcContract[K]['req']
export type IpcRes<K extends IpcChannel> = IpcContract[K]['res']

/** Envelope used for every invoke result so errors cross the bridge cleanly. */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } }
