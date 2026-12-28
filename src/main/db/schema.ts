import { sqliteTable, text, integer, real, blob, index, uniqueIndex, primaryKey } from 'drizzle-orm/sqlite-core'

/** All timestamps are UTC ISO-8601 strings; calendar dates are YYYY-MM-DD; booleans are 0/1 ints. */

export const people = sqliteTable('people', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  role: text('role', { enum: ['parent', 'child'] }).notNull().default('child'),
  avatarPath: text('avatar_path'),
  /** birthday as MM-DD (year unknown for in-laws etc.); null = not set */
  birthday: text('birthday'),
  /** birth year for age display; null = hide age */
  birthYear: integer('birth_year'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at')
})

export const caldavAccounts = sqliteTable('caldav_accounts', {
  id: text('id').primaryKey(),
  /** server base URL, e.g. https://cloud.example.com/remote.php/dav/ */
  baseUrl: text('base_url').notNull(),
  username: text('username').notNull(),
  /** DPAPI/safeStorage-encrypted app password */
  passwordEnc: blob('password_enc', { mode: 'buffer' }),
  displayName: text('display_name'),
  connectedAt: text('connected_at'),
  lastError: text('last_error')
})

export const calendars = sqliteTable('calendars', {
  id: text('id').primaryKey(),
  // 'google' rows may still exist in databases migrated from older versions;
  // no code reads or writes them since the Google backend was removed
  provider: text('provider', { enum: ['local', 'ics', 'caldav'] }).notNull().default('local'),
  caldavAccountId: text('caldav_account_id').references(() => caldavAccounts.id),
  caldavCalendarUrl: text('caldav_calendar_url'),
  /** per-person calendar mapping: events inherit this person's assignment */
  personId: text('person_id').references(() => people.id),
  icsUrl: text('ics_url'),
  name: text('name').notNull(),
  color: text('color').notNull().default('#0091FF'),
  readOnly: integer('read_only', { mode: 'boolean' }).notNull().default(false),
  visible: integer('visible', { mode: 'boolean' }).notNull().default(true),
  syncToken: text('sync_token'),
  icsEtag: text('ics_etag'),
  icsLastModified: text('ics_last_modified'),
  lastSyncedAt: text('last_synced_at'),
  syncError: text('sync_error'),
  deletedAt: text('deleted_at')
})

export const events = sqliteTable(
  'events',
  {
    id: text('id').primaryKey(),
    calendarId: text('calendar_id').notNull().references(() => calendars.id),
    providerEventId: text('provider_event_id'),
    etag: text('etag'),
    icalUid: text('ical_uid'),
    title: text('title').notNull().default(''),
    description: text('description'),
    location: text('location'),
    startAt: text('start_at').notNull(),
    endAt: text('end_at').notNull(),
    tz: text('tz').notNull(),
    allDay: integer('all_day', { mode: 'boolean' }).notNull().default(false),
    rrule: text('rrule'),
    rdates: text('rdates'), // JSON string[]
    exdates: text('exdates'), // JSON string[]
    recurringEventId: text('recurring_event_id'),
    originalStartAt: text('original_start_at'),
    status: text('status', { enum: ['confirmed', 'cancelled'] }).notNull().default('confirmed'),
    dirty: integer('dirty', { mode: 'boolean' }).notNull().default(false),
    deletedAt: text('deleted_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    remoteUpdatedAt: text('remote_updated_at'),
    /** minutes before start; null = family default, -1 = reminders off */
    reminderMinutes: integer('reminder_minutes'),
    /** render this event as a countdown ("9 days until ...") */
    countdown: integer('countdown', { mode: 'boolean' }).notNull().default(false),
    /** overrides the guessed emoji */
    countdownEmoji: text('countdown_emoji')
  },
  (t) => [
    index('idx_events_calendar_start').on(t.calendarId, t.startAt),
    index('idx_events_provider').on(t.providerEventId),
    index('idx_events_master').on(t.recurringEventId)
  ]
)

export const eventPeople = sqliteTable(
  'event_people',
  {
    eventId: text('event_id').notNull().references(() => events.id, { onDelete: 'cascade' }),
    personId: text('person_id').notNull().references(() => people.id, { onDelete: 'cascade' })
  },
  (t) => [primaryKey({ columns: [t.eventId, t.personId] })]
)

/**
 * One answer per occurrence of an event reminder. `event_id` is deliberately
 * not a foreign key: the answer must outlive the event row when a synced
 * calendar deletes and re-creates it, so a catch-up tick cannot re-alert.
 */
export const eventReminderAcks = sqliteTable(
  'event_reminder_acks',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull(),
    occurrenceStart: text('occurrence_start').notNull(),
    status: text('status', { enum: ['dismissed', 'snoozed'] }).notNull(),
    snoozeUntil: text('snooze_until'),
    createdAt: text('created_at').notNull()
  },
  (t) => [uniqueIndex('idx_event_reminder_acks').on(t.eventId, t.occurrenceStart)]
)

export const syncOutbox = sqliteTable('sync_outbox', {
  id: text('id').primaryKey(),
  entity: text('entity').notNull().default('event'),
  entityId: text('entity_id').notNull(),
  op: text('op', { enum: ['create', 'update', 'delete'] }).notNull(),
  payload: text('payload').notNull(), // JSON snapshot
  baseEtag: text('base_etag'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: text('next_attempt_at'),
  lastError: text('last_error'),
  createdAt: text('created_at').notNull()
})

export const chores = sqliteTable('chores', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  icon: text('icon'),
  /** null when upForGrabs — anyone may claim it */
  personId: text('person_id').references(() => people.id),
  /** rotation: 2+ person ids alternating by ISO week; null = fixed personId */
  rotationPersonIds: text('rotation_person_ids'),
  /** 2+ person ids who each owe this chore and check it off separately; null = not multi-assigned */
  assigneeIds: text('assignee_ids'),
  starsValue: integer('stars_value').notNull().default(1),
  scheduleRrule: text('schedule_rrule'),
  dueDate: text('due_date'),
  routine: text('routine', { enum: ['morning', 'afternoon', 'evening'] }),
  /** claimable by any family member; stars go to whoever checks it off */
  upForGrabs: integer('up_for_grabs', { mode: 'boolean' }).notNull().default(false),
  /** one-time chore that comes back every day after completion */
  repeatAfter: integer('repeat_after', { mode: 'boolean' }).notNull().default(false),
  /** 'completed' = the next one is due from the day it was finished */
  recurFrom: text('recur_from', { enum: ['scheduled', 'completed'] }),
  /** days after completion before it is due again */
  recurDelayDays: integer('recur_delay_days').notNull().default(1),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at')
})

export const choreLinks = sqliteTable(
  'chore_links',
  {
    id: text('id').primaryKey(),
    choreId: text('chore_id').notNull().references(() => chores.id),
    linkedChoreId: text('linked_chore_id').notNull().references(() => chores.id),
    createdAt: text('created_at').notNull()
  },
  (t) => [index('idx_chore_links').on(t.choreId), index('idx_chore_links_linked').on(t.linkedChoreId)]
)

export const choreCompletions = sqliteTable(
  'chore_completions',
  {
    id: text('id').primaryKey(),
    choreId: text('chore_id').notNull().references(() => chores.id),
    personId: text('person_id').notNull().references(() => people.id),
    dueDate: text('due_date').notNull(),
    completedAt: text('completed_at').notNull(),
    starsAwarded: integer('stars_awarded').notNull().default(0)
  },
  (t) => [
    index('idx_completions_chore_date').on(t.choreId, t.dueDate),
    uniqueIndex('uniq_completions_chore_person_date').on(t.choreId, t.personId, t.dueDate)
  ]
)

export const starLedger = sqliteTable('star_ledger', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => people.id),
  delta: integer('delta').notNull(),
  reason: text('reason', { enum: ['chore', 'redemption', 'manual_adjust'] }).notNull(),
  refId: text('ref_id'),
  createdAt: text('created_at').notNull()
})

export const rewards = sqliteTable('rewards', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  icon: text('icon'),
  costStars: integer('cost_stars').notNull(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  deletedAt: text('deleted_at')
})

export const rewardRedemptions = sqliteTable('reward_redemptions', {
  id: text('id').primaryKey(),
  rewardId: text('reward_id').notNull().references(() => rewards.id),
  personId: text('person_id').notNull().references(() => people.id),
  starsSpent: integer('stars_spent').notNull(),
  redeemedAt: text('redeemed_at').notNull(),
  status: text('status', { enum: ['pending', 'granted'] }).notNull().default('pending')
})

export const reminders = sqliteTable(
  'reminders',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    /** null = a reminder for the whole family */
    personId: text('person_id').references(() => people.id),
    /** YYYY-MM-DD: first day it applies, and the only day for a one-off */
    anchorDate: text('anchor_date').notNull(),
    /** HH:MM wall-clock time in the device zone */
    atTime: text('at_time').notNull(),
    /** null = one-off on anchorDate */
    scheduleRrule: text('schedule_rrule'),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: text('created_at').notNull(),
    deletedAt: text('deleted_at')
  },
  (t) => [index('idx_reminders_active_anchor').on(t.active, t.anchorDate)]
)

/** What happened to one due occurrence; the unique pair is what stops a
 * repeating reminder from firing twice for the same instant. */
export const reminderAcks = sqliteTable(
  'reminder_acks',
  {
    id: text('id').primaryKey(),
    reminderId: text('reminder_id')
      .notNull()
      .references(() => reminders.id, { onDelete: 'cascade' }),
    /** UTC ISO instant of the occurrence this answers */
    occurrenceStart: text('occurrence_start').notNull(),
    status: text('status', { enum: ['done', 'dismissed', 'snoozed'] }).notNull(),
    /** UTC ISO; only for status = snoozed */
    snoozeUntil: text('snooze_until'),
    createdAt: text('created_at').notNull()
  },
  (t) => [uniqueIndex('idx_reminder_acks_occurrence').on(t.reminderId, t.occurrenceStart)]
)

/** A message one person leaves for the whole house; shown full screen. */
export const messages = sqliteTable(
  'messages',
  {
    id: text('id').primaryKey(),
    body: text('body').notNull(),
    /** who it is from; null = the house */
    personId: text('person_id').references(() => people.id),
    /** UTC ISO instant to start showing it; null = right away */
    scheduledFor: text('scheduled_for'),
    createdAt: text('created_at').notNull(),
    dismissedAt: text('dismissed_at'),
    deletedAt: text('deleted_at')
  },
  (t) => [index('idx_messages_pending').on(t.dismissedAt, t.scheduledFor)]
)

export const lists = sqliteTable('lists', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull().default('#0091FF'),
  kind: text('kind', { enum: ['grocery', 'todo', 'custom'] }).notNull().default('custom'),
  sortOrder: integer('sort_order').notNull().default(0),
  deletedAt: text('deleted_at')
})

export const listItems = sqliteTable('list_items', {
  id: text('id').primaryKey(),
  listId: text('list_id').notNull().references(() => lists.id),
  text: text('text').notNull(),
  checked: integer('checked', { mode: 'boolean' }).notNull().default(false),
  checkedAt: text('checked_at'),
  personId: text('person_id').references(() => people.id),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull()
})

export const recipes = sqliteTable('recipes', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  ingredients: text('ingredients'), // JSON string[] — transition copy of the raw lines (ADR-0010)
  instructions: text('instructions'),
  imagePath: text('image_path'),
  tags: text('tags'), // JSON string[]
  /** yield the quantities are written for; scaling multiplies by target/this */
  servings: integer('servings'),
  prepMinutes: integer('prep_minutes'),
  cookMinutes: integer('cook_minutes'),
  /** time neither prep nor cook covers, e.g. dough rising */
  otherMinutes: integer('other_minutes'),
  /** JSON NutritionDto, per serving */
  nutrition: text('nutrition'),
  sourceUrl: text('source_url'),
  /** JSON ProvenanceDto: country + summary */
  provenance: text('provenance'),
  /** household rating, 0–5 stars; the wall is shared, so one rating per recipe */
  rating: integer('rating'),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at')
})

/** One parsed ingredient line of a recipe; the raw line is kept alongside. */
export const recipeIngredients = sqliteTable(
  'recipe_ingredients',
  {
    id: text('id').primaryKey(),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    raw: text('raw').notNull(),
    heading: integer('heading', { mode: 'boolean' }).notNull().default(false),
    quantity: real('quantity'),
    quantityMax: real('quantity_max'),
    unit: text('unit'),
    name: text('name').notNull(),
    note: text('note')
  },
  (t) => [index('idx_recipe_ingredients_recipe').on(t.recipeId, t.position)]
)

export const mealSlots = sqliteTable(
  'meal_slots',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    slot: text('slot', { enum: ['breakfast', 'lunch', 'dinner', 'snack'] }).notNull(),
    recipeId: text('recipe_id').references(() => recipes.id),
    freeText: text('free_text'),
    sortOrder: integer('sort_order').notNull().default(0)
  },
  (t) => [index('idx_meal_slots_date').on(t.date)]
)

export const mealSlotPeople = sqliteTable(
  'meal_slot_people',
  {
    mealSlotId: text('meal_slot_id').notNull().references(() => mealSlots.id, { onDelete: 'cascade' }),
    personId: text('person_id').notNull().references(() => people.id, { onDelete: 'cascade' })
  },
  (t) => [primaryKey({ columns: [t.mealSlotId, t.personId] })]
)

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull() // JSON
})

/** Pantry inventory: what we have and how much (quantity is in `unit`). */
export const pantryItems = sqliteTable(
  'pantry_items',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** normalized lookup key so "Milk" and "MILK 2%" can be merged onto one row */
    nameKey: text('name_key').notNull(),
    category: text('category'),
    unit: text('unit'),
    quantity: real('quantity').notNull().default(0),
    minQuantity: real('min_quantity').notNull().default(0),
    source: text('source', { enum: ['manual', 'receipt', 'voice'] }).notNull().default('manual'),
    updatedAt: text('updated_at').notNull(),
    createdAt: text('created_at').notNull(),
    deletedAt: text('deleted_at')
  },
  (t) => [index('idx_pantry_name_key').on(t.nameKey)]
)

/** The weekly shopping order (what we need to buy). */
export const shoppingItems = sqliteTable(
  'shopping_items',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    quantity: real('quantity').notNull().default(1),
    unit: text('unit'),
    note: text('note'),
    checked: integer('checked', { mode: 'boolean' }).notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    /** the store this line is bought at, and the aisle inside it */
    storeId: text('store_id').references(() => stores.id),
    aisleId: text('aisle_id').references(() => aisles.id),
    /** the recipe this line was added from, for group-by-recipe views */
    recipeId: text('recipe_id').references(() => recipes.id),
    recipeTitle: text('recipe_title'),
    createdAt: text('created_at').notNull()
  },
  (t) => [index('idx_shopping_name_key').on(t.nameKey)]
)

/** A shop the household buys from; aisles are in shopping order. */
export const stores = sqliteTable('stores', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull().default('#336640'),
  /** search address with {query} where the item name goes, for price links */
  shopUrl: text('shop_url'),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
  deletedAt: text('deleted_at')
})

export const aisles = sqliteTable(
  'aisles',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0)
  },
  (t) => [index('idx_aisles_store').on(t.storeId, t.sortOrder)]
)

/** Which aisle an ingredient lives in at which store (learned from drags). */
export const ingredientAisleMemory = sqliteTable(
  'ingredient_aisle_memory',
  {
    nameKey: text('name_key').notNull(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    aisleId: text('aisle_id')
      .notNull()
      .references(() => aisles.id, { onDelete: 'cascade' })
  },
  (t) => [primaryKey({ columns: [t.nameKey, t.storeId] })]
)

/** Receipt photo scans: image on disk + OCR text + parsed summary. */
export const receiptScans = sqliteTable('receipt_scans', {
  id: text('id').primaryKey(),
  imagePath: text('image_path').notNull(),
  store: text('store'),
  total: real('total'),
  rawText: text('raw_text'),
  itemCount: integer('item_count').notNull().default(0),
  /** set once the user confirms the parsed items into the pantry */
  appliedAt: text('applied_at'),
  scannedAt: text('scanned_at').notNull(),
  createdAt: text('created_at').notNull()
})
