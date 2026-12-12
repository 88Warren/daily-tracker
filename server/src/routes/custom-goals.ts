import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

const PERIODS    = ['day', 'week', 'year']
const INPUTS     = ['counter', 'toggle', 'value']
const DIRECTIONS = ['above', 'below']
const DISPLAYS   = ['ring', 'bar', 'number']
const QUARTERS   = ['q1', 'q2', 'q3', 'q4']

interface GoalRow {
  id: number
  period: 'day' | 'week' | 'year'
  label: string
  unit: string
  target: number
  input_type: string
  step: number
  direction: string
  display: string
  rollup: number
  fed_by_id: number | null
  q1: number | null
  q2: number | null
  q3: number | null
  q4: number | null
  sort_order: number
}

// ── Date helpers (local time, so dates never shift across midnight/UTC) ──────

const pad = (n: number) => String(n).padStart(2, '0')
const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function parseDate(s?: unknown): Date {
  if (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const n = new Date()
  return new Date(n.getFullYear(), n.getMonth(), n.getDate())
}

function weekBounds(d: Date) {
  const diff = d.getDay() === 0 ? -6 : 1 - d.getDay()
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff)
  const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)
  return { start: isoLocal(mon), end: isoLocal(sun) }
}

// ── Validation ───────────────────────────────────────────────────────────────

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

type Fields = Record<string, string | number | null>

function validate(body: Record<string, unknown>, partial: boolean): { error?: string; fields: Fields } {
  const fields: Fields = {}
  const fail = (error: string) => ({ error, fields })

  if ('label' in body || !partial) {
    const label = typeof body.label === 'string' ? body.label.trim() : ''
    if (!label || label.length > 60) return fail('label is required (max 60 characters)')
    fields.label = label
  }
  if ('unit' in body) {
    if (typeof body.unit !== 'string' || body.unit.length > 20) return fail('unit must be text (max 20 characters)')
    fields.unit = body.unit.trim()
  }
  if ('target' in body || !partial) {
    if (!isNum(body.target) || body.target <= 0) return fail('target must be a number above 0')
    fields.target = body.target
  }
  if ('step' in body) {
    if (!isNum(body.step) || body.step <= 0) return fail('step must be a number above 0')
    fields.step = body.step
  }
  if ('input_type' in body) {
    if (!INPUTS.includes(body.input_type as string)) return fail('input_type must be counter, toggle or value')
    fields.input_type = body.input_type as string
  }
  if ('direction' in body) {
    if (!DIRECTIONS.includes(body.direction as string)) return fail('direction must be above or below')
    fields.direction = body.direction as string
  }
  if ('display' in body) {
    if (!DISPLAYS.includes(body.display as string)) return fail('display must be ring, bar or number')
    fields.display = body.display as string
  }
  if ('rollup' in body) fields.rollup = body.rollup ? 1 : 0
  if ('stopped_year' in body) {
    const y = body.stopped_year
    if (y !== null && !(typeof y === 'number' && Number.isInteger(y) && y >= 2000 && y <= 2100)) {
      return fail('stopped_year must be a year or null')
    }
    fields.stopped_year = y as number | null
  }
  for (const q of QUARTERS) {
    if (q in body) {
      if (body[q] === null) fields[q] = null
      else if (isNum(body[q])) fields[q] = body[q] as number
      else return fail(`${q} must be a number or null`)
    }
  }
  return { fields }
}

// ── Computed progress ────────────────────────────────────────────────────────

function withProgress(g: GoalRow, date: Date) {
  const db = getDb()
  const sum = (goalId: number, start: string, end: string) =>
    (db.prepare('SELECT COALESCE(SUM(value), 0) AS t FROM custom_goal_logs WHERE goal_id = ? AND date >= ? AND date <= ?')
      .get(goalId, start, end) as { t: number }).t

  const day = isoLocal(date)
  const week = weekBounds(date)
  const y = date.getFullYear()
  const month = `${y}-${pad(date.getMonth() + 1)}`

  const out: Record<string, unknown> = {
    ...g,
    rollup: !!g.rollup,
    today_value: sum(g.id, day, day),
  }

  if (g.period === 'day') {
    out.current = out.today_value
    out.week_total = sum(g.id, week.start, week.end)
    out.week_target = g.target * 7
  } else if (g.period === 'week') {
    out.current = sum(g.id, week.start, week.end)
  } else {
    const feeder = g.fed_by_id
      ? (db.prepare('SELECT id, label FROM custom_goals WHERE id = ?').get(g.fed_by_id) as { id: number; label: string } | undefined)
      : undefined
    const yearStart = `${y}-01-01`
    const yearEnd = `${y}-12-31`
    const monthStart = `${month}-01`
    const monthEnd = `${month}-31`
    out.current = sum(g.id, yearStart, yearEnd) + (feeder ? sum(feeder.id, yearStart, yearEnd) : 0)
    out.month_total = sum(g.id, monthStart, monthEnd) + (feeder ? sum(feeder.id, monthStart, monthEnd) : 0)
    out.fed_by_label = feeder?.label ?? null
  }
  return out
}

function parseId(req: Request): number | null {
  const id = Number(req.params.id)
  return Number.isInteger(id) && id > 0 ? id : null
}

// ── Routes ───────────────────────────────────────────────────────────────────

// GET /api/custom-goals?date=YYYY-MM-DD
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const date = parseDate(req.query.date)
  const rows = db.prepare('SELECT * FROM custom_goals ORDER BY sort_order, id').all() as GoalRow[]
  const week = weekBounds(date)
  res.json({
    date: isoLocal(date),
    week_start: week.start,
    week_end: week.end,
    goals: rows.map((g) => withProgress(g, date)),
  })
})

// Checks fed_by_id is allowed: only yearly goals, sourced from a day/week goal.
function checkFeeder(period: string, fedBy: unknown): string | null {
  if (fedBy === null || fedBy === undefined) return null
  if (period !== 'year') return 'Only yearly goals can be fed by another goal'
  if (!Number.isInteger(fedBy)) return 'fed_by_id must be a goal id'
  const src = getDb().prepare('SELECT period FROM custom_goals WHERE id = ?').get(fedBy as number) as { period: string } | undefined
  if (!src) return 'fed_by_id does not match a goal'
  if (src.period === 'year') return 'A yearly goal can only be fed by a daily or weekly goal'
  return null
}

// POST /api/custom-goals
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const body = (req.body ?? {}) as Record<string, unknown>
  if (!PERIODS.includes(body.period as string)) {
    res.status(400).json({ error: 'period must be day, week or year' })
    return
  }
  const { error, fields } = validate(body, false)
  if (error) { res.status(400).json({ error }); return }
  const feederError = checkFeeder(body.period as string, body.fed_by_id)
  if (feederError) { res.status(400).json({ error: feederError }); return }
  if (body.fed_by_id) fields.fed_by_id = body.fed_by_id as number

  const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM custom_goals').get() as { m: number }).m
  const cols = ['period', 'sort_order', ...Object.keys(fields)]
  const vals = [body.period as string, maxOrder + 1, ...Object.values(fields)]
  const result = db
    .prepare(`INSERT INTO custom_goals (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...vals)
  const row = db.prepare('SELECT * FROM custom_goals WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json(row)
})

// PUT /api/custom-goals/:id  — partial update (period cannot change)
router.put('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const existing = id ? (db.prepare('SELECT * FROM custom_goals WHERE id = ?').get(id) as GoalRow | undefined) : undefined
  if (!id || !existing) { res.status(404).json({ error: 'Goal not found' }); return }

  const body = (req.body ?? {}) as Record<string, unknown>
  const { error, fields } = validate(body, true)
  if (error) { res.status(400).json({ error }); return }
  if ('fed_by_id' in body) {
    const feederError = checkFeeder(existing.period, body.fed_by_id)
    if (feederError) { res.status(400).json({ error: feederError }); return }
    fields.fed_by_id = (body.fed_by_id as number | null) ?? null
  }
  const keys = Object.keys(fields)
  if (keys.length > 0) {
    db.prepare(`UPDATE custom_goals SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...Object.values(fields), id)
  }
  res.json(db.prepare('SELECT * FROM custom_goals WHERE id = ?').get(id))
})

// DELETE /api/custom-goals/:id  — logs are removed; yearly goals fed by it become manual
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const existing = id ? db.prepare('SELECT id FROM custom_goals WHERE id = ?').get(id) : undefined
  if (!id || !existing) { res.status(404).json({ error: 'Goal not found' }); return }
  db.prepare('DELETE FROM custom_goals WHERE id = ?').run(id)
  res.json({ deleted: true, id })
})

// POST /api/custom-goals/:id/log  — body: { date?, delta? } or { date?, value? }
router.post('/:id/log', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const goal = id ? (db.prepare('SELECT * FROM custom_goals WHERE id = ?').get(id) as GoalRow | undefined) : undefined
  if (!id || !goal) { res.status(404).json({ error: 'Goal not found' }); return }

  const body = (req.body ?? {}) as Record<string, unknown>
  const date = isoLocal(parseDate(body.date))
  const existing = db.prepare('SELECT value FROM custom_goal_logs WHERE goal_id = ? AND date = ?').get(id, date) as { value: number } | undefined

  let value: number
  if (isNum(body.value)) value = body.value
  else if (isNum(body.delta)) value = (existing?.value ?? 0) + body.delta
  else { res.status(400).json({ error: 'value or delta (number) is required' }); return }

  value = Math.max(0, Math.round(value * 1000) / 1000)
  if (goal.input_type === 'toggle') value = value > 0 ? 1 : 0

  db.prepare(`
    INSERT INTO custom_goal_logs (goal_id, date, value) VALUES (?, ?, ?)
    ON CONFLICT(goal_id, date) DO UPDATE SET value = excluded.value
  `).run(id, date, value)
  res.json({ goal_id: id, date, value })
})

export default router
