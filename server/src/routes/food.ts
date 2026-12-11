import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

// GET /api/food?date=2025-01-01  — entries for a specific day
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const date = (req.query.date as string) || new Date().toISOString().slice(0, 10)
  const entries = db
    .prepare('SELECT * FROM food_entries WHERE date = ? ORDER BY created_at')
    .all(date)
  res.json({ date, entries })
})

// GET /api/food/all  — full food library (distinct saved items, latest per name)
router.get('/all', (_req: Request, res: Response) => {
  const db = getDb()
  const entries = db
    .prepare(`SELECT * FROM food_entries ORDER BY name COLLATE NOCASE, created_at DESC`)
    .all()
  res.json({ entries })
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
  if (!name || kcal === undefined || protein_g === undefined) {
    res.status(400).json({ error: 'name, kcal and protein_g are required' })
    return
  }
  const entryDate = date || new Date().toISOString().slice(0, 10)
  const result = db
    .prepare('INSERT INTO food_entries (date, name, kcal, protein_g, grams_qty) VALUES (?, ?, ?, ?, ?)')
    .run(entryDate, name, kcal, protein_g, grams_qty ?? null)
  const row = db.prepare('SELECT * FROM food_entries WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json(row)
})

// PATCH /api/food/:id — update name, grams_qty, kcal, protein_g
router.patch('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT * FROM food_entries WHERE id = ?').get(id) as Record<string, unknown> | undefined
  if (!existing) {
    res.status(404).json({ error: 'Food entry not found' })
    return
  }
  const { name, kcal, protein_g, grams_qty } = req.body as {
    name?: string
    kcal?: number
    protein_g?: number
    grams_qty?: number
  }
  db.prepare(`
    UPDATE food_entries
    SET name = COALESCE(?, name),
        kcal = COALESCE(?, kcal),
        protein_g = COALESCE(?, protein_g),
        grams_qty = COALESCE(?, grams_qty)
    WHERE id = ?
  `).run(name ?? null, kcal ?? null, protein_g ?? null, grams_qty ?? null, id)
  const row = db.prepare('SELECT * FROM food_entries WHERE id = ?').get(id)
  res.json(row)
})

// DELETE /api/food/:id
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT id FROM food_entries WHERE id = ?').get(id)
  if (!existing) {
    res.status(404).json({ error: 'Food entry not found' })
    return
  }
  db.prepare('DELETE FROM food_entries WHERE id = ?').run(id)
  res.json({ deleted: true, id: Number(id) })
})

export default router
