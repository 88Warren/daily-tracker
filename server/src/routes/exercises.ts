import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

type Unit = 'reps' | 'seconds'

const BODY_PARTS = ['Back', 'Chest', 'Abs', 'Delts', 'Rear delts', 'Biceps', 'Triceps', 'Glutes', 'Quads', 'Hamstrings', 'Calves']

// Keeps only known muscle groups, once each, in the standard order
function cleanParts(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return BODY_PARTS.filter((p) => v.includes(p))
}

function posInt(v: unknown, fallback: number, max: number): number {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= 1 && n <= max ? n : fallback
}

function cleanName(v: unknown): string {
  return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, 80) : ''
}

function cleanUnit(v: unknown, fallback: Unit = 'reps'): Unit {
  return v === 'seconds' ? 'seconds' : v === 'reps' ? 'reps' : fallback
}

function cleanKg(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** Whether the name appears in any logged set (as the exercise or a superset partner) or in a programme slot. */
function isUsed(name: string): boolean {
  const db = getDb()
  if (db.prepare('SELECT 1 FROM workout_sets WHERE exercise = ? OR superset_with = ? LIMIT 1').get(name, name)) return true
  const programmes = db.prepare('SELECT days FROM workout_programmes').all() as Array<{ days: string }>
  for (const p of programmes) {
    try {
      for (const d of JSON.parse(p.days) as Array<{ exercises?: unknown }>) {
        if (Array.isArray(d.exercises) && d.exercises.includes(name)) return true
      }
    } catch { /* ignore a programme with unreadable days */ }
  }
  return false
}

/** Points every logged set (and superset partner) and programme slot at `to` instead of `from`. */
function renameReferences(from: string, to: string) {
  const db = getDb()
  db.prepare('UPDATE workout_sets SET exercise = ? WHERE exercise = ?').run(to, from)
  db.prepare('UPDATE workout_sets SET superset_with = ? WHERE superset_with = ?').run(to, from)
  const programmes = db.prepare('SELECT id, days FROM workout_programmes').all() as Array<{ id: number; days: string }>
  for (const p of programmes) {
    let changed = false
    let days: Array<{ exercises?: unknown }>
    try { days = JSON.parse(p.days) } catch { continue }
    for (const d of days) {
      if (!Array.isArray(d.exercises)) continue
      d.exercises = d.exercises.map((x) => {
        if (x === from) { changed = true; return to }
        return x
      })
    }
    if (changed) db.prepare('UPDATE workout_programmes SET days = ? WHERE id = ?').run(JSON.stringify(days), p.id)
  }
}

/** Takes a name out of the exercise list: its own settings go, and a built-in name is hidden. */
function dropFromList(name: string, builtin: boolean) {
  const db = getDb()
  db.prepare('DELETE FROM custom_exercises WHERE name = ?').run(name)
  db.prepare('DELETE FROM exercise_body_parts WHERE name = ?').run(name)
  if (builtin) db.prepare('INSERT OR IGNORE INTO hidden_exercises (name) VALUES (?)').run(name)
}

// GET /api/exercises — user-created exercises, plus built-in names that have been renamed away
router.get('/', (_req: Request, res: Response) => {
  const db = getDb()
  const exercises = db.prepare('SELECT * FROM custom_exercises ORDER BY name COLLATE NOCASE').all()
  const hidden = (db.prepare('SELECT name FROM hidden_exercises').all() as Array<{ name: string }>).map((r) => r.name)
  const tagRows = db.prepare('SELECT name, parts FROM exercise_body_parts').all() as Array<{ name: string; parts: string }>
  const body_parts: Record<string, string[]> = {}
  for (const r of tagRows) body_parts[r.name] = r.parts ? r.parts.split(',') : []
  res.json({ exercises, hidden, body_parts })
})

// GET /api/exercises/used — every exercise name that appears in logged sets (including as a
// superset partner) or in a programme, so none of them can be missing from the exercise list
router.get('/used', (_req: Request, res: Response) => {
  const db = getDb()
  const used = new Map<string, { name: string; count: number; last_date: string | null; last_kg: number | null; last_reps: number | null }>()
  const entry = (name: string) => {
    let e = used.get(name)
    if (!e) { e = { name, count: 0, last_date: null, last_kg: null, last_reps: null }; used.set(name, e) }
    return e
  }

  const logged = db.prepare(`
    SELECT exercise AS name, COUNT(*) AS n, MAX(date) AS last_date FROM workout_sets
    WHERE exercise IS NOT NULL AND TRIM(exercise) <> '' GROUP BY exercise
  `).all() as Array<{ name: string; n: number; last_date: string }>
  for (const r of logged) { const e = entry(r.name); e.count = r.n; e.last_date = r.last_date }

  // Most recent set of each exercise, for a sensible starting weight and reps
  const latest = db.prepare(`
    SELECT w.exercise AS name, w.kg, w.reps FROM workout_sets w
    WHERE w.id = (SELECT w2.id FROM workout_sets w2 WHERE w2.exercise = w.exercise ORDER BY w2.date DESC, w2.id DESC LIMIT 1)
  `).all() as Array<{ name: string; kg: number | null; reps: number }>
  for (const r of latest) { const e = used.get(r.name); if (e) { e.last_kg = r.kg; e.last_reps = r.reps } }

  const partners = db.prepare(`
    SELECT superset_with AS name FROM workout_sets
    WHERE superset_with IS NOT NULL AND TRIM(superset_with) <> '' GROUP BY superset_with
  `).all() as Array<{ name: string }>
  for (const r of partners) entry(r.name)

  const programmes = db.prepare('SELECT days FROM workout_programmes').all() as Array<{ days: string }>
  for (const p of programmes) {
    try {
      for (const d of JSON.parse(p.days) as Array<{ exercises?: unknown }>) {
        for (const x of Array.isArray(d.exercises) ? d.exercises : []) {
          if (typeof x === 'string' && x.trim()) entry(x)
        }
      }
    } catch { /* ignore a programme with unreadable days */ }
  }

  const exercises = Array.from(used.values()).sort((a, b) => a.name.localeCompare(b.name))
  res.json({ exercises })
})

// POST /api/exercises — body { name, sets?, reps?, kg?, unit? }
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const name = cleanName(req.body?.name)
  if (!name) {
    res.status(400).json({ error: 'name is required' })
    return
  }
  try {
    const result = db
      .prepare('INSERT INTO custom_exercises (name, sets, reps, kg, unit) VALUES (?, ?, ?, ?, ?)')
      .run(name, posInt(req.body?.sets, 3, 20), posInt(req.body?.reps, 10, 600), cleanKg(req.body?.kg), cleanUnit(req.body?.unit))
    res.status(201).json(db.prepare('SELECT * FROM custom_exercises WHERE id = ?').get(result.lastInsertRowid))
  } catch (e) {
    if ((e as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'That exercise already exists' })
      return
    }
    throw e
  }
})

// PUT /api/exercises/edit — change any exercise, built-in or not.
// Body: { name, new_name?, sets?, reps?, kg?, unit?, builtin?, body_parts? }
// Renaming also renames it in logged sets (and superset partners) and in every programme, so
// nothing is orphaned. Built-in names (builtin: true) are hidden from the list after a rename.
router.put('/edit', (req: Request, res: Response) => {
  const db = getDb()
  const name = cleanName(req.body?.name)
  const newName = cleanName(req.body?.new_name) || name
  if (!name) {
    res.status(400).json({ error: 'name is required' })
    return
  }
  const renaming = newName !== name

  if (renaming) {
    // Another exercise already using the new name (case-insensitive) would be silently merged
    const clash = db.prepare(`
      SELECT 1 FROM custom_exercises WHERE name = ? COLLATE NOCASE AND name <> ? COLLATE NOCASE
      UNION SELECT 1 FROM workout_sets WHERE exercise = ? COLLATE NOCASE AND exercise <> ? COLLATE NOCASE
      UNION SELECT 1 FROM workout_sets WHERE superset_with = ? COLLATE NOCASE AND superset_with <> ? COLLATE NOCASE
    `).get(newName, name, newName, name, newName, name)
    if (clash) {
      res.status(409).json({ error: 'That exercise already exists' })
      return
    }
  }

  const existing = db.prepare('SELECT * FROM custom_exercises WHERE name = ?').get(name) as
    | { id: number; sets: number; reps: number; kg: number | null; unit: string }
    | undefined

  const sets = posInt(req.body?.sets, existing?.sets ?? 3, 20)
  const reps = posInt(req.body?.reps, existing?.reps ?? 10, 600)
  const kg = req.body && 'kg' in req.body ? cleanKg(req.body.kg) : existing?.kg ?? null
  const unit = cleanUnit(req.body?.unit, (existing?.unit as Unit) ?? 'reps')

  const run = db.transaction(() => {
    if (existing) {
      db.prepare('UPDATE custom_exercises SET name = ?, sets = ?, reps = ?, kg = ?, unit = ? WHERE id = ?')
        .run(newName, sets, reps, kg, unit, existing.id)
    } else {
      db.prepare('INSERT INTO custom_exercises (name, sets, reps, kg, unit) VALUES (?, ?, ?, ?, ?)')
        .run(newName, sets, reps, kg, unit)
    }
    if (Array.isArray(req.body?.body_parts)) {
      db.prepare(`INSERT INTO exercise_body_parts (name, parts) VALUES (?, ?)
                  ON CONFLICT(name) DO UPDATE SET parts = excluded.parts`)
        .run(newName, cleanParts(req.body.body_parts).join(','))
    }
    if (!renaming) return
    // Muscle groups follow the exercise to its new name (unless new ones were just saved above)
    const oldTags = db.prepare('SELECT parts FROM exercise_body_parts WHERE name = ?').get(name) as { parts: string } | undefined
    if (oldTags) {
      db.prepare('DELETE FROM exercise_body_parts WHERE name = ?').run(name)
      db.prepare('INSERT OR IGNORE INTO exercise_body_parts (name, parts) VALUES (?, ?)').run(newName, oldTags.parts)
    }
    if (req.body?.builtin === true) {
      db.prepare('INSERT OR IGNORE INTO hidden_exercises (name) VALUES (?)').run(name)
    }
    db.prepare('UPDATE workout_sets SET exercise = ? WHERE exercise = ?').run(newName, name)
    db.prepare('UPDATE workout_sets SET superset_with = ? WHERE superset_with = ?').run(newName, name)
    const programmes = db.prepare('SELECT id, days FROM workout_programmes').all() as Array<{ id: number; days: string }>
    for (const p of programmes) {
      let changed = false
      let days: Array<{ exercises?: unknown }>
      try { days = JSON.parse(p.days) } catch { continue }
      for (const d of days) {
        if (!Array.isArray(d.exercises)) continue
        d.exercises = d.exercises.map((x) => {
          if (x === name) { changed = true; return newName }
          return x
        })
      }
      if (changed) db.prepare('UPDATE workout_programmes SET days = ? WHERE id = ?').run(JSON.stringify(days), p.id)
    }
  })
  run()

  res.json(db.prepare('SELECT * FROM custom_exercises WHERE name = ?').get(newName))
})

// POST /api/exercises/remove — body { name, builtin? }. Removes an exercise that has never been used.
// One with logged sets or a place in a programme is refused: merge it into another exercise instead.
router.post('/remove', (req: Request, res: Response) => {
  const name = cleanName(req.body?.name)
  if (!name) {
    res.status(400).json({ error: 'name is required' })
    return
  }
  if (isUsed(name)) {
    res.status(409).json({ error: 'This exercise has logged sets or is in a programme. Merge it into another exercise instead.', used: true })
    return
  }
  getDb().transaction(() => dropFromList(name, req.body?.builtin === true))()
  res.json({ removed: true, name })
})

// POST /api/exercises/merge — body { from, into, builtin? }. For duplicates: everything logged under `from`
// (sets, superset partners, programme slots) moves to `into`, then `from` is removed from the list.
router.post('/merge', (req: Request, res: Response) => {
  const from = cleanName(req.body?.from)
  const into = cleanName(req.body?.into)
  if (!from || !into) {
    res.status(400).json({ error: 'from and into are required' })
    return
  }
  if (from.toLowerCase() === into.toLowerCase()) {
    res.status(400).json({ error: 'Choose a different exercise to merge into' })
    return
  }
  const db = getDb()
  const sets = db.transaction(() => {
    const moved = (db.prepare('SELECT COUNT(*) AS n FROM workout_sets WHERE exercise = ? OR superset_with = ?').get(from, from) as { n: number }).n
    renameReferences(from, into)
    dropFromList(from, req.body?.builtin === true)
    return moved
  })()
  res.json({ merged: true, from, into, sets_moved: sets })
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
