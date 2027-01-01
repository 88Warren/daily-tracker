import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { isoLocal, parseDate, weekBounds } from '../utils/customGoals'

const router = Router()
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
/** What kind of session it was. Weights stay on the builder; these are for everything else. */
export const SESSION_KINDS = ['circuit', 'class', 'hiit', 'hyrox', 'home', 'yoga', 'pilates', 'swim', 'cycle', 'other'] as const

interface SessionRow {
  id: number; date: string; kind: string; name: string
  minutes: number | null; avg_hr: number | null; max_hr: number | null; feeling: number | null; note: string | null
  /** apple_health or garmin for a session that was synced, otherwise null */
  source: string | null
  external_id: string | null
}
interface PartRow { id: number; session_id: number; position: number; label: string; seconds: number | null; detail: string | null }

/** Sessions with their circuit rows (rounds, stations, moves) attached */
function withParts(rows: SessionRow[]) {
  if (rows.length === 0) return []
  const db = getDb()
  const stmt = db.prepare('SELECT * FROM workout_session_parts WHERE session_id = ? ORDER BY position, id')
  return rows.map(({ external_id: _external, ...r }) => ({
    ...r,
    parts: (stmt.all(r.id) as PartRow[]).map((p) => ({ label: p.label, seconds: p.seconds, detail: p.detail ?? '' })),
  }))
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
const blank = (v: unknown) => v === undefined || v === null || v === ''

/** Checks a session body. Every field is optional except the date and type. */
function clean(body: Record<string, unknown>): { error: string } | { value: Omit<SessionRow, 'id' | 'source' | 'external_id'> & { parts: Array<{ label: string; seconds: number | null; detail: string }> } } {
  const date = typeof body.date === 'string' ? body.date : isoLocal(new Date())
  if (!DATE_RE.test(date)) return { error: 'date must be YYYY-MM-DD' }
  if (!SESSION_KINDS.includes(body.kind as typeof SESSION_KINDS[number])) return { error: `kind must be one of: ${SESSION_KINDS.join(', ')}` }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (name.length > 80) return { error: 'name is too long (max 80 characters)' }
  let minutes: number | null = null
  if (!blank(body.minutes)) {
    if (typeof body.minutes !== 'number' || !(body.minutes > 0) || body.minutes > 1000) return { error: 'minutes must be a number above 0' }
    minutes = body.minutes
  }
  const hr = (key: 'avg_hr' | 'max_hr'): number | null | 'bad' => {
    if (blank(body[key])) return null
    return isInt(body[key], 30, 240) ? (body[key] as number) : 'bad'
  }
  const avg_hr = hr('avg_hr'); const max_hr = hr('max_hr')
  if (avg_hr === 'bad' || max_hr === 'bad') return { error: 'Heart rate must be a whole number between 30 and 240' }
  if (avg_hr !== null && max_hr !== null && avg_hr > max_hr) return { error: 'Average heart rate cannot be above the max' }
  let feeling: number | null = null
  if (!blank(body.feeling)) {
    if (!isInt(body.feeling, 1, 5)) return { error: 'feeling must be 1 to 5' }
    feeling = body.feeling
  }
  const note = typeof body.note === 'string' ? body.note.trim() : ''
  if (note.length > 1000) return { error: 'note is too long (max 1000 characters)' }
  const rawParts = body.parts === undefined ? [] : body.parts
  if (!Array.isArray(rawParts) || rawParts.length > 60) return { error: 'parts must be a list of up to 60 rows' }
  const parts: Array<{ label: string; seconds: number | null; detail: string }> = []
  for (const p of rawParts as Array<Record<string, unknown>>) {
    const label = typeof p?.label === 'string' ? p.label.trim() : ''
    if (!label || label.length > 60) return { error: 'Each circuit row needs a name (max 60 characters)' }
    let seconds: number | null = null
    if (!blank(p.seconds)) {
      if (!isInt(p.seconds, 0, 86_400)) return { error: 'A circuit time must be a whole number of seconds' }
      seconds = p.seconds
    }
    const detail = typeof p.detail === 'string' ? p.detail.trim() : ''
    if (detail.length > 80) return { error: 'A circuit row detail is too long (max 80 characters)' }
    parts.push({ label, seconds, detail })
  }
  return { value: { date, kind: body.kind as string, name, minutes, avg_hr, max_hr, feeling, note: note || null, parts } }
}

/** Workouts in the week of a date: weights days plus sessions, which is what the weekly Workouts goal counts */
export function workoutsInWeek(date: string): { start: string; end: string; weights: number; sessions: number; total: number } {
  const db = getDb()
  const { start, end } = weekBounds(parseDate(date))
  const weights = (db.prepare("SELECT COUNT(*) AS n FROM habit_logs WHERE habit_key = 'weights_session' AND value = 1 AND date >= ? AND date <= ?").get(start, end) as { n: number }).n
  const sessions = (db.prepare('SELECT COUNT(*) AS n FROM workout_sessions WHERE date >= ? AND date <= ?').get(start, end) as { n: number }).n
  return { start, end, weights, sessions, total: weights + sessions }
}

// GET /api/workout-sessions?date=YYYY-MM-DD — that day's sessions, and how many workouts the week holds
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const date = isoLocal(parseDate(req.query.date))
  const rows = db.prepare('SELECT * FROM workout_sessions WHERE date = ? ORDER BY id').all(date) as SessionRow[]
  res.json({ date, sessions: withParts(rows), week: workoutsInWeek(date) })
})

// GET /api/workout-sessions/range?start=&end= — sessions newest first, and the days a weights session was done
router.get('/range', (req: Request, res: Response) => {
  const { start, end } = req.query as { start?: string; end?: string }
  if (!start || !end || !DATE_RE.test(start) || !DATE_RE.test(end)) {
    res.status(400).json({ error: 'start and end (YYYY-MM-DD) are required' })
    return
  }
  const db = getDb()
  const rows = db.prepare('SELECT * FROM workout_sessions WHERE date >= ? AND date <= ? ORDER BY date DESC, id DESC').all(start, end) as SessionRow[]
  // The days a weights session was done, so a period's workouts can be counted and listed together
  const weights = db.prepare("SELECT date FROM habit_logs WHERE habit_key = 'weights_session' AND value = 1 AND date >= ? AND date <= ? ORDER BY date DESC").all(start, end) as Array<{ date: string }>
  res.json({ start, end, sessions: withParts(rows), weights_days: weights.map((w) => w.date) })
})

// GET /api/workout-sessions/names — names used before, most recent first, so a DVD or class can be picked again
router.get('/names', (_req: Request, res: Response) => {
  const rows = getDb().prepare(`
    SELECT kind, name, MAX(date) AS last FROM workout_sessions WHERE name <> '' GROUP BY kind, name ORDER BY last DESC LIMIT 40
  `).all() as Array<{ kind: string; name: string }>
  res.json({ names: rows.map((r) => ({ kind: r.kind, name: r.name })) })
})

function save(db: ReturnType<typeof getDb>, id: number | null, v: NonNullable<ReturnType<typeof clean> extends infer R ? R extends { value: infer V } ? V : never : never>): number {
  return db.transaction(() => {
    let sessionId = id
    if (sessionId === null) {
      sessionId = Number(db.prepare('INSERT INTO workout_sessions (date, kind, name, minutes, avg_hr, max_hr, feeling, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(v.date, v.kind, v.name, v.minutes, v.avg_hr, v.max_hr, v.feeling, v.note).lastInsertRowid)
    } else {
      db.prepare('UPDATE workout_sessions SET date = ?, kind = ?, name = ?, minutes = ?, avg_hr = ?, max_hr = ?, feeling = ?, note = ? WHERE id = ?')
        .run(v.date, v.kind, v.name, v.minutes, v.avg_hr, v.max_hr, v.feeling, v.note, sessionId)
      db.prepare('DELETE FROM workout_session_parts WHERE session_id = ?').run(sessionId)
    }
    const insert = db.prepare('INSERT INTO workout_session_parts (session_id, position, label, seconds, detail) VALUES (?, ?, ?, ?, ?)')
    v.parts.forEach((p, i) => insert.run(sessionId, i, p.label, p.seconds, p.detail || null))
    return sessionId
  })()
}

// POST /api/workout-sessions
router.post('/', (req: Request, res: Response) => {
  const c = clean((req.body ?? {}) as Record<string, unknown>)
  if ('error' in c) { res.status(400).json({ error: c.error }); return }
  const db = getDb()
  const id = save(db, null, c.value)
  res.status(201).json(withParts([db.prepare('SELECT * FROM workout_sessions WHERE id = ?').get(id) as SessionRow])[0])
})

// PUT /api/workout-sessions/:id — replaces the session and its circuit rows
router.put('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM workout_sessions WHERE id = ?').get(id)) { res.status(404).json({ error: 'Session not found' }); return }
  const c = clean((req.body ?? {}) as Record<string, unknown>)
  if ('error' in c) { res.status(400).json({ error: c.error }); return }
  save(db, id, c.value)
  res.json(withParts([db.prepare('SELECT * FROM workout_sessions WHERE id = ?').get(id) as SessionRow])[0])
})

// DELETE /api/workout-sessions/:id
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM workout_sessions WHERE id = ?').get(id)) { res.status(404).json({ error: 'Session not found' }); return }
  const existing = db.prepare('SELECT external_id FROM workout_sessions WHERE id = ?').get(id) as { external_id: string | null }
  db.transaction(() => {
    db.prepare('DELETE FROM workout_sessions WHERE id = ?').run(id)
    // A session that came from the watch or phone stays deleted: remember it so the next sync skips it
    if (existing.external_id) db.prepare('INSERT OR IGNORE INTO ignored_activities (external_id) VALUES (?)').run(existing.external_id)
  })()
  res.json({ deleted: true, id })
})

export default router
