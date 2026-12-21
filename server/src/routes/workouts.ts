import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

import type Database from 'better-sqlite3'

const router = Router()

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function getDay(db: Database.Database, date: string): { note: string | null; confirmed_at: string | null } | undefined {
  return db.prepare('SELECT note, confirmed_at FROM workout_days WHERE date = ?').get(date) as
    | { note: string | null; confirmed_at: string | null }
    | undefined
}

function isConfirmed(db: Database.Database, date: string): boolean {
  return !!getDay(db, date)?.confirmed_at
}

// GET /api/workouts?date=2025-01-01
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const date = (req.query.date as string) || new Date().toISOString().slice(0, 10)
  const sets = db
    .prepare('SELECT * FROM workout_sets WHERE date = ? ORDER BY created_at')
    .all(date)
  const day = getDay(db, date)
  res.json({ date, sets, note: day?.note ?? '', confirmed: !!day?.confirmed_at })
})

// GET /api/workouts/days?start=&end= — saved (confirmed) days with their sets and notes
router.get('/days', (req: Request, res: Response) => {
  const db = getDb()
  const { start, end } = req.query as { start: string; end: string }
  if (!start || !end) {
    res.status(400).json({ error: 'start and end query params required' })
    return
  }
  const days = db
    .prepare(`
      SELECT date, note FROM workout_days
      WHERE confirmed_at IS NOT NULL AND date >= ? AND date <= ?
      ORDER BY date DESC
    `)
    .all(start, end) as Array<{ date: string; note: string | null }>
  const setStmt = db.prepare('SELECT * FROM workout_sets WHERE date = ? ORDER BY created_at, id')
  res.json({
    start,
    end,
    days: days.map((d) => ({ date: d.date, note: d.note ?? '', sets: setStmt.all(d.date) })),
  })
})

// PUT /api/workouts/days/:date/note — save the day's remarks
router.put('/days/:date/note', (req: Request, res: Response) => {
  const db = getDb()
  const date = String(req.params.date)
  if (!DATE_RE.test(date)) {
    res.status(400).json({ error: 'Invalid date' })
    return
  }
  if (isConfirmed(db, date)) {
    res.status(409).json({ error: 'Day is saved. Reopen it to make changes.' })
    return
  }
  const note = String((req.body as { note?: string }).note ?? '').trim()
  db.prepare(`
    INSERT INTO workout_days (date, note) VALUES (?, ?)
    ON CONFLICT(date) DO UPDATE SET note = excluded.note
  `).run(date, note)
  res.json({ date, note })
})

// POST /api/workouts/days/:date/confirm — save the day (locks its sets)
// Body: { note? }. Marks the weights session done when any sets were logged.
router.post('/days/:date/confirm', (req: Request, res: Response) => {
  const db = getDb()
  const date = String(req.params.date)
  if (!DATE_RE.test(date)) {
    res.status(400).json({ error: 'Invalid date' })
    return
  }
  const body = req.body as { note?: string }
  const existing = getDay(db, date)
  const note = body.note !== undefined ? String(body.note).trim() : (existing?.note ?? '')
  const setCount = (db.prepare('SELECT COUNT(*) AS n FROM workout_sets WHERE date = ?').get(date) as { n: number }).n
  if (setCount === 0 && !note) {
    res.status(400).json({ error: 'Log a set or add a note before saving the day' })
    return
  }
  const save = db.transaction(() => {
    db.prepare(`
      INSERT INTO workout_days (date, note, confirmed_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(date) DO UPDATE SET note = excluded.note, confirmed_at = datetime('now')
    `).run(date, note)
    if (setCount > 0) {
      db.prepare(`
        INSERT INTO habit_logs (date, habit_key, value) VALUES (?, 'weights_session', 1)
        ON CONFLICT(date, habit_key) DO UPDATE SET value = 1
      `).run(date)
    }
  })
  save()
  res.json({ date, confirmed: true, note })
})

// DELETE /api/workouts/days/:date/confirm — reopen a saved day
router.delete('/days/:date/confirm', (req: Request, res: Response) => {
  const db = getDb()
  const date = String(req.params.date)
  if (!DATE_RE.test(date)) {
    res.status(400).json({ error: 'Invalid date' })
    return
  }
  const reopen = db.transaction(() => {
    db.prepare('UPDATE workout_days SET confirmed_at = NULL WHERE date = ?').run(date)
    db.prepare("UPDATE habit_logs SET value = 0 WHERE date = ? AND habit_key = 'weights_session'").run(date)
  })
  reopen()
  res.json({ date, confirmed: false })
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

// GET /api/workouts/best?before=2025-01-31
// For every exercise, its best set logged before that date. Normally that is the heaviest
// (bodyweight counts as lightest). For assisted exercises (name contains "assisted") the weight
// is the help given, so the best is the lightest, with bodyweight (no help) beating any weight.
// Ties on weight go to the set with more reps, then to the earlier date.
const isAssisted = (exercise: string) => /\bassisted\b/i.test(exercise)

router.get('/best', (req: Request, res: Response) => {
  const db = getDb()
  const before = (req.query.before as string) || new Date().toISOString().slice(0, 10)
  if (!DATE_RE.test(before)) {
    res.status(400).json({ error: 'before must be YYYY-MM-DD' })
    return
  }
  const rows = db
    .prepare('SELECT exercise, date, kg, reps FROM workout_sets WHERE date < ? ORDER BY date, id')
    .all(before) as Array<{ exercise: string; date: string; kg: number | null; reps: number }>
  const best: Record<string, { date: string; kg: number | null; reps: number; assisted: boolean }> = {}
  for (const r of rows) {
    const assisted = isAssisted(r.exercise)
    // Higher score is better. Bodyweight (null or 0 help) is the goal on assisted exercises.
    const score = (kg: number | null) => (assisted ? -(kg ?? 0) : kg ?? -1)
    const cur = best[r.exercise]
    const better = cur && score(r.kg) > score(cur.kg)
    const moreReps = cur && score(r.kg) === score(cur.kg) && r.reps > cur.reps
    if (!cur || better || moreReps) best[r.exercise] = { date: r.date, kg: r.kg, reps: r.reps, assisted }
  }
  res.json({ before, best })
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
  const { date, exercise, kg, reps, superset_with, superset_kg, superset_reps, single_leg } = req.body as {
    date?: string
    exercise: string
    kg?: number
    reps: number
    superset_with?: string
    superset_kg?: number
    superset_reps?: number
    single_leg?: boolean
  }
  if (!exercise || reps === undefined) {
    res.status(400).json({ error: 'exercise and reps are required' })
    return
  }
  const entryDate = date || new Date().toISOString().slice(0, 10)
  if (isConfirmed(db, entryDate)) {
    res.status(409).json({ error: 'Day is saved. Reopen it to make changes.' })
    return
  }
  const result = db
    .prepare('INSERT INTO workout_sets (date, exercise, kg, reps, superset_with, superset_kg, superset_reps, single_leg) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(entryDate, exercise, kg ?? null, reps, superset_with?.trim() || null, superset_with?.trim() ? (superset_kg ?? null) : null, superset_with?.trim() ? (superset_reps ?? reps) : null, single_leg ? 1 : 0)
  const row = db.prepare('SELECT * FROM workout_sets WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json(row)
})

// DELETE /api/workouts/:id
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT id, date FROM workout_sets WHERE id = ?').get(id) as
    | { id: number; date: string }
    | undefined
  if (!existing) {
    res.status(404).json({ error: 'Workout set not found' })
    return
  }
  if (isConfirmed(db, existing.date)) {
    res.status(409).json({ error: 'Day is saved. Reopen it to make changes.' })
    return
  }
  db.prepare('DELETE FROM workout_sets WHERE id = ?').run(id)
  res.json({ deleted: true, id: Number(id) })
})

export default router
