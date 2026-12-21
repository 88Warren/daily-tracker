import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

// GET /api/activities?date=2025-01-01
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const date = (req.query.date as string) || new Date().toISOString().slice(0, 10)
  const entries = db
    .prepare('SELECT * FROM activity_entries WHERE date = ? ORDER BY created_at')
    .all(date)
  res.json({ date, entries })
})

// GET /api/activities/range?start=2025-01-01&end=2025-01-31
router.get('/range', (req: Request, res: Response) => {
  const db = getDb()
  const { start, end } = req.query as { start: string; end: string }
  if (!start || !end) {
    res.status(400).json({ error: 'start and end query params required' })
    return
  }
  const entries = db
    .prepare('SELECT * FROM activity_entries WHERE date >= ? AND date <= ? ORDER BY date, created_at')
    .all(start, end)
  res.json({ start, end, entries })
})

// POST /api/activities — log an activity
// Body: { date?, type, km, minutes }
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const { date, type, km, minutes } = req.body as {
    date?: string
    type: string
    km: number
    minutes: number
  }
  if (!type) {
    res.status(400).json({ error: 'type is required' })
    return
  }
  const entryDate = date || new Date().toISOString().slice(0, 10)
  const result = db
    .prepare('INSERT INTO activity_entries (date, type, km, minutes) VALUES (?, ?, ?, ?)')
    .run(entryDate, type, km ?? 0, minutes ?? 0)
  const row = db.prepare('SELECT * FROM activity_entries WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json(row)
})

// DELETE /api/activities/:id
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT id, external_id FROM activity_entries WHERE id = ?').get(id) as
    | { id: number; external_id: string | null }
    | undefined
  if (!existing) {
    res.status(404).json({ error: 'Activity not found' })
    return
  }
  db.transaction(() => {
    db.prepare('DELETE FROM activity_entries WHERE id = ?').run(id)
    // An activity synced from the watch stays deleted: remember it so the next sync skips it
    if (existing.external_id) db.prepare('INSERT OR IGNORE INTO ignored_activities (external_id) VALUES (?)').run(existing.external_id)
  })()
  res.json({ deleted: true, id: Number(id) })
})

export default router
