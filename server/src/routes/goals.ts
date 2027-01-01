import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { getISOWeekBounds } from '../utils/dates'
import { parseParkrunNote } from '../utils/parkrunNote'

const router = Router()
const KM_PER_MILE = 1.60934

// ── Yearly goals ─────────────────────────────────────────────────────────────

// New year: the current year and next year start with last year's targets, so the app is never
// empty on 1 January and next year's goals can be set in advance. Past years are never created.
function ensureTargets(db: ReturnType<typeof getDb>, year: number): void {
  const now = new Date().getFullYear()
  if (year < now || year > now + 1) return
  const copy = (table: 'goal_targets' | 'weekly_goal_targets', columns: string) => {
    const has = db.prepare(`SELECT 1 FROM ${table} WHERE year = ? LIMIT 1`).get(year)
    if (has) return
    const src = db.prepare(`SELECT MAX(year) AS y FROM ${table} WHERE year < ?`).get(year) as { y: number | null }
    if (src.y === null) return
    db.prepare(`INSERT INTO ${table} (year, ${columns}) SELECT ?, ${columns} FROM ${table} WHERE year = ?`).run(year, src.y)
  }
  copy('goal_targets', 'goal_key, target, direction, label, unit, q1, q2, q3, q4')
  copy('weekly_goal_targets', 'goal_key, target, label, unit')
}

const PARKRUN_KEYS = { trelai: 'trelai_parkrun', tourist: 'tourist_parkrun' } as const

// POST /api/goals/parkruns — log a parkrun with its details; updates the yearly goal
// Body: { kind: 'trelai' | 'tourist', date?, event?, time? }
// Tourist: counts only the first visit to an event, repeats are rejected (409).
router.post('/parkruns', (req: Request, res: Response) => {
  const db = getDb()
  const b = req.body as { kind?: string; date?: string; event?: string; time?: string }
  if (b.kind !== 'trelai' && b.kind !== 'tourist') {
    res.status(400).json({ error: 'kind must be trelai or tourist' })
    return
  }
  const date = b.date || new Date().toISOString().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: 'date must be YYYY-MM-DD' })
    return
  }
  const typed = String(b.event ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
  const event = b.kind === 'trelai' ? 'Trelai Park' : typed.charAt(0).toUpperCase() + typed.slice(1)
  if (!event) {
    res.status(400).json({ error: 'event is required for a tourist parkrun' })
    return
  }
  const time = String(b.time ?? '').trim()
  if (time && !/^\d{1,2}:\d{2}(:\d{2})?$/.test(time)) {
    res.status(400).json({ error: 'time must look like 25:57' })
    return
  }
  if (b.kind === 'tourist') {
    const seen = db
      .prepare("SELECT note FROM goal_entries WHERE goal_key = 'tourist_parkrun' AND value > 0")
      .all() as Array<{ note: string | null }>
    if (seen.some((r) => parseParkrunNote(r.note).event?.toLowerCase() === event.toLowerCase())) {
      res.status(409).json({ error: `You have already done ${event}, so it is not logged again.` })
      return
    }
  }
  const note = `parkrun | ${event}${time ? ' | ' + time : ''}`
  const year = Number(date.slice(0, 4))
  const result = db
    .prepare('INSERT INTO goal_entries (date, year, goal_key, value, note) VALUES (?, ?, ?, 1, ?)')
    .run(date, year, PARKRUN_KEYS[b.kind], note)
  res.status(201).json({ id: result.lastInsertRowid, date, year, kind: b.kind, event, time: time || null })
})

// DELETE /api/goals/parkruns/:id — remove one logged parkrun
router.delete('/parkruns/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = Number(req.params.id)
  const result = db
    .prepare("DELETE FROM goal_entries WHERE id = ? AND goal_key IN ('trelai_parkrun', 'tourist_parkrun')")
    .run(id)
  if (result.changes === 0) {
    res.status(404).json({ error: 'Parkrun not found' })
    return
  }
  res.json({ deleted: true, id })
})

// GET /api/goals/parkruns/events — events visited so far (for tourist suggestions)
router.get('/parkruns/events', (_req: Request, res: Response) => {
  const rows = getDb()
    .prepare("SELECT note FROM goal_entries WHERE goal_key = 'tourist_parkrun' AND value > 0")
    .all() as Array<{ note: string | null }>
  const events = Array.from(new Set(rows.map((r) => parseParkrunNote(r.note).event).filter((e): e is string => !!e))).sort()
  res.json({ events })
})

// GET /api/goals/parkruns?start=2026-01-01&end=2026-03-31 (or ?year=2025) — parkruns logged in the period.
// Imported rows carry "import:parkrun | Event | m:ss" in the note; hand-added ones carry "parkrun | Event | m:ss".
router.get('/parkruns', (req: Request, res: Response) => {
  const db = getDb()
  const isoDate = /^\d{4}-\d{2}-\d{2}$/
  const year = Number(req.query.year) || new Date().getFullYear()
  const start = isoDate.test(String(req.query.start)) ? String(req.query.start) : `${year}-01-01`
  const end = isoDate.test(String(req.query.end)) ? String(req.query.end) : `${year}-12-31`
  const rows = db
    .prepare(`
      SELECT id, date, goal_key, value, note
      FROM goal_entries
      WHERE date >= ? AND date <= ? AND goal_key IN ('trelai_parkrun', 'tourist_parkrun') AND value > 0
      ORDER BY date DESC, id DESC
    `)
    .all(start, end) as Array<{ id: number; date: string; goal_key: string; value: number; note: string | null }>
  const parkruns = rows.map((r) => ({
    id: r.id,
    date: r.date,
    kind: r.goal_key === 'trelai_parkrun' ? 'trelai' : 'tourist',
    ...parseParkrunNote(r.note),
  }))
  res.json({ start, end, parkruns })
})

// GET /api/goals/yearly?year=2025
router.get('/yearly', (req: Request, res: Response) => {
  const db = getDb()
  const year = Number(req.query.year) || new Date().getFullYear()
  ensureTargets(db, year)
  // Optional start/end (YYYY-MM-DD) narrow the totals to a month or quarter; targets stay the year's
  const isoDate = /^\d{4}-\d{2}-\d{2}$/
  const start = isoDate.test(String(req.query.start)) ? String(req.query.start) : `${year}-01-01`
  const end = isoDate.test(String(req.query.end)) ? String(req.query.end) : `${year}-12-31`

  const targets = db
    .prepare('SELECT * FROM goal_targets WHERE year = ?')
    .all(year)

  const totals = db
    .prepare(`
      SELECT goal_key, SUM(value) as total
      FROM goal_entries
      WHERE date >= ? AND date <= ?
      GROUP BY goal_key
    `)
    .all(start, end) as Array<{ goal_key: string; total: number }>

  const totalsMap: Record<string, number> = {}
  for (const t of totals) {
    totalsMap[t.goal_key] = t.total
  }

  // Alcohol units also roll up from daily habit_logs
  const alcoholFromLogs = db
    .prepare(`
      SELECT COALESCE(SUM(value), 0) as total
      FROM habit_logs
      WHERE habit_key = 'alcohol_units'
        AND date >= ? AND date <= ?
    `)
    .get(start, end) as { total: number }

  // ...and from logged drinks (what the Alcohol card and the Drinkaware import write)
  const alcoholFromDrinks = db
    .prepare(`
      SELECT COALESCE(SUM(units), 0) as total
      FROM drink_entries
      WHERE date >= ? AND date <= ?
    `)
    .get(start, end) as { total: number }
  totalsMap['alcohol_units'] =
    Math.round(((totalsMap['alcohol_units'] || 0) + (alcoholFromLogs?.total || 0) + (alcoholFromDrinks?.total || 0)) * 10) / 10

  // Running miles roll up from logged Run activities (stored in km)
  const runKm = db
    .prepare(`
      SELECT COALESCE(SUM(km), 0) as total
      FROM activity_entries
      WHERE type = 'Run' AND date >= ? AND date <= ?
    `)
    .get(start, end) as { total: number }
  totalsMap['running_miles'] =
    (totalsMap['running_miles'] || 0) + Math.round((runKm.total / KM_PER_MILE) * 10) / 10

  // Books and audiobooks roll up from the finished-books list
  const finishedBooks = db
    .prepare(`
      SELECT format, COUNT(*) as count
      FROM books
      WHERE status = 'Finished' AND finished_at IS NOT NULL AND finished_at >= ? AND finished_at <= ?
      GROUP BY format
    `)
    .all(start, end) as Array<{ format: string; count: number }>
  for (const f of finishedBooks) {
    const key = f.format === 'Audiobook' ? 'audiobooks' : 'books'
    totalsMap[key] = (totalsMap[key] || 0) + f.count
  }

  // Count drink-free days in the period
  const drinkFreeDays = db
    .prepare(`
      SELECT COUNT(*) as count
      FROM habit_logs
      WHERE habit_key = 'drink_free'
        AND value = 1
        AND date >= ? AND date <= ?
    `)
    .get(start, end) as { count: number }

  const goals = (targets as Array<Record<string, unknown>>).map((t) => ({
    ...t,
    current: totalsMap[t.goal_key as string] || 0,
    drink_free_days: t.goal_key === 'alcohol_units' ? (drinkFreeDays?.count || 0) : undefined,
  }))

  res.json({ year, start, end, goals })
})

// PUT /api/goals/yearly/targets/:goal_key
router.put('/yearly/targets/:goal_key', (req: Request, res: Response) => {
  const db = getDb()
  const { goal_key } = req.params
  const year = Number(req.query.year) || new Date().getFullYear()
  ensureTargets(db, year)
  const { target, q1, q2, q3, q4, label, unit } = req.body

  db.prepare(`
    UPDATE goal_targets
    SET target = @target, q1 = @q1, q2 = @q2, q3 = @q3, q4 = @q4,
        label = @label, unit = @unit
    WHERE year = @year AND goal_key = @goal_key
  `).run({ target, q1, q2, q3, q4, label, unit, year, goal_key })

  res.json({ updated: true })
})

// A year's goals can be changed from this year onwards. Past years stay exactly as they were.
function editableYear(res: Response, year: number): boolean {
  if (year < new Date().getFullYear()) {
    res.status(400).json({ error: "A past year's goals can't be changed" })
    return false
  }
  return true
}

// DELETE /api/goals/yearly/targets/:goal_key?year=2027 — stop tracking a goal from that year.
// Only that year's target is removed. Everything logged, and earlier years' targets, are kept.
router.delete('/yearly/targets/:goal_key', (req: Request, res: Response) => {
  const db = getDb()
  const year = Number(req.query.year) || new Date().getFullYear()
  if (!editableYear(res, year)) return
  ensureTargets(db, year)
  const left = (db.prepare('SELECT COUNT(*) AS n FROM goal_targets WHERE year = ?').get(year) as { n: number }).n
  if (left <= 1) {
    res.status(400).json({ error: 'Keep at least one goal for the year' })
    return
  }
  const result = db.prepare('DELETE FROM goal_targets WHERE year = ? AND goal_key = ?').run(year, String(req.params.goal_key))
  if (result.changes === 0) {
    res.status(404).json({ error: 'That goal is not tracked this year' })
    return
  }
  res.json({ stopped: true, year, goal_key: req.params.goal_key })
})

// GET /api/goals/yearly/untracked?year=2027 — goals from earlier years that are not tracked in that year
router.get('/yearly/untracked', (req: Request, res: Response) => {
  const db = getDb()
  const year = Number(req.query.year) || new Date().getFullYear()
  ensureTargets(db, year)
  const src = db.prepare('SELECT MAX(year) AS y FROM goal_targets WHERE year < ?').get(year) as { y: number | null }
  const goals = src.y === null
    ? []
    : db
        .prepare(`
          SELECT goal_key, label, unit, target FROM goal_targets
          WHERE year = ? AND goal_key NOT IN (SELECT goal_key FROM goal_targets WHERE year = ?)
          ORDER BY label
        `)
        .all(src.y, year)
  res.json({ year, goals })
})

// POST /api/goals/yearly/targets/:goal_key/restore?year=2027 — track a stopped goal again,
// starting from its most recent earlier target.
router.post('/yearly/targets/:goal_key/restore', (req: Request, res: Response) => {
  const db = getDb()
  const year = Number(req.query.year) || new Date().getFullYear()
  if (!editableYear(res, year)) return
  const key = String(req.params.goal_key)
  const exists = db.prepare('SELECT 1 FROM goal_targets WHERE year = ? AND goal_key = ?').get(year, key)
  if (exists) {
    res.json({ restored: false, year, goal_key: key })
    return
  }
  const src = db
    .prepare('SELECT * FROM goal_targets WHERE goal_key = ? AND year < ? ORDER BY year DESC LIMIT 1')
    .get(key, year) as Record<string, unknown> | undefined
  if (!src) {
    res.status(404).json({ error: 'No earlier target to start from' })
    return
  }
  db.prepare(`
    INSERT INTO goal_targets (year, goal_key, target, direction, label, unit, q1, q2, q3, q4)
    VALUES (@year, @goal_key, @target, @direction, @label, @unit, @q1, @q2, @q3, @q4)
  `).run({ ...src, year })
  res.status(201).json({ restored: true, year, goal_key: key })
})

// ── Weekly goals ──────────────────────────────────────────────────────────────

// GET /api/goals/weekly?week=2025-W34  (or defaults to current week)
router.get('/weekly', (req: Request, res: Response) => {
  const db = getDb()
  const weekParam = req.query.week as string | undefined
  const { start, end } = getISOWeekBounds(weekParam)
  // A week that runs over New Year uses the new year's targets, which is where they are saved from 1 January
  const year = Number(end.slice(0, 4))
  ensureTargets(db, year)

  const targets = db
    .prepare('SELECT * FROM weekly_goal_targets WHERE year = ?')
    .all(year)

  // Weights sessions: count habit_logs entries for the week
  const weightsSessions = db
    .prepare(`
      SELECT COUNT(*) as count
      FROM habit_logs
      WHERE habit_key = 'weights_session'
        AND value = 1
        AND date >= ? AND date <= ?
    `)
    .get(start, end) as { count: number }
  // Classes, circuits, home workouts and the like count as workouts too
  const otherSessions = db
    .prepare('SELECT COUNT(*) AS count FROM workout_sessions WHERE date >= ? AND date <= ?')
    .get(start, end) as { count: number }

  // Run and walk miles: sum from daily habit_logs
  const runMiles = db
    .prepare(`
      SELECT COALESCE(SUM(value), 0) as total
      FROM habit_logs
      WHERE habit_key = 'run_miles'
        AND date >= ? AND date <= ?
    `)
    .get(start, end) as { total: number }

  const walkMiles = db
    .prepare(`
      SELECT COALESCE(SUM(value), 0) as total
      FROM habit_logs
      WHERE habit_key = 'walk_miles'
        AND date >= ? AND date <= ?
    `)
    .get(start, end) as { total: number }

  // Run and walk miles also roll up from logged activities (stored in km)
  const activityMiles = (type: string): number => {
    const row = db
      .prepare(`
        SELECT COALESCE(SUM(km), 0) as total
        FROM activity_entries
        WHERE type = ? AND date >= ? AND date <= ?
      `)
      .get(type, start, end) as { total: number }
    return Math.round((row.total / KM_PER_MILE) * 10) / 10
  }

  const actuals: Record<string, number> = {
    weights_sessions: (weightsSessions?.count || 0) + (otherSessions?.count || 0),
    run_miles: (runMiles?.total || 0) + activityMiles('Run'),
    walk_miles: (walkMiles?.total || 0) + activityMiles('Walk'),
  }

  const goals = (targets as Array<Record<string, unknown>>).map((t) => ({
    ...t,
    // Weights, classes and home workouts all count here, so it is just "Workouts"
    ...(t.goal_key === 'weights_sessions' ? { label: 'Workouts' } : {}),
    current: actuals[t.goal_key as string] || 0,
  }))

  res.json({ week_start: start, week_end: end, goals })
})

// PUT /api/goals/weekly/targets/:goal_key
router.put('/weekly/targets/:goal_key', (req: Request, res: Response) => {
  const db = getDb()
  const { goal_key } = req.params
  const year = Number(req.query.year) || new Date().getFullYear()
  const { target } = req.body

  db.prepare(`
    UPDATE weekly_goal_targets SET target = ? WHERE year = ? AND goal_key = ?
  `).run(target, year, goal_key)

  res.json({ updated: true })
})

export default router
