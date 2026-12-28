import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema'
import { runMigrations } from './migrations'
import { uuidv7 } from '@shared/uuid'
import { parseIngredientLine } from '@shared/recipes/ingredientLine'

export type AppDb = BetterSQLite3Database<typeof schema>

export interface DbHandle {
  sqlite: Database.Database
  db: AppDb
}

export function openDatabase(dbPath: string): DbHandle {
  const sqlite = new Database(dbPath)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  runMigrations(sqlite)
  backfillRecipeIngredients(sqlite)
  const db = drizzle(sqlite, { schema })
  seedDefaults(db)
  return { sqlite, db }
}

/**
 * Parse the legacy recipes.ingredients JSON into recipe_ingredients rows for
 * every recipe that has none yet (ADR-0010). Idempotent per recipe, so it can
 * run on every open; once all surfaces write structured rows this goes away.
 */
export function backfillRecipeIngredients(sqlite: Database.Database): void {
  const rows = sqlite
    .prepare(
      `SELECT r.id, r.ingredients FROM recipes r
       WHERE r.ingredients IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM recipe_ingredients ri WHERE ri.recipe_id = r.id)`
    )
    .all() as Array<{ id: string; ingredients: string }>
  if (rows.length === 0) return
  const insert = sqlite.prepare(
    `INSERT INTO recipe_ingredients (id, recipe_id, position, raw, heading, quantity, quantity_max, unit, name, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  sqlite.transaction(() => {
    for (const row of rows) {
      let lines: string[] = []
      try {
        const parsed: unknown = JSON.parse(row.ingredients)
        if (Array.isArray(parsed)) lines = parsed.map(String)
      } catch {
        // unparseable legacy value — leave the recipe without rows
      }
      lines.forEach((line, position) => {
        const p = parseIngredientLine(line)
        if (!p) return
        insert.run(
          uuidv7(),
          row.id,
          position,
          p.raw,
          p.heading ? 1 : 0,
          p.quantity,
          p.quantityMax,
          p.unit,
          p.name,
          p.note
        )
      })
    }
  })()
}

/** First-run defaults: one local "Family" calendar so the app is usable immediately. */
function seedDefaults(db: AppDb): void {
  const existing = db.select({ id: schema.calendars.id }).from(schema.calendars).limit(1).all()
  if (existing.length === 0) {
    db.insert(schema.calendars)
      .values({
        id: uuidv7(),
        provider: 'local',
        name: 'Family',
        color: '#0091FF',
        readOnly: false,
        visible: true
      })
      .run()
  }
}
