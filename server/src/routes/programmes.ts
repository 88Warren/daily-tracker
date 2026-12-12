import { Router, Request, Response } from 'express'
import type Database from 'better-sqlite3'
import { getDb } from '../db/database'

const router = Router()

const MAX_DAYS = 7
const MAX_SLOTS = 8

interface ProgrammeDay {
  name: string
  exercises: string[]
}

interface ProgrammeRow {
  id: number
  name: string
  days: string
  active: number
}

function toJson(r: ProgrammeRow) {
  return { id: r.id, name: r.name, active: r.active === 1, days: JSON.parse(r.days) as ProgrammeDay[] }
}

function cleanName(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

// Returns a cleaned copy of days, or null when the shape is invalid
function cleanDays(v: unknown): ProgrammeDay[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_DAYS) return null
  const out: ProgrammeDay[] = []
  for (const d of v) {
    const name = cleanName(d?.name, 40)
    if (!name || !Array.isArray(d?.exercises) || d.exercises.length > MAX_SLOTS) return null
    if (!d.exercises.every((e: unknown) => typeof e === 'string')) return null
    out.push({
      name,
      exercises: Array.from({ length: MAX_SLOTS }, (_, i) => cleanName(d.exercises[i], 80)),
    })
  }
  return out
}

function get(db: Database.Database, id: number): ProgrammeRow | undefined {
  return db.prepare('SELECT * FROM workout_programmes WHERE id = ?').get(id) as ProgrammeRow | undefined
}

// GET /api/programmes
router.get('/', (_req: Request, res: Response) => {
  const db = getDb()
  const rows = db.prepare('SELECT * FROM workout_programmes ORDER BY id').all() as ProgrammeRow[]
  res.json({ programmes: rows.map(toJson) })
})

// POST /api/programmes — body { name, days }. The first programme becomes active.
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const name = cleanName(req.body?.name, 60)
  const days = cleanDays(req.body?.days)
  if (!name || !days) {
    res.status(400).json({ error: 'A name and 1-7 named days are required' })
    return
  }
  const count = (db.prepare('SELECT COUNT(*) AS n FROM workout_programmes').get() as { n: number }).n
  const result = db
    .prepare('INSERT INTO workout_programmes (name, days, active) VALUES (?, ?, ?)')
    .run(name, JSON.stringify(days), count === 0 ? 1 : 0)
  res.status(201).json(toJson(get(db, Number(result.lastInsertRowid))!))
})

// PUT /api/programmes/:id — body { name?, days? }
router.put('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = Number(req.params.id)
  const row = get(db, id)
  if (!row) {
    res.status(404).json({ error: 'Programme not found' })
    return
  }
  let name = row.name
  let days = row.days
  if (req.body?.name !== undefined) {
    name = cleanName(req.body.name, 60)
    if (!name) {
      res.status(400).json({ error: 'Name cannot be empty' })
      return
    }
  }
  if (req.body?.days !== undefined) {
    const cleaned = cleanDays(req.body.days)
    if (!cleaned) {
      res.status(400).json({ error: 'Days must be 1-7 named days with up to 8 exercises' })
      return
    }
    days = JSON.stringify(cleaned)
  }
  db.prepare('UPDATE workout_programmes SET name = ?, days = ? WHERE id = ?').run(name, days, id)
  res.json(toJson(get(db, id)!))
})

// POST /api/programmes/:id/activate
router.post('/:id/activate', (req: Request, res: Response) => {
  const db = getDb()
  const id = Number(req.params.id)
  if (!get(db, id)) {
    res.status(404).json({ error: 'Programme not found' })
    return
  }
  db.transaction(() => {
    db.prepare('UPDATE workout_programmes SET active = 0').run()
    db.prepare('UPDATE workout_programmes SET active = 1 WHERE id = ?').run(id)
  })()
  res.json({ id, active: true })
})

// DELETE /api/programmes/:id — the last programme cannot be deleted
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = Number(req.params.id)
  const row = get(db, id)
  if (!row) {
    res.status(404).json({ error: 'Programme not found' })
    return
  }
  const count = (db.prepare('SELECT COUNT(*) AS n FROM workout_programmes').get() as { n: number }).n
  if (count <= 1) {
    res.status(400).json({ error: 'You need at least one programme' })
    return
  }
  db.transaction(() => {
    db.prepare('DELETE FROM workout_programmes WHERE id = ?').run(id)
    if (row.active === 1) {
      db.prepare('UPDATE workout_programmes SET active = 1 WHERE id = (SELECT MIN(id) FROM workout_programmes)').run()
    }
  })()
  res.json({ deleted: true, id })
})

export default router
