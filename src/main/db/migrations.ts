import type DatabaseType from 'better-sqlite3'

/**
 * Hand-rolled migrations driven by PRAGMA user_version so the SQL ships inside the
 * bundled main process (no migration folder to package). Append new entries only —
 * never edit an existing one once released.
 */
const MIGRATIONS: string[] = [
  // 001 — initial schema
  `
  CREATE TABLE people (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'child',
    avatar_path TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE google_accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    refresh_token_enc BLOB,
    scopes TEXT,
    connected_at TEXT,
    last_refresh_error TEXT
  );

  CREATE TABLE calendars (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'local',
    google_account_id TEXT REFERENCES google_accounts(id),
    google_calendar_id TEXT,
    ics_url TEXT,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#0091FF',
    read_only INTEGER NOT NULL DEFAULT 0,
    visible INTEGER NOT NULL DEFAULT 1,
    sync_token TEXT,
    ics_etag TEXT,
    ics_last_modified TEXT,
    last_synced_at TEXT,
    sync_error TEXT,
    deleted_at TEXT
  );

  CREATE TABLE events (
    id TEXT PRIMARY KEY,
    calendar_id TEXT NOT NULL REFERENCES calendars(id),
    provider_event_id TEXT,
    etag TEXT,
    ical_uid TEXT,
    title TEXT NOT NULL DEFAULT '',
    description TEXT,
    location TEXT,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    tz TEXT NOT NULL,
    all_day INTEGER NOT NULL DEFAULT 0,
    rrule TEXT,
    rdates TEXT,
    exdates TEXT,
    recurring_event_id TEXT,
    original_start_at TEXT,
    status TEXT NOT NULL DEFAULT 'confirmed',
    dirty INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    remote_updated_at TEXT
  );
  CREATE INDEX idx_events_calendar_start ON events(calendar_id, start_at);
  CREATE INDEX idx_events_provider ON events(provider_event_id);
  CREATE INDEX idx_events_master ON events(recurring_event_id);

  CREATE TABLE event_people (
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    PRIMARY KEY (event_id, person_id)
  );

  CREATE TABLE sync_outbox (
    id TEXT PRIMARY KEY,
    entity TEXT NOT NULL DEFAULT 'event',
    entity_id TEXT NOT NULL,
    op TEXT NOT NULL,
    payload TEXT NOT NULL,
    base_etag TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE chores (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    icon TEXT,
    person_id TEXT REFERENCES people(id),
    stars_value INTEGER NOT NULL DEFAULT 1,
    schedule_rrule TEXT,
    due_date TEXT,
    routine TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE chore_completions (
    id TEXT PRIMARY KEY,
    chore_id TEXT NOT NULL REFERENCES chores(id),
    person_id TEXT NOT NULL REFERENCES people(id),
    due_date TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    stars_awarded INTEGER NOT NULL DEFAULT 0,
    UNIQUE (chore_id, due_date)
  );
  CREATE INDEX idx_completions_chore_date ON chore_completions(chore_id, due_date);

  CREATE TABLE star_ledger (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id),
    delta INTEGER NOT NULL,
    reason TEXT NOT NULL,
    ref_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE rewards (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    icon TEXT,
    cost_stars INTEGER NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT
  );

  CREATE TABLE reward_redemptions (
    id TEXT PRIMARY KEY,
    reward_id TEXT NOT NULL REFERENCES rewards(id),
    person_id TEXT NOT NULL REFERENCES people(id),
    stars_spent INTEGER NOT NULL,
    redeemed_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
  );

  CREATE TABLE lists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#0091FF',
    kind TEXT NOT NULL DEFAULT 'custom',
    sort_order INTEGER NOT NULL DEFAULT 0,
    deleted_at TEXT
  );

  CREATE TABLE list_items (
    id TEXT PRIMARY KEY,
    list_id TEXT NOT NULL REFERENCES lists(id),
    text TEXT NOT NULL,
    checked INTEGER NOT NULL DEFAULT 0,
    checked_at TEXT,
    person_id TEXT REFERENCES people(id),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE recipes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    ingredients TEXT,
    instructions TEXT,
    image_path TEXT,
    tags TEXT,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE meal_slots (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    slot TEXT NOT NULL,
    recipe_id TEXT REFERENCES recipes(id),
    free_text TEXT,
    UNIQUE (date, slot)
  );
  CREATE INDEX idx_meal_slots_date ON meal_slots(date);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // 002 — CalDAV accounts (Nextcloud) and calendar-to-person mapping
  `
  CREATE TABLE caldav_accounts (
    id TEXT PRIMARY KEY,
    base_url TEXT NOT NULL,
    username TEXT NOT NULL,
    password_enc BLOB,
    display_name TEXT,
    connected_at TEXT,
    last_error TEXT
  );
  ALTER TABLE calendars ADD COLUMN caldav_account_id TEXT REFERENCES caldav_accounts(id);
  ALTER TABLE calendars ADD COLUMN caldav_calendar_url TEXT;
  ALTER TABLE calendars ADD COLUMN person_id TEXT REFERENCES people(id);
  `,
  // 003 — birthdays on people
  `
  ALTER TABLE people ADD COLUMN birthday TEXT;
  ALTER TABLE people ADD COLUMN birth_year INTEGER;
  `,
  // 004 — chore rotations
  `
  ALTER TABLE chores ADD COLUMN rotation_person_ids TEXT;
  `,
  // 005 — groceries: pantry inventory, weekly shopping list, receipt scans
  `
  CREATE TABLE pantry_items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    category TEXT,
    unit TEXT,
    quantity REAL NOT NULL DEFAULT 0,
    min_quantity REAL NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual',
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX idx_pantry_name_key ON pantry_items(name_key);

  CREATE TABLE shopping_items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    quantity REAL NOT NULL DEFAULT 1,
    unit TEXT,
    note TEXT,
    checked INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_shopping_name_key ON shopping_items(name_key);

  CREATE TABLE receipt_scans (
    id TEXT PRIMARY KEY,
    image_path TEXT NOT NULL,
    store TEXT,
    total REAL,
    raw_text TEXT,
    item_count INTEGER NOT NULL DEFAULT 0,
    applied_at TEXT,
    scanned_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  `,
  // 006 — chore upgrades: up-for-grabs pool, repeat-after-completion, linked chores, afternoon routine
  `
  ALTER TABLE chores ADD COLUMN up_for_grabs INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE chores ADD COLUMN repeat_after INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE chore_links (
    id TEXT PRIMARY KEY,
    chore_id TEXT NOT NULL REFERENCES chores(id),
    linked_chore_id TEXT NOT NULL REFERENCES chores(id),
    created_at TEXT NOT NULL,
    UNIQUE (chore_id, linked_chore_id)
  );
  `,
  // 007 — meals: per-person assignment, ordering, recipe linkage
  `
  ALTER TABLE meal_slots ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE meal_slot_people (
    meal_slot_id TEXT NOT NULL REFERENCES meal_slots(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    PRIMARY KEY (meal_slot_id, person_id)
  );
  `,
  // 008 — reminders: a timed nudge, optionally repeating, plus the per-occurrence
  // answer that stops it firing twice (done, dismissed or snoozed).
  `
  CREATE TABLE reminders (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    person_id TEXT REFERENCES people(id),
    anchor_date TEXT NOT NULL,
    at_time TEXT NOT NULL,
    schedule_rrule TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX idx_reminders_active_anchor ON reminders(active, anchor_date);
  CREATE TABLE reminder_acks (
    id TEXT PRIMARY KEY,
    reminder_id TEXT NOT NULL REFERENCES reminders(id) ON DELETE CASCADE,
    occurrence_start TEXT NOT NULL,
    status TEXT NOT NULL,
    snooze_until TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (reminder_id, occurrence_start)
  );
  `,
  // 009 — event reminders: a lead time on the family default (or per event,
  // including 'off'), and the answer that stops the same occurrence nagging
  // twice. Keyed by occurrence instant like reminder_acks, so a repeating
  // event is answered once per occurrence rather than once per series.
  `
  ALTER TABLE events ADD COLUMN reminder_minutes INTEGER;
  CREATE TABLE event_reminder_acks (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    occurrence_start TEXT NOT NULL,
    status TEXT NOT NULL,
    snooze_until TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (event_id, occurrence_start)
  );
  `,
  // 010 — countdowns: an event that renders as "9 days until Grandma visits".
  // The emoji is stored so a parent can override the guess.
  `
  ALTER TABLE events ADD COLUMN countdown INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE events ADD COLUMN countdown_emoji TEXT;
  `,
  // 011 — messages: something one person says to the whole house, shown full
  // screen until someone taps OK. scheduled_for keeps it quiet until its time;
  // dismissed_at is what stops it coming back.
  `
  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    person_id TEXT REFERENCES people(id),
    scheduled_for TEXT,
    created_at TEXT NOT NULL,
    dismissed_at TEXT,
    deleted_at TEXT
  );
  CREATE INDEX idx_messages_pending ON messages(dismissed_at, scheduled_for);
  `,
  // 012 — chores that come back from when they were *done* rather than when they
  // were scheduled: "water the plants, three days after you last did".
  `
  ALTER TABLE chores ADD COLUMN recur_from TEXT;
  ALTER TABLE chores ADD COLUMN recur_delay_days INTEGER NOT NULL DEFAULT 1;
  `,
  // 013 — one chore owned by several people at once: each assignee gets the chore
  // on their own day and checks it off for themselves. JSON array of people ids;
  // NULL = not multi-assigned (the fixed personId / rotation / up-for-grabs modes).
  `
  ALTER TABLE chores ADD COLUMN assignee_ids TEXT;
  `,
  // 014 — completions are per person per day: a shared chore is finished by each
  // assignee separately, so uniqueness moves from (chore, day) to
  // (chore, person, day). SQLite cannot drop a constraint, so the table is
  // rebuilt; existing rows satisfy the wider key by construction.
  `
  CREATE TABLE chore_completions_new (
    id TEXT PRIMARY KEY,
    chore_id TEXT NOT NULL REFERENCES chores(id),
    person_id TEXT NOT NULL REFERENCES people(id),
    due_date TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    stars_awarded INTEGER NOT NULL DEFAULT 0,
    UNIQUE (chore_id, person_id, due_date)
  );
  INSERT INTO chore_completions_new (id, chore_id, person_id, due_date, completed_at, stars_awarded)
    SELECT id, chore_id, person_id, due_date, completed_at, stars_awarded FROM chore_completions;
  DROP TABLE chore_completions;
  ALTER TABLE chore_completions_new RENAME TO chore_completions;
  CREATE INDEX idx_completions_chore_date ON chore_completions(chore_id, due_date);
  `,
  // 015 — recipes become structured: parsed ingredient lines (raw line kept),
  // servings, times, nutrition, provenance, rating, a persisted source URL;
  // grocery stores with aisles, and shopping lines that remember their store,
  // aisle and the recipe they came from. The legacy recipes.ingredients JSON
  // column stays as the transition copy (see ADR-0010); backfill parses it
  // per recipe in code (see backfillRecipeIngredients in client.ts).
  `
  CREATE TABLE recipe_ingredients (
    id TEXT PRIMARY KEY,
    recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    raw TEXT NOT NULL,
    heading INTEGER NOT NULL DEFAULT 0,
    quantity REAL,
    quantity_max REAL,
    unit TEXT,
    name TEXT NOT NULL,
    note TEXT
  );
  CREATE INDEX idx_recipe_ingredients_recipe ON recipe_ingredients(recipe_id, position);

  ALTER TABLE recipes ADD COLUMN servings INTEGER;
  ALTER TABLE recipes ADD COLUMN prep_minutes INTEGER;
  ALTER TABLE recipes ADD COLUMN cook_minutes INTEGER;
  ALTER TABLE recipes ADD COLUMN other_minutes INTEGER;
  ALTER TABLE recipes ADD COLUMN nutrition TEXT;
  ALTER TABLE recipes ADD COLUMN source_url TEXT;
  ALTER TABLE recipes ADD COLUMN provenance TEXT;
  ALTER TABLE recipes ADD COLUMN rating INTEGER;

  CREATE TABLE stores (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#336640',
    shop_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    deleted_at TEXT
  );

  CREATE TABLE aisles (
    id TEXT PRIMARY KEY,
    store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_aisles_store ON aisles(store_id, sort_order);

  ALTER TABLE shopping_items ADD COLUMN store_id TEXT REFERENCES stores(id);
  ALTER TABLE shopping_items ADD COLUMN aisle_id TEXT REFERENCES aisles(id);
  ALTER TABLE shopping_items ADD COLUMN recipe_id TEXT REFERENCES recipes(id);
  ALTER TABLE shopping_items ADD COLUMN recipe_title TEXT;
  `,
  // 016 — aisle memory: which aisle an ingredient lives in at which store, so
  // a grocery dragged once lands in the right aisle every time after that.
  `
  CREATE TABLE ingredient_aisle_memory (
    name_key TEXT NOT NULL,
    store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
    aisle_id TEXT NOT NULL REFERENCES aisles(id) ON DELETE CASCADE,
    PRIMARY KEY (name_key, store_id)
  );
  `
]

export function runMigrations(sqlite: DatabaseType.Database): void {
  const current = sqlite.pragma('user_version', { simple: true }) as number
  for (let v = current; v < MIGRATIONS.length; v++) {
    sqlite.transaction(() => {
      sqlite.exec(MIGRATIONS[v])
      sqlite.pragma(`user_version = ${v + 1}`)
    })()
  }
}
