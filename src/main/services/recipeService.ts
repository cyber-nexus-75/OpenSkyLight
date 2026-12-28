import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Buffer } from 'node:buffer'
import { DateTime } from 'luxon'
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm'
import type { AppDb } from '../db/client'
import { recipeIngredients, recipes } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import { parseIngredientLine } from '@shared/recipes/ingredientLine'
import type { NutritionDto, ProvenanceDto, RecipeCreateInput, RecipeDto, RecipeUpdateInput } from '@shared/types'
import { AppError, invalid, notFound } from './errors'

/**
 * Recipe import: fetches a recipe page and extracts schema.org/Recipe
 * JSON-LD — the structured-data format most recipe sites embed. Pure
 * parsing (extractRecipeJsonLd) is unit-testable without network.
 */

export interface ParsedRecipe {
  title: string
  ingredients: string[]
  instructions: string | null
  tags: string[]
  /** photo URL from the JSON-LD image field, when present */
  image: string | null
}

/** The page's og:image — the photo recipe sites put on their cards. */
export function extractOgImage(html: string): string | null {
  const m =
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html) ??
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i.exec(html)
  return m?.[1] ?? null
}

/** Find and parse the first schema.org Recipe in a page's JSON-LD blocks. */
export function extractRecipeJsonLd(html: string): ParsedRecipe | null {
  // collect every <script type="application/ld+json"> block
  const blocks: string[] = []
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) blocks.push(m[1]!)

  const visit = (node: unknown): ParsedRecipe | null => {
    if (node === null || typeof node !== 'object') return null
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = visit(item)
        if (found) return found
      }
      return null
    }
    const rec = node as Record<string, unknown>
    const types = rec['@type']
    const typeList = Array.isArray(types) ? types.map(String) : [String(types ?? '')]
    if (typeList.some((t) => t.toLowerCase() === 'recipe')) {
      const name = rec.name
      if (typeof name !== 'string' || !name.trim()) return null
      const recipeIngredient = rec.recipeIngredient ?? rec.ingredients
      const ingredients = (Array.isArray(recipeIngredient) ? recipeIngredient : [recipeIngredient])
        .filter((i): i is string => typeof i === 'string' && i.trim().length > 0)
      const recipeInstructions = rec.recipeInstructions
      let instructions: string | null = null
      if (typeof recipeInstructions === 'string') {
        instructions = recipeInstructions
      } else if (Array.isArray(recipeInstructions)) {
        instructions = recipeInstructions
          .map((step) =>
            typeof step === 'string'
              ? step
              : typeof step === 'object' && step !== null && 'text' in step
                ? String((step as Record<string, unknown>).text)
                : ''
          )
          .filter(Boolean)
          .join('\n')
      }
      const keywords = rec.keywords
      const tags = (typeof keywords === 'string' ? keywords.split(',') : Array.isArray(keywords) ? keywords : [])
        .map((t) => String(t).trim())
        .filter(Boolean)
        .slice(0, 8)
      const rawImage = rec.image
      const image =
        typeof rawImage === 'string'
          ? rawImage
          : Array.isArray(rawImage)
            ? typeof rawImage[0] === 'string'
              ? rawImage[0]
              : ((rawImage[0] as Record<string, unknown> | undefined)?.url as string | undefined) ?? null
            : typeof rawImage === 'object' && rawImage !== null
              ? ((rawImage as Record<string, unknown>).url as string | undefined) ?? null
              : null
      return { title: name.trim(), ingredients, instructions, tags, image: image ?? null }
    }
    // @graph wrapper
    const graph = rec['@graph']
    if (graph) {
      const found = visit(graph)
      if (found) return found
    }
    return null
  }

  for (const block of blocks) {
    try {
      const found = visit(JSON.parse(block))
      if (found) return found
    } catch {
      // malformed block — try the next
    }
  }
  return null
}

export interface RecipeServiceDeps {
  /** directory recipe photos are written to; setImage refuses without it */
  imagesDir?: string
}

const MAX_RECIPE_IMAGE_BYTES = 15 * 1024 * 1024

export function createRecipeService(db: AppDb, deps: RecipeServiceDeps = {}) {
  type RecipeRow = typeof recipes.$inferSelect
  type IngredientRow = typeof recipeIngredients.$inferSelect

  function rowsFor(recipeId: string): IngredientRow[] {
    return db
      .select()
      .from(recipeIngredients)
      .where(eq(recipeIngredients.recipeId, recipeId))
      .orderBy(asc(recipeIngredients.position))
      .all()
  }

  function toDto(row: RecipeRow, rows?: IngredientRow[]): RecipeDto {
    const ingredientRows = (rows ?? rowsFor(row.id)).map((r) => ({
      id: r.id,
      position: r.position,
      raw: r.raw,
      heading: r.heading,
      quantity: r.quantity,
      quantityMax: r.quantityMax,
      unit: r.unit,
      name: r.name,
      note: r.note
    }))
    return {
      id: row.id,
      title: row.title,
      ingredients: safeParse(row.ingredients),
      instructions: row.instructions,
      tags: safeParse(row.tags),
      sourceUrl: row.sourceUrl ?? null,
      servings: row.servings,
      prepMinutes: row.prepMinutes,
      cookMinutes: row.cookMinutes,
      otherMinutes: row.otherMinutes,
      nutrition: safeParseJson<NutritionDto>(row.nutrition),
      provenance: safeParseJson<ProvenanceDto>(row.provenance),
      rating: row.rating,
      imagePath: row.imagePath,
      imageUrl: row.imagePath ? `osl-recipe://${row.id}` : null,
      ingredientRows
    }
  }

  /**
   * Replace a recipe's parsed ingredient rows from its raw lines (ADR-0010:
   * structured rows are written alongside the legacy JSON column during the
   * transition; the raw lines are the same in both).
   */
  function writeIngredientRows(recipeId: string, lines: string[]): void {
    db.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, recipeId)).run()
    lines.forEach((line, position) => {
      const p = parseIngredientLine(line)
      if (!p) return
      db.insert(recipeIngredients)
        .values({
          id: uuidv7(),
          recipeId,
          position,
          raw: p.raw,
          heading: p.heading,
          quantity: p.quantity,
          quantityMax: p.quantityMax,
          unit: p.unit,
          name: p.name,
          note: p.note
        })
        .run()
    })
  }

  function list(): RecipeDto[] {
    const rows = db
      .select()
      .from(recipes)
      .where(isNull(recipes.deletedAt))
      .orderBy(desc(recipes.createdAt))
      .all()
    const ids = rows.map((r) => r.id)
    const allRows = ids.length
      ? db
          .select()
          .from(recipeIngredients)
          .where(inArray(recipeIngredients.recipeId, ids))
          .orderBy(asc(recipeIngredients.position))
          .all()
      : []
    const byRecipe = new Map<string, IngredientRow[]>()
    for (const r of allRows) {
      const arr = byRecipe.get(r.recipeId) ?? []
      arr.push(r)
      byRecipe.set(r.recipeId, arr)
    }
    return rows.map((r) => toDto(r, byRecipe.get(r.id) ?? []))
  }

  async function importUrl(url: string): Promise<RecipeDto> {
    if (!/^https?:\/\//i.test(url)) throw invalid('Recipe URLs must be http(s)')
    let res: Response
    try {
      res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OpenSkyLight/1.0)' },
        signal: AbortSignal.timeout(15_000)
      })
    } catch {
      throw new AppError('RECIPE_FETCH', 'Could not reach that URL')
    }
    if (!res.ok) throw new AppError('RECIPE_FETCH', `The site returned HTTP ${res.status}`)
    const html = await res.text()
    const parsed = extractRecipeJsonLd(html)
    if (!parsed) {
      throw new AppError('RECIPE_PARSE', 'No recipe found on that page (the site may not use structured recipe data)')
    }
    const id = uuidv7()
    db.insert(recipes)
      .values({
        id,
        title: parsed.title,
        ingredients: JSON.stringify(parsed.ingredients),
        instructions: parsed.instructions,
        tags: JSON.stringify(parsed.tags),
        sourceUrl: url,
        createdAt: isoUtc(DateTime.utc())
      })
      .run()
    writeIngredientRows(id, parsed.ingredients)
    // photo: JSON-LD image first, og:image as the fallback — optional, never fails the import
    const imageUrl = parsed.image ?? extractOgImage(html)
    if (imageUrl && deps.imagesDir) {
      try {
        const imgRes = await fetch(new URL(imageUrl, url).toString(), {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OpenSkyLight/1.0)' },
          signal: AbortSignal.timeout(15_000)
        })
        if (imgRes.ok) {
          const buf = Buffer.from(await imgRes.arrayBuffer())
          if (buf.length > 0 && buf.length <= MAX_RECIPE_IMAGE_BYTES) {
            setImage(id, buf.toString('base64'))
          }
        }
      } catch {
        // no photo — the recipe still imports
      }
    }
    const [row] = db.select().from(recipes).where(eq(recipes.id, id)).all()
    return toDto(row)
  }

  function remove(id: string): void {
    const result = db
      .update(recipes)
      .set({ deletedAt: isoUtc(DateTime.utc()) })
      .where(and(eq(recipes.id, id), isNull(recipes.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('Recipe')
  }

  /**
   * Create and update moved here from mealsService, so all five recipes:*
   * channels have one owner (they were split across two services and two
   * registrations each for list/delete, with Map.set silently picking a
   * winner). Logic unchanged; the DTO mapper is this module's toDto, which
   * behaves identically to the one mealsService used.
   */
  function create(input: RecipeCreateInput): RecipeDto {
    const id = uuidv7()
    db.insert(recipes)
      .values({
        id,
        title: input.title.trim(),
        ingredients: JSON.stringify(input.ingredients ?? []),
        instructions: input.instructions ?? null,
        tags: JSON.stringify(input.tags ?? []),
        servings: input.servings ?? null,
        prepMinutes: input.prepMinutes ?? null,
        cookMinutes: input.cookMinutes ?? null,
        otherMinutes: input.otherMinutes ?? null,
        nutrition: input.nutrition ? JSON.stringify(input.nutrition) : null,
        provenance: input.provenance ? JSON.stringify(input.provenance) : null,
        rating: input.rating ?? null,
        createdAt: isoUtc(DateTime.utc())
      })
      .run()
    writeIngredientRows(id, input.ingredients ?? [])
    const [row] = db.select().from(recipes).where(eq(recipes.id, id)).all()
    return toDto(row)
  }

  function update(input: RecipeUpdateInput): RecipeDto {
    const patch: Partial<typeof recipes.$inferInsert> = {}
    if (input.title !== undefined) patch.title = input.title.trim()
    if (input.ingredients !== undefined) patch.ingredients = JSON.stringify(input.ingredients)
    if (input.instructions !== undefined) patch.instructions = input.instructions
    if (input.tags !== undefined) patch.tags = JSON.stringify(input.tags)
    if (input.servings !== undefined) patch.servings = input.servings
    if (input.prepMinutes !== undefined) patch.prepMinutes = input.prepMinutes
    if (input.cookMinutes !== undefined) patch.cookMinutes = input.cookMinutes
    if (input.otherMinutes !== undefined) patch.otherMinutes = input.otherMinutes
    if (input.nutrition !== undefined) patch.nutrition = input.nutrition === null ? null : JSON.stringify(input.nutrition)
    if (input.provenance !== undefined) patch.provenance = input.provenance === null ? null : JSON.stringify(input.provenance)
    if (input.rating !== undefined) patch.rating = input.rating
    const result = db
      .update(recipes)
      .set(patch)
      .where(and(eq(recipes.id, input.id), isNull(recipes.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('Recipe')
    if (input.ingredients !== undefined) writeIngredientRows(input.id, input.ingredients)
    const [row] = db.select().from(recipes).where(eq(recipes.id, input.id)).all()
    return toDto(row)
  }

  /** Household star rating, 0–5. */
  function rate(id: string, rating: number): RecipeDto {
    const result = db
      .update(recipes)
      .set({ rating })
      .where(and(eq(recipes.id, id), isNull(recipes.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('Recipe')
    const [row] = db.select().from(recipes).where(eq(recipes.id, id)).all()
    return toDto(row)
  }

  /** Store a recipe photo (base64 PNG/JPEG/WebP) under the wall's recipe-images dir. */
  function setImage(id: string, data: string): RecipeDto {
    const [row] = db.select().from(recipes).where(and(eq(recipes.id, id), isNull(recipes.deletedAt))).all()
    if (!row) throw notFound('Recipe')
    if (!deps.imagesDir) throw new AppError('INVALID', 'Recipe images are not configured on this wall')
    let buf: Buffer
    try {
      buf = Buffer.from(data, 'base64')
    } catch {
      throw new AppError('INVALID', 'Recipe image must be base64 data')
    }
    if (buf.length === 0) throw new AppError('INVALID', 'Recipe image is empty')
    if (buf.length > MAX_RECIPE_IMAGE_BYTES) throw new AppError('TOO_LARGE', 'Recipe image is too large (15 MB max)')
    const isPng = buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const isJpeg = buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    const isWebp = buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP'
    const ext = isPng ? 'png' : isJpeg ? 'jpg' : isWebp ? 'webp' : null
    if (!ext) throw new AppError('INVALID', 'Recipe image must be a PNG, JPEG or WebP image')
    mkdirSync(deps.imagesDir, { recursive: true })
    const fileName = `${id}.${ext}`
    writeFileSync(join(deps.imagesDir, fileName), buf)
    db.update(recipes).set({ imagePath: fileName }).where(eq(recipes.id, id)).run()
    const [updated] = db.select().from(recipes).where(eq(recipes.id, id)).all()
    return toDto(updated)
  }

  /** Photo bytes + mime for the companion /api/recipe-image route; null when absent. */
  function imageBytes(id: string): { bytes: Buffer; mime: string } | null {
    if (!deps.imagesDir) return null
    const [row] = db.select().from(recipes).where(eq(recipes.id, id)).all()
    if (!row?.imagePath) return null
    try {
      const bytes = readFileSync(join(deps.imagesDir, row.imagePath))
      const mime = row.imagePath.endsWith('.png')
        ? 'image/png'
        : row.imagePath.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg'
      return { bytes, mime }
    } catch {
      return null
    }
  }

  return { list, importUrl, remove, create, update, rate, setImage, imageBytes }
}

export type RecipeService = ReturnType<typeof createRecipeService>

function safeParse(s: string | null): string[] {
  if (!s) return []
  try {
    const v = JSON.parse(s)
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}

function safeParseJson<T>(s: string | null): T | null {
  if (!s) return null
  try {
    return JSON.parse(s) as T
  } catch {
    return null
  }
}
