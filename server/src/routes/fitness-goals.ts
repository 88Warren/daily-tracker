import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { isoLocal, parseDate, weekBounds } from '../utils/customGoals'
import {
  FITNESS_ACTIVITIES, FITNESS_MEASURES, FITNESS_PERIODS, FitnessGoalRow, fitnessGoalWithProgress, fitnessHistory,
} from '../utils/fitnessGoals'

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

const router = Router()

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const parseId = (req: Request): number | null => {
  const id = Number(req.params.id)
  return Number.isInteger(id) && id > 0 ? id : null
}

interface Measure { measure: string; period: string; target: number }

/** Checks the measures list: at least one, no repeats of the same measure and period, sensible targets. */
function checkMeasures(v: unknown): { error?: string; measures: Measure[] } {
  if (!Array.isArray(v) || v.length === 0 || v.length > 8) return { error: 'measures needs 1 to 8 entries', measures: [] }
  const seen = new Set<string>()
  const out: Measure[] = []
  for (const m of v as Array<Record<string, unknown>>) {
    if (!FITNESS_MEASURES.includes(m?.measure as never)) return { error: 'measure must be distance or sessions', measures: [] }
    if (!FITNESS_PERIODS.includes(m?.period as never)) return { error: 'period must be day, week, month or year', measures: [] }
    if (!isNum(m.target) || m.target <= 0) return { error: 'target must be a number above 0', measures: [] }
    if (m.measure === 'sessions' && !Number.isInteger(m.target)) return { error: 'A sessions target must be a whole number', measures: [] }
    const key = `${m.measure}:${m.period}`
    if (seen.has(key)) return { error: `Only one ${m.measure} target per ${m.period}`, measures: [] }
    seen.add(key)
    out.push({ measure: m.measure as string, period: m.period as string, target: m.target })
  }
  return { measures: out }
}

type Fields = {
  label?: string; activities?: string; min_km?: number | null; min_minutes?: number | null
  remind_time?: string | null; remind_days?: string | null
}

function checkFields(body: Record<string, unknown>, partial: boolean): { error?: string; fields: Fields } {
  const fields: Fields = {}
  if ('label' in body || !partial) {
    const label = typeof body.label === 'string' ? body.label.trim() : ''
    if (!label || label.length > 60) return { error: 'label is required (max 60 characters)', fields }
    fields.label = label
  }
  if ('activities' in body || !partial) {
    const a = body.activities
    if (!Array.isArray(a) || a.length === 0 || !a.every((x) => FITNESS_ACTIVITIES.includes(x as never)) || new Set(a).size !== a.length) {
      return { error: 'activities must list Run, Walk or both', fields }
    }
    fields.activities = FITNESS_ACTIVITIES.filter((x) => a.includes(x)).join(',')
  }
  for (const k of ['min_km', 'min_minutes'] as const) {
    if (k in body) {
      const v = body[k]
      if (v !== null && !(isNum(v) && v >= 0)) return { error: `${k} must be a number or null`, fields }
      fields[k] = v === 0 ? null : (v as number | null)
    }
  }
  if ('remind_time' in body) {
    if (body.remind_time !== null && !(typeof body.remind_time === 'string' && HHMM.test(body.remind_time))) return { error: 'remind_time must be a time like 18:30, or null', fields }
    fields.remind_time = body.remind_time as string | null
  }
  if ('remind_days' in body) {
    const d = body.remind_days
    const ok = d === null || (typeof d === 'string' && d.split(',').every((x) => /^[0-6]$/.test(x)) && new Set(d.split(',')).size === d.split(',').length)
    if (!ok) return { error: 'remind_days must be weekdays from 0 (Sunday) to 6 (Saturday), separated by commas', fields }
    fields.remind_days = d as string | null
  }
  return { fields }
}

function saveMeasures(goalId: number, measures: Measure[]) {
  const db = getDb()
  db.prepare('DELETE FROM fitness_goal_measures WHERE goal_id = ?').run(goalId)
  const ins = db.prepare('INSERT INTO fitness_goal_measures (goal_id, measure, period, target) VALUES (?, ?, ?, ?)')
  for (const m of measures) ins.run(goalId, m.measure, m.period, m.target)
}

// GET /api/fitness-goals?date=YYYY-MM-DD
router.get('/', (req: Request, res: Response) => {
  const date = parseDate(req.query.date)
  const rows = getDb().prepare('SELECT * FROM fitness_goals ORDER BY sort_order, id').all() as FitnessGoalRow[]
  const week = weekBounds(date)
  res.json({ date: isoLocal(date), week_start: week.start, week_end: week.end, goals: rows.map((g) => fitnessGoalWithProgress(g, date)) })
})

// GET /api/fitness-goals/history?start=YYYY-MM-DD&end=YYYY-MM-DD
// How each target did in every day, week, month or year that overlaps the range, for the History and Year pages.
router.get('/history', (req: Request, res: Response) => {
  const { start, end } = req.query as { start?: string; end?: string }
  const iso = /^\d{4}-\d{2}-\d{2}$/
  if (!start || !end || !iso.test(start) || !iso.test(end) || start > end) {
    res.status(400).json({ error: 'start and end (YYYY-MM-DD) are required' })
    return
  }
  const rows = getDb().prepare('SELECT * FROM fitness_goals ORDER BY sort_order, id').all() as FitnessGoalRow[]
  res.json({ goals: rows.map((g) => ({ id: g.id, label: g.label, activities: g.activities.split(',').filter(Boolean), measures: fitnessHistory(g, start, end) })) })
})

// POST /api/fitness-goals  body: { label, activities: ['Run','Walk'], min_km?, min_minutes?, measures: [{ measure, period, target }] }
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const body = (req.body ?? {}) as Record<string, unknown>
  const { error, fields } = checkFields(body, false)
  if (error) { res.status(400).json({ error }); return }
  if (fields.remind_days && !fields.remind_time) { res.status(400).json({ error: 'remind_days needs a remind_time' }); return }
  const m = checkMeasures(body.measures)
  if (m.error) { res.status(400).json({ error: m.error }); return }
  const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM fitness_goals').get() as { m: number }).m
  const id = db.transaction(() => {
    const r = db
      .prepare('INSERT INTO fitness_goals (label, activities, min_km, min_minutes, remind_time, remind_days, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(fields.label, fields.activities, fields.min_km ?? null, fields.min_minutes ?? null, fields.remind_time ?? null, fields.remind_days ?? null, maxOrder + 1)
    saveMeasures(Number(r.lastInsertRowid), m.measures)
    return Number(r.lastInsertRowid)
  })()
  const row = db.prepare('SELECT * FROM fitness_goals WHERE id = ?').get(id) as FitnessGoalRow
  res.status(201).json(fitnessGoalWithProgress(row, new Date()))
})

// PUT /api/fitness-goals/:id  partial; measures, when sent, replaces the whole list
router.put('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const existing = id ? (db.prepare('SELECT * FROM fitness_goals WHERE id = ?').get(id) as FitnessGoalRow | undefined) : undefined
  if (!id || !existing) { res.status(404).json({ error: 'Goal not found' }); return }
  const body = (req.body ?? {}) as Record<string, unknown>
  const { error, fields } = checkFields(body, true)
  if (error) { res.status(400).json({ error }); return }
  let measures: Measure[] | null = null
  if ('measures' in body) {
    const m = checkMeasures(body.measures)
    if (m.error) { res.status(400).json({ error: m.error }); return }
    measures = m.measures
  }
  const nextTime = 'remind_time' in fields ? fields.remind_time : existing.remind_time
  const nextDays = 'remind_days' in fields ? fields.remind_days : existing.remind_days
  if (nextDays && !nextTime) { res.status(400).json({ error: 'remind_days needs a remind_time' }); return }
  db.transaction(() => {
    const keys = Object.keys(fields) as Array<keyof Fields>
    if (keys.length) db.prepare(`UPDATE fitness_goals SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => fields[k]), id)
    if (measures) saveMeasures(id, measures)
  })()
  res.json(fitnessGoalWithProgress(db.prepare('SELECT * FROM fitness_goals WHERE id = ?').get(id) as FitnessGoalRow, new Date()))
})

// DELETE /api/fitness-goals/:id  (logged runs and walks are not touched)
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const existing = id ? db.prepare('SELECT id FROM fitness_goals WHERE id = ?').get(id) : undefined
  if (!id || !existing) { res.status(404).json({ error: 'Goal not found' }); return }
  db.prepare('DELETE FROM fitness_goals WHERE id = ?').run(id)
  res.json({ deleted: true, id })
})

export default router
