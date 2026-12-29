import { Router, Request, Response } from 'express'
import type Database from 'better-sqlite3'
import { getDb } from '../db/database'

const router = Router()

function capitalise(name: string): string {
  const t = name.trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

function isConfirmed(db: Database.Database, date: string): boolean {
  return db.prepare('SELECT 1 FROM food_days WHERE date = ?').get(date) !== undefined
}

// Remember these values so the food pre-fills on any later day.
// Never touches food_entries, so earlier days are unchanged.
function upsertLibrary(
  db: Database.Database,
  f: { name: string; kcal: number; protein_g: number; grams_qty: number | null; fat_g: number | null; carbs_g: number | null },
): void {
  db.prepare(`
    INSERT INTO food_library (name, grams_qty, kcal, protein_g, fat_g, carbs_g)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      grams_qty = excluded.grams_qty,
      kcal = excluded.kcal,
      protein_g = excluded.protein_g,
      fat_g = excluded.fat_g,
      carbs_g = excluded.carbs_g,
      updated_at = datetime('now')
  `).run(f.name, f.grams_qty, f.kcal, f.protein_g, f.fat_g, f.carbs_g)
}

/**
 * Fat or carbs from a request: undefined when not sent, null when cleared or not known, or grams.
 * 'bad' when it is not a sensible number.
 */
function grams(v: unknown): number | null | undefined | 'bad' {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 && n <= 2000 ? Math.round(n * 10) / 10 : 'bad'
}

// GET /api/food?date=2025-01-01  — entries for a specific day
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const date = (req.query.date as string) || new Date().toISOString().slice(0, 10)
  const entries = db
    .prepare('SELECT * FROM food_entries WHERE date = ? ORDER BY created_at, id')
    .all(date)
  res.json({ date, entries, confirmed: isConfirmed(db, date) })
})

// GET /api/food/library  — remembered foods used for pre-filling
router.get('/library', (_req: Request, res: Response) => {
  const db = getDb()
  const entries = db
    .prepare('SELECT * FROM food_library ORDER BY name COLLATE NOCASE')
    .all()
  res.json({ entries })
})

// POST /api/food/days/:date/confirm — save the day (locks its entries)
router.post('/days/:date/confirm', (req: Request, res: Response) => {
  const db = getDb()
  const { date } = req.params
  db.prepare('INSERT OR IGNORE INTO food_days (date) VALUES (?)').run(date)
  res.json({ date, confirmed: true })
})

// DELETE /api/food/days/:date/confirm — reopen a saved day
router.delete('/days/:date/confirm', (req: Request, res: Response) => {
  const db = getDb()
  const { date } = req.params
  db.prepare('DELETE FROM food_days WHERE date = ?').run(date)
  res.json({ date, confirmed: false })
})

// POST /api/food — add a food entry
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const { date, name, kcal, protein_g, grams_qty } = req.body as {
    date?: string
    name: string
    kcal: number
    protein_g: number
    grams_qty?: number
  }
  if (!name || !name.trim() || kcal === undefined || protein_g === undefined) {
    res.status(400).json({ error: 'name, kcal and protein_g are required' })
    return
  }
  const fat = grams(req.body?.fat_g)
  const carbs = grams(req.body?.carbs_g)
  if (fat === 'bad' || carbs === 'bad') {
    res.status(400).json({ error: 'fat_g and carbs_g must be grams from 0 to 2000' })
    return
  }

  const entryDate = date || new Date().toISOString().slice(0, 10)
  if (isConfirmed(db, entryDate)) {
    res.status(409).json({ error: 'This day is saved. Reopen it to make changes.' })
    return
  }

  const cleanName = capitalise(name)
  const qty = grams_qty ?? null
  const result = db
    .prepare('INSERT INTO food_entries (date, name, kcal, protein_g, grams_qty, fat_g, carbs_g) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(entryDate, cleanName, kcal, protein_g, qty, fat ?? null, carbs ?? null)
  upsertLibrary(db, { name: cleanName, kcal, protein_g, grams_qty: qty, fat_g: fat ?? null, carbs_g: carbs ?? null })

  const row = db.prepare('SELECT * FROM food_entries WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json(row)
})

// PATCH /api/food/:id — update name, grams_qty, kcal, protein_g
router.patch('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params

  const existing = db.prepare('SELECT * FROM food_entries WHERE id = ?').get(id) as
    | { date: string; name: string; kcal: number; protein_g: number; grams_qty: number | null; fat_g: number | null; carbs_g: number | null }
    | undefined
  if (!existing) {
    res.status(404).json({ error: 'Food entry not found' })
    return
  }
  if (isConfirmed(db, existing.date)) {
    res.status(409).json({ error: 'This day is saved. Reopen it to make changes.' })
    return
  }

  const { name, kcal, protein_g, grams_qty } = req.body as {
    name?: string
    kcal?: number
    protein_g?: number
    grams_qty?: number
  }

  const fat = grams(req.body?.fat_g)
  const carbs = grams(req.body?.carbs_g)
  if (fat === 'bad' || carbs === 'bad') {
    res.status(400).json({ error: 'fat_g and carbs_g must be grams from 0 to 2000' })
    return
  }
  const next = {
    name: name !== undefined && name.trim() ? capitalise(name) : existing.name,
    kcal: kcal ?? existing.kcal,
    protein_g: protein_g ?? existing.protein_g,
    grams_qty: grams_qty ?? existing.grams_qty,
    // Sent as null (or empty) clears them; not sent keeps them
    fat_g: fat === undefined ? existing.fat_g : fat,
    carbs_g: carbs === undefined ? existing.carbs_g : carbs,
  }
  db.prepare('UPDATE food_entries SET name = ?, kcal = ?, protein_g = ?, grams_qty = ?, fat_g = ?, carbs_g = ? WHERE id = ?')
    .run(next.name, next.kcal, next.protein_g, next.grams_qty, next.fat_g, next.carbs_g, id)
  upsertLibrary(db, next)

  const row = db.prepare('SELECT * FROM food_entries WHERE id = ?').get(id)
  res.json(row)
})

// DELETE /api/food/:id
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT id, date FROM food_entries WHERE id = ?').get(id) as
    | { id: number; date: string }
    | undefined
  if (!existing) {
    res.status(404).json({ error: 'Food entry not found' })
    return
  }
  if (isConfirmed(db, existing.date)) {
    res.status(409).json({ error: 'This day is saved. Reopen it to make changes.' })
    return
  }
  db.prepare('DELETE FROM food_entries WHERE id = ?').run(id)
  res.json({ deleted: true, id: Number(id) })
})

export default router
