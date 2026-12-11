import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

// GET /api/workouts?date=2025-01-01
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const date = (req.query.date as string) || new Date().toISOString().slice(0, 10)
  const sets = db
    .prepare('SELECT * FROM workout_sets WHERE date = ? ORDER BY created_at')
    .all(date)
  res.json({ date, sets })
})

// GET /api/workouts/history?exercise=Front+Squat&limit=20
// Returns the last N sets for an exercise across all dates (for "last time" hint)
router.get('/history', (req: Request, res: Response) => {
  const db = getDb()
  const { exercise, limit } = req.query as { exercise: string; limit?: string }
  if (!exercise) {
    res.status(400).json({ error: 'exercise query param required' })
    return
  }
  const rows = db
    .prepare(`
      SELECT * FROM workout_sets
      WHERE exercise = ?
      ORDER BY date DESC, created_at DESC
      LIMIT ?
    `)
    .all(exercise, Number(limit) || 10)
  res.json({ exercise, sets: rows })
})

// GET /api/workouts/range?start=2025-01-01&end=2025-01-31
router.get('/range', (req: Request, res: Response) => {
  const db = getDb()
  const { start, end } = req.query as { start: string; end: string }
  if (!start || !end) {
    res.status(400).json({ error: 'start and end query params required' })
    return
  }
  const sets = db
    .prepare('SELECT * FROM workout_sets WHERE date >= ? AND date <= ? ORDER BY date, created_at')
    .all(start, end)
  res.json({ start, end, sets })
})

// POST /api/workouts — log a set
// Body: { date?, exercise, kg?, reps }
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const { date, exercise, kg, reps } = req.body as {
    date?: string
    exercise: string
    kg?: number
    reps: number
  }
  if (!exercise || reps === undefined) {
    res.status(400).json({ error: 'exercise and reps are required' })
    return
  }
  const entryDate = date || new Date().toISOString().slice(0, 10)
  const result = db
    .prepare('INSERT INTO workout_sets (date, exercise, kg, reps) VALUES (?, ?, ?, ?)')
    .run(entryDate, exercise, kg ?? null, reps)
  const row = db.prepare('SELECT * FROM workout_sets WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json(row)
})

// DELETE /api/workouts/:id
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT id FROM workout_sets WHERE id = ?').get(id)
  if (!existing) {
    res.status(404).json({ error: 'Workout set not found' })
    return
  }
  db.prepare('DELETE FROM workout_sets WHERE id = ?').run(id)
  res.json({ deleted: true, id: Number(id) })
})

export default router
