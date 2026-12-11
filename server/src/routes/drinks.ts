import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

// GET /api/drinks?date=2025-01-01
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const date = (req.query.date as string) || new Date().toISOString().slice(0, 10)
  const entries = db
    .prepare('SELECT * FROM drink_entries WHERE date = ? ORDER BY created_at')
    .all(date)

  // Also return this week's unit total and drink-free day count
  const today = new Date(date + 'T12:00:00')
  const dow = (today.getDay() + 6) % 7 // Monday = 0
  const weekStart = new Date(today)
  weekStart.setDate(today.getDate() - dow)
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekStart.getDate() + 6)
  const ws = weekStart.toISOString().slice(0, 10)
  const we = weekEnd.toISOString().slice(0, 10)

  const weeklyUnits = db.prepare(`
    SELECT COALESCE(SUM(units), 0) as total
    FROM drink_entries
    WHERE date >= ? AND date <= ?
  `).get(ws, we) as { total: number }

  // Also add alcohol_units from habit_logs for the week (legacy compat)
  const habitUnits = db.prepare(`
    SELECT COALESCE(SUM(value), 0) as total
    FROM habit_logs
    WHERE habit_key = 'alcohol_units' AND date >= ? AND date <= ?
  `).get(ws, we) as { total: number }

  const drinkFreeDays = db.prepare(`
    SELECT COUNT(*) as count
    FROM habit_logs
    WHERE habit_key = 'drink_free' AND value = 1 AND date >= ? AND date <= ?
  `).get(ws, we) as { count: number }

  res.json({
    date,
    entries,
    week_start: ws,
    week_end: we,
    weekly_units: (weeklyUnits?.total || 0) + (habitUnits?.total || 0),
    drink_free_days: drinkFreeDays?.count || 0,
  })
})

// POST /api/drinks — log a drink
// Body: { date?, name, ml, abv, units }
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const { date, name, ml, abv, units } = req.body as {
    date?: string
    name: string
    ml: number
    abv: number
    units: number
  }
  if (!name || units === undefined) {
    res.status(400).json({ error: 'name and units are required' })
    return
  }
  const entryDate = date || new Date().toISOString().slice(0, 10)
  const result = db
    .prepare('INSERT INTO drink_entries (date, name, ml, abv, units) VALUES (?, ?, ?, ?, ?)')
    .run(entryDate, name, ml ?? 0, abv ?? 0, units)
  const row = db.prepare('SELECT * FROM drink_entries WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json(row)
})

// DELETE /api/drinks/:id
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT id FROM drink_entries WHERE id = ?').get(id)
  if (!existing) {
    res.status(404).json({ error: 'Drink entry not found' })
    return
  }
  db.prepare('DELETE FROM drink_entries WHERE id = ?').run(id)
  res.json({ deleted: true, id: Number(id) })
})

// GET /api/drinks/weekly-units?year=2025 — for yearly alcohol goal
router.get('/weekly-units', (req: Request, res: Response) => {
  const db = getDb()
  const year = (req.query.year as string) || new Date().getFullYear().toString()
  const rows = db.prepare(`
    SELECT strftime('%Y-%W', date) as week, SUM(units) as total
    FROM drink_entries
    WHERE strftime('%Y', date) = ?
    GROUP BY week
    ORDER BY week
  `).all(year) as Array<{ week: string; total: number }>
  res.json({ year, weeks: rows })
})

export default router
