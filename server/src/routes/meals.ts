import { Router, Request, Response } from 'express'
import type Database from 'better-sqlite3'
import { getDb } from '../db/database'

const router = Router()

const KINDS = ['meal', 'recipe']
const UNITS = ['g', 'ml', 'each']
const MAX_INGREDIENTS = 60

// Calories and protein are stored per 100 g or 100 ml, or per single item for 'each' (e.g. 1 egg)
const perAmount = (unit: string) => (unit === 'each' ? 1 : 100)

interface MealRow {
  id: number
  kind: string
  name: string
  servings: number
  method: string
  source_url: string | null
  created_at: string
  updated_at: string
}

interface IngredientRow {
  id: number
  name: string
  amount: number
  unit: string
  kcal: number
  protein: number
}

export interface IngredientInput {
  name: string
  amount: number
  unit: string
  kcal: number
  protein: number
}

interface MealInput {
  kind: string
  name: string
  servings: number
  method: string
  source_url: string | null
  ingredients: IngredientInput[]
}

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp

function cleanText(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : ''
}

function num(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

// Only web links are kept, so a saved link can never be a script or file address
function cleanUrl(v: unknown): string | null {
  const t = typeof v === 'string' ? v.trim().slice(0, 500) : ''
  if (!t) return null
  try {
    const u = new URL(t)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/** A cleaned meal from the request body, or an error message. */
function parseMeal(body: Record<string, unknown> | undefined): MealInput | string {
  const name = cleanText(body?.name, 80)
  if (!name) return 'name is required'
  const kind = typeof body?.kind === 'string' && KINDS.includes(body.kind) ? body.kind : 'meal'
  const servings = body?.servings === undefined || body.servings === '' ? 1 : num(body.servings)
  if (servings === null || servings <= 0 || servings > 100) return 'servings must be more than 0 and at most 100'

  const raw = body?.ingredients
  if (!Array.isArray(raw)) return 'ingredients must be a list'
  if (raw.length > MAX_INGREDIENTS) return `at most ${MAX_INGREDIENTS} ingredients`
  const ingredients: IngredientInput[] = []
  for (const r of raw as Array<Record<string, unknown>>) {
    const ing = cleanText(r?.name, 80)
    const unit = typeof r?.unit === 'string' && UNITS.includes(r.unit) ? r.unit : 'g'
    const amount = num(r?.amount)
    const kcal = num(r?.kcal) ?? 0
    const protein = num(r?.protein) ?? 0
    if (!ing) return 'every ingredient needs a name'
    if (amount === null || amount <= 0 || amount > (unit === 'each' ? 1000 : 100000)) return `${ing}: the amount must be more than 0`
    const maxKcal = unit === 'each' ? 5000 : 1000
    const maxProtein = unit === 'each' ? 500 : 100
    if (kcal < 0 || kcal > maxKcal || protein < 0 || protein > maxProtein) {
      return `${ing}: check the calories and protein ${unit === 'each' ? 'per item' : 'per 100 ' + unit}`
    }
    ingredients.push({ name: ing, amount, unit, kcal, protein })
  }

  const method = typeof body?.method === 'string' ? body.method.trim().slice(0, 10000) : ''
  return { kind, name, servings, method, source_url: cleanUrl(body?.source_url), ingredients }
}

function totals(ingredients: IngredientRow[] | IngredientInput[], servings: number) {
  let kcal = 0
  let protein = 0
  for (const i of ingredients) {
    const per = perAmount(i.unit)
    kcal += (i.amount / per) * i.kcal
    protein += (i.amount / per) * i.protein
  }
  return {
    kcal_total: round(kcal, 0),
    protein_total: round(protein, 1),
    kcal_per_serving: round(kcal / servings, 0),
    protein_per_serving: round(protein / servings, 1),
  }
}

function getIngredients(db: Database.Database, mealId: number): IngredientRow[] {
  return db.prepare(`
    SELECT id, name, amount, unit, kcal, protein FROM meal_ingredients
    WHERE meal_id = ? ORDER BY position, id
  `).all(mealId) as IngredientRow[]
}

function mealJson(db: Database.Database, m: MealRow) {
  const ingredients = getIngredients(db, m.id)
  return { ...m, ingredients, ...totals(ingredients, m.servings) }
}

export function saveIngredients(db: Database.Database, mealId: number, list: IngredientInput[]) {
  const insert = db.prepare(`
    INSERT INTO meal_ingredients (meal_id, position, name, amount, unit, kcal, protein)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `)
  const remember = db.prepare(`
    INSERT INTO ingredient_library (name, unit, kcal, protein) VALUES (?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET unit = excluded.unit, kcal = excluded.kcal, protein = excluded.protein
  `)
  list.forEach((i, idx) => {
    insert.run(mealId, idx, i.name, i.amount, i.unit, i.kcal, i.protein)
    remember.run(i.name, i.unit, i.kcal, i.protein)
  })
}

// GET /api/meals/ingredients — remembered values for pre-filling an ingredient.
// Foods logged on the Food page with a gram amount are included, scaled to 100 g.
router.get('/ingredients', (_req: Request, res: Response) => {
  const db = getDb()
  const saved = db.prepare('SELECT name, unit, kcal, protein FROM ingredient_library ORDER BY name COLLATE NOCASE')
    .all() as Array<{ name: string; unit: string; kcal: number; protein: number }>
  const known = new Set(saved.map((s) => s.name.toLowerCase()))
  const fromFood = (db.prepare('SELECT name, grams_qty, kcal, protein_g FROM food_library WHERE grams_qty > 0').all() as Array<{
    name: string; grams_qty: number; kcal: number; protein_g: number
  }>)
    .filter((f) => !known.has(f.name.toLowerCase()))
    .map((f) => ({
      name: f.name,
      unit: 'g',
      kcal: round((f.kcal / f.grams_qty) * 100, 1),
      protein: round((f.protein_g / f.grams_qty) * 100, 1),
    }))
  const ingredients = [...saved, ...fromFood].sort((a, b) => a.name.localeCompare(b.name))
  res.json({ ingredients })
})

// GET /api/meals?kind=meal|recipe — the list, with calories and protein per serving
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const kind = typeof req.query.kind === 'string' && KINDS.includes(req.query.kind) ? req.query.kind : null
  const rows = (kind
    ? db.prepare('SELECT * FROM meals WHERE kind = ? ORDER BY created_at DESC, id DESC').all(kind)
    : db.prepare('SELECT * FROM meals ORDER BY created_at DESC, id DESC').all()) as MealRow[]
  const meals = rows.map((m) => {
    const full = mealJson(db, m)
    return { ...m, ingredient_count: full.ingredients.length, ...totals(full.ingredients, m.servings) }
  })
  res.json({ meals })
})

// GET /api/meals/:id — one meal with its ingredients, method and totals
router.get('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const m = db.prepare('SELECT * FROM meals WHERE id = ?').get(Number(req.params.id)) as MealRow | undefined
  if (!m) {
    res.status(404).json({ error: 'Meal not found' })
    return
  }
  res.json(mealJson(db, m))
})

// POST /api/meals — body { kind, name, servings, method?, source_url?, ingredients: [...] }
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const input = parseMeal(req.body)
  if (typeof input === 'string') {
    res.status(400).json({ error: input })
    return
  }
  const id = db.transaction(() => {
    const r = db.prepare('INSERT INTO meals (kind, name, servings, method, source_url) VALUES (?, ?, ?, ?, ?)')
      .run(input.kind, input.name, input.servings, input.method, input.source_url)
    saveIngredients(db, Number(r.lastInsertRowid), input.ingredients)
    return Number(r.lastInsertRowid)
  })()
  res.status(201).json(mealJson(db, db.prepare('SELECT * FROM meals WHERE id = ?').get(id) as MealRow))
})

// PUT /api/meals/:id — replaces the meal and its ingredients. Days already logged are not changed.
router.put('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = Number(req.params.id)
  if (!db.prepare('SELECT 1 FROM meals WHERE id = ?').get(id)) {
    res.status(404).json({ error: 'Meal not found' })
    return
  }
  const input = parseMeal(req.body)
  if (typeof input === 'string') {
    res.status(400).json({ error: input })
    return
  }
  db.transaction(() => {
    db.prepare("UPDATE meals SET name = ?, servings = ?, method = ?, source_url = ?, updated_at = datetime('now') WHERE id = ?")
      .run(input.name, input.servings, input.method, input.source_url, id)
    db.prepare('DELETE FROM meal_ingredients WHERE meal_id = ?').run(id)
    saveIngredients(db, id, input.ingredients)
  })()
  res.json(mealJson(db, db.prepare('SELECT * FROM meals WHERE id = ?').get(id) as MealRow))
})

// DELETE /api/meals/:id — logged days keep what was added from it
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = Number(req.params.id)
  const r = db.prepare('DELETE FROM meals WHERE id = ?').run(id)
  if (r.changes === 0) {
    res.status(404).json({ error: 'Meal not found' })
    return
  }
  res.json({ deleted: true, id })
})

// POST /api/meals/:id/log — body { date?, portions? }. Adds one line to the day's food log with the
// calories and protein for those portions, copied now, so editing the meal later never changes it.
router.post('/:id/log', (req: Request, res: Response) => {
  const db = getDb()
  const m = db.prepare('SELECT * FROM meals WHERE id = ?').get(Number(req.params.id)) as MealRow | undefined
  if (!m) {
    res.status(404).json({ error: 'Meal not found' })
    return
  }
  const portions = req.body?.portions === undefined || req.body.portions === '' ? 1 : num(req.body.portions)
  if (portions === null || portions <= 0 || portions > 50) {
    res.status(400).json({ error: 'portions must be more than 0 and at most 50' })
    return
  }
  const date = typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date)
    ? req.body.date
    : new Date().toISOString().slice(0, 10)
  if (db.prepare('SELECT 1 FROM food_days WHERE date = ?').get(date)) {
    res.status(409).json({ error: 'This day is saved. Reopen it to make changes.' })
    return
  }
  const t = totals(getIngredients(db, m.id), m.servings)
  const label = portions === 1 ? m.name : `${m.name} ×${round(portions, 2)}`
  const result = db
    .prepare('INSERT INTO food_entries (date, name, kcal, protein_g, grams_qty) VALUES (?, ?, ?, ?, NULL)')
    .run(date, label, round(t.kcal_per_serving * portions, 0), round(t.protein_per_serving * portions, 1))
  res.status(201).json(db.prepare('SELECT * FROM food_entries WHERE id = ?').get(result.lastInsertRowid))
})

export default router
