import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

function posInt(v: unknown, fallback: number, max: number): number {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= 1 && n <= max ? n : fallback
}

// GET /api/exercises — user-created exercises
router.get('/', (_req: Request, res: Response) => {
  const db = getDb()
  const exercises = db.prepare('SELECT * FROM custom_exercises ORDER BY name COLLATE NOCASE').all()
  res.json({ exercises })
})

// POST /api/exercises — body { name, sets?, reps?, kg? }
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const raw = req.body?.name
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 80) : ''
  if (!name) {
    res.status(400).json({ error: 'name is required' })
    return
  }
  const kgNum = req.body?.kg === null || req.body?.kg === undefined || req.body?.kg === '' ? null : Number(req.body.kg)
  const kg = kgNum !== null && Number.isFinite(kgNum) && kgNum >= 0 ? kgNum : null
  const sets = posInt(req.body?.sets, 3, 20)
  const reps = posInt(req.body?.reps, 10, 200)
  try {
    const result = db
      .prepare('INSERT INTO custom_exercises (name, sets, reps, kg) VALUES (?, ?, ?, ?)')
      .run(name, sets, reps, kg)
    res.status(201).json(db.prepare('SELECT * FROM custom_exercises WHERE id = ?').get(result.lastInsertRowid))
  } catch (e) {
    if ((e as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'That exercise already exists' })
      return
    }
    throw e
  }
})

// DELETE /api/exercises/:id — logged sets and programmes are not touched
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = Number(req.params.id)
  const result = db.prepare('DELETE FROM custom_exercises WHERE id = ?').run(id)
  if (result.changes === 0) {
    res.status(404).json({ error: 'Exercise not found' })
    return
  }
  res.json({ deleted: true, id })
})

export default router
