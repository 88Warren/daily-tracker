import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { GoalRow, SESSION_LABELS, SOURCES, bothDays, cleanExtras, goalDays, isSource, parseExtras, sourceFits, INPUT_TYPES, DAILY_ONLY_TYPES, OWN_CARD_TYPES, isoLocal, parseDate, weekBounds, withProgress, daysBetween } from '../utils/customGoals'

const router = Router()

const PERIODS    = ['day', 'week', 'month', 'year']
const INPUTS: readonly string[] = INPUT_TYPES
const DIRECTIONS = ['above', 'below']
const DISPLAYS   = ['ring', 'bar', 'number']
const QUARTERS   = ['q1', 'q2', 'q3', 'q4']
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * remind_days depends on the goal's period. Daily and weekly goals take weekdays (0 Sunday to 6 Saturday,
 * comma separated, none meaning every day for a daily goal). Monthly and yearly goals take one day of the month, 1 to 28.
 */
function checkReminderDays(period: string, days: unknown): string | null {
  if (days === null || days === undefined || days === '') return null
  if (typeof days !== 'string') return 'remind_days must be text'
  const parts = days.split(',')
  if (period === 'month' || period === 'year') {
    const n = Number(days)
    return parts.length === 1 && Number.isInteger(n) && n >= 1 && n <= 28 ? null : 'remind_days must be a day of the month from 1 to 28'
  }
  const ok = parts.every((p) => /^[0-6]$/.test(p)) && new Set(parts).size === parts.length
  return ok ? null : 'remind_days must be weekdays from 0 (Sunday) to 6 (Saturday), separated by commas'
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
    if (!INPUTS.includes(body.input_type as string)) return fail('input_type must be counter, toggle, value, quit, mood, weight or both')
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
  if ('source' in body) {
    if (body.source !== null && !isSource(body.source)) return fail(`source must be one of: ${Object.keys(SOURCES).join(', ')}, a workout type such as sessions:yoga or sessions:any, or null`)
    fields.source = body.source as string | null
  }
  if ('amount_target' in body) {
    if (!isNum(body.amount_target) || body.amount_target <= 0) return fail('amount_target must be a number above 0')
    fields.amount_target = body.amount_target
  }
  if ('amount_unit' in body) {
    if (typeof body.amount_unit !== 'string' || body.amount_unit.length > 20) return fail('amount_unit must be text (max 20 characters)')
    fields.amount_unit = body.amount_unit.trim()
  }
  if ('quit_since' in body) {
    if (typeof body.quit_since !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.quit_since)) return fail('quit_since must be a date like 2026-01-31')
    fields.quit_since = body.quit_since
  }
  if ('start_value' in body) {
    if (body.start_value !== null && !isNum(body.start_value)) return fail('start_value must be a number or null')
    fields.start_value = body.start_value as number | null
  }
  if ('remind_time' in body) {
    if (body.remind_time !== null && !(typeof body.remind_time === 'string' && HHMM.test(body.remind_time))) return fail('remind_time must be a time like 18:30, or null')
    fields.remind_time = body.remind_time as string | null
  }
  if ('remind_days' in body) {
    if (body.remind_days !== null && typeof body.remind_days !== 'string') return fail('remind_days must be text or null')
    fields.remind_days = body.remind_days as string | null
  }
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

// GET /api/custom-goals/sources
// The data sources a goal can be fed by on this account: Garmin steps and sleep once the watch is connected or has synced,
// and workouts (any, or one type) for every account.
router.get('/sources', (_req: Request, res: Response) => {
  const db = getDb()
  const connected = !!db.prepare('SELECT 1 FROM garmin_connection WHERE id = 1').get()
  const has = (column: string) => !!db.prepare(`SELECT 1 FROM daily_wellness WHERE ${column} IS NOT NULL LIMIT 1`).get()
  res.json({
    sources: [
      ...Object.entries(SOURCES)
        .filter(([, s]) => connected || has(s.column))
        .map(([key, s]) => ({ key, label: s.label, unit: s.unit })),
      // Workouts count from Apple Health, Garmin and the Workout page. An amount goal gets the minutes.
      { key: 'sessions:any', label: 'Any workout', unit: 'minutes' },
      ...Object.entries(SESSION_LABELS).map(([kind, label]) => ({ key: `sessions:${kind}`, label: `${label} sessions`, unit: 'minutes' })),
    ],
  })
})
// GET /api/custom-goals/history?start=YYYY-MM-DD&end=YYYY-MM-DD
// What was logged for each daily, weekly and monthly goal in the range, for the History page.
// Yearly goals are shown on the History page's goals card instead.
router.get('/history', (req: Request, res: Response) => {
  const { start, end } = req.query as { start?: string; end?: string }
  const iso = /^\d{4}-\d{2}-\d{2}$/
  if (!start || !end || !iso.test(start) || !iso.test(end)) {
    res.status(400).json({ error: 'start and end (YYYY-MM-DD) are required' })
    return
  }
  const db = getDb()
  const goals = db.prepare("SELECT * FROM custom_goals WHERE period IN ('day','week','month') AND input_type NOT IN ('quit','weight') AND fed_by_id IS NULL ORDER BY sort_order, id").all() as GoalRow[]
  // Count and amount goals: sessions a day, and the amount added up a day
  const sessionRows = db.prepare('SELECT id, date, amount, times, note, choices FROM custom_goal_sessions WHERE goal_id = ? AND date >= ? AND date <= ? ORDER BY date DESC, id DESC')
  res.json({
    goals: goals.map((g) => {
      if (g.input_type === 'both') {
        const days = bothDays(g, start, end)
        const rows = sessionRows.all(g.id, start, end) as Array<{ id: number; date: string; amount: number; times: number; note: string | null; choices: string | null }>
        const sessions = rows.map((s) => ({ id: s.id, date: s.date, amount: s.amount, times: s.times, note: s.note, choices: (s.choices ? JSON.parse(s.choices) : {}) as Record<string, string> }))
        // For each choice, how often each option was used (a session done three times counts three times), most used first
        const tally: Record<string, Record<string, number>> = {}
        for (const s of sessions) {
          for (const [label, option] of Object.entries(s.choices)) {
            tally[label] = tally[label] ?? {}
            tally[label][option] = (tally[label][option] ?? 0) + s.times
          }
        }
        const choice_counts = Object.entries(tally).map(([label, counts]) => ({
          label,
          options: Object.entries(counts).map(([option, count]) => ({ option, count })).sort((a, b) => b.count - a.count || a.option.localeCompare(b.option)),
        }))
        return {
          id: g.id, period: g.period, label: g.label, unit: g.unit, input_type: g.input_type, target: g.target, direction: g.direction,
          amount_target: g.amount_target, amount_unit: g.amount_unit,
          total: days.reduce((n, x) => n + x.value, 0),
          amount_total: Math.round(days.reduce((n, x) => n + x.amount, 0) * 1000) / 1000,
          days_logged: days.length,
          points: days.map((d) => ({ date: d.date, value: d.value })),
          amount_points: days.map((d) => ({ date: d.date, value: Math.round(d.amount * 1000) / 1000 })),
          sessions,
          choice_counts,
        }
      }
      const p = goalDays(g.id, g.source, start, end).filter((d) => d.value !== 0).map(({ date, value }) => ({ date, value }))
      return {
        id: g.id, period: g.period, label: g.label, unit: g.unit, input_type: g.input_type, target: g.target, direction: g.direction,
        total: p.reduce((n, x) => n + x.value, 0),
        days_logged: p.length,
        points: p,
      }
    }),
  })
})
// Checks fed_by_id is allowed: only yearly goals, sourced from a day/week goal.
const PERIOD_RANK: Record<string, number> = { day: 0, week: 1, month: 2, year: 3 }
// A goal can be filled in by the logs of a goal with a shorter period: a weekly goal by a daily one,
// a monthly goal by a weekly or daily one, a yearly goal by any of them.
function checkFeeder(period: string, fedBy: unknown): string | null {
  if (fedBy === null || fedBy === undefined) return null
  if (period === 'day') return 'A daily goal cannot be filled in by another goal'
  if (!Number.isInteger(fedBy)) return 'fed_by_id must be a goal id'
  const src = getDb().prepare('SELECT period, input_type FROM custom_goals WHERE id = ?').get(fedBy as number) as { period: string; input_type: string } | undefined
  if (!src) return 'fed_by_id does not match a goal'
  if (PERIOD_RANK[src.period] >= PERIOD_RANK[period]) return `A ${period}ly goal can only be fed by a goal with a shorter period`.replace('dayly', 'daily')
  if (!['counter', 'toggle', 'value'].includes(src.input_type)) return 'Only goals that add up amounts can fill in another goal'
  return null
}

// POST /api/custom-goals
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const body = (req.body ?? {}) as Record<string, unknown>
  // Quit and mood goals live on the Today page: one a day, never rolled up into a week.
  // Body weight can repeat daily, weekly, monthly or yearly, and is never rolled up.
  const special = OWN_CARD_TYPES.includes(body.input_type as string)
  if (special) {
    if (DAILY_ONLY_TYPES.includes(body.input_type as string) || !body.period) body.period = 'day'
    body.rollup = false
    if (body.input_type === 'mood' && !('target' in body)) body.target = 1
    if (body.input_type === 'quit' && !('quit_since' in body)) body.quit_since = isoLocal(new Date())
  }
  if (!PERIODS.includes(body.period as string)) {
    res.status(400).json({ error: 'period must be day, week, month or year' })
    return
  }
  const { error, fields } = validate(body, false)
  if (error) { res.status(400).json({ error }); return }
  if (fields.source && !sourceFits(fields.source as string, body.input_type as string)) {
    res.status(400).json({ error: 'The watch can only fill in amount goals, and workouts can only fill in goals that count, tick or add up an amount' })
    return
  }
  if (body.input_type === 'both') {
    if (!('amount_target' in body)) { res.status(400).json({ error: 'A count and amount goal needs an amount_target' }); return }
    if (!Number.isInteger(fields.target)) { res.status(400).json({ error: 'The number of sessions must be a whole number' }); return }
    if (fields.direction === 'below') { res.status(400).json({ error: 'A count and amount goal is something to reach, not a limit' }); return }
    if (body.fed_by_id) { res.status(400).json({ error: 'A count and amount goal cannot be filled in by another goal' }); return }
  } else if ('amount_target' in body || 'amount_unit' in body || (body.extras !== undefined && body.extras !== null)) {
    res.status(400).json({ error: 'amount_target, amount_unit and extras are only for count and amount goals' })
    return
  }
  if (body.extras !== undefined) {
    const cleaned = cleanExtras(body.extras)
    if ('error' in cleaned) { res.status(400).json({ error: cleaned.error }); return }
    fields.extras = JSON.stringify(cleaned.extras)
  }
  const reminderError = checkReminderDays(body.period as string, fields.remind_days)
  if (reminderError) { res.status(400).json({ error: reminderError }); return }
  if (fields.remind_days && !fields.remind_time) { res.status(400).json({ error: 'remind_days needs a remind_time' }); return }
  if (body.input_type === 'weight' && db.prepare("SELECT 1 FROM custom_goals WHERE input_type = 'weight'").get()) {
    res.status(409).json({ error: 'You already have a body weight goal. Edit it to change the target or switch between losing and gaining.' })
    return
  }
  if (body.input_type === 'weight' && !('start_value' in body)) {
    // Start from the latest weight logged, so progress is measured from where the goal began
    const latest = db.prepare('SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL ORDER BY date DESC LIMIT 1').get() as { weight_kg: number } | undefined
    fields.start_value = latest?.weight_kg ?? null
  }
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

// PUT /api/custom-goals/:id  — partial update. The period cannot change, except for body weight goals (daily, weekly, monthly or yearly).
router.put('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const existing = id ? (db.prepare('SELECT * FROM custom_goals WHERE id = ?').get(id) as GoalRow | undefined) : undefined
  if (!id || !existing) { res.status(404).json({ error: 'Goal not found' }); return }

  const body = (req.body ?? {}) as Record<string, unknown>
  const { error, fields } = validate(body, true)
  if (error) { res.status(400).json({ error }); return }
  if ('period' in body && body.period !== existing.period) {
    if (existing.input_type !== 'weight') { res.status(400).json({ error: 'How often a goal repeats cannot be changed. Add a new goal instead.' }); return }
    if (!PERIODS.includes(body.period as string)) { res.status(400).json({ error: 'period must be day, week, month or year' }); return }
    fields.period = body.period as string
    // Reminder days mean different things for each repeat, so they start again unless new ones are sent
    if (!('remind_days' in fields)) fields.remind_days = null
  }
  const period = (fields.period as string | undefined) ?? existing.period
  if ('remind_days' in fields || 'remind_time' in fields) {
    const days = 'remind_days' in fields ? fields.remind_days : existing.remind_days
    const time = 'remind_time' in fields ? fields.remind_time : existing.remind_time
    const reminderError = checkReminderDays(period, days)
    if (reminderError) { res.status(400).json({ error: reminderError }); return }
    if (days && !time) { res.status(400).json({ error: 'remind_days needs a remind_time' }); return }
  }
  if (fields.source && !sourceFits(fields.source as string, (fields.input_type as string | undefined) ?? existing.input_type)) {
    res.status(400).json({ error: 'The watch can only fill in amount goals, and workouts can only fill in goals that count, tick or add up an amount' })
    return
  }
  if (existing.source && fields.input_type && fields.source !== null && !sourceFits(existing.source, fields.input_type as string)) {
    res.status(400).json({ error: 'Stop using the data source before changing how this goal is logged' })
    return
  }
  if (existing.input_type === 'both' || fields.input_type === 'both') {
    if ('input_type' in fields && fields.input_type !== existing.input_type) {
      res.status(400).json({ error: 'A count and amount goal cannot change how it is logged. Add a new goal instead.' })
      return
    }
    if ('target' in fields && !Number.isInteger(fields.target)) { res.status(400).json({ error: 'The number of sessions must be a whole number' }); return }
    if (fields.direction === 'below') { res.status(400).json({ error: 'A count and amount goal is something to reach, not a limit' }); return }
    if (body.fed_by_id) { res.status(400).json({ error: 'A count and amount goal cannot be filled in by another goal' }); return }
  } else if ('amount_target' in fields || 'amount_unit' in fields || (body.extras !== undefined && body.extras !== null)) {
    res.status(400).json({ error: 'amount_target, amount_unit and extras are only for count and amount goals' })
    return
  }
  if (body.extras !== undefined) {
    const cleaned = cleanExtras(body.extras)
    if ('error' in cleaned) { res.status(400).json({ error: cleaned.error }); return }
    fields.extras = JSON.stringify(cleaned.extras)
  }
  // Counter, yes/no and amount goals can swap between each other. Quit, mood and body weight goals keep their type.
  if ('input_type' in fields && fields.input_type !== existing.input_type
      && (OWN_CARD_TYPES.includes(existing.input_type) || OWN_CARD_TYPES.includes(fields.input_type as string))) {
    res.status(400).json({ error: 'Quit, mood and body weight goals cannot change how they are logged. Add a new goal instead.' })
    return
  }
  if ('fed_by_id' in body) {
    const feederError = checkFeeder(existing.period, body.fed_by_id)
    if (feederError) { res.status(400).json({ error: feederError }); return }
    fields.fed_by_id = (body.fed_by_id as number | null) ?? null
  }
  if (existing.input_type === 'weight' && 'direction' in fields && fields.direction !== existing.direction && !('start_value' in body)) {
    // Switching between losing and gaining starts again from the latest weight, so the progress bar is measured from there
    const latest = db.prepare('SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL ORDER BY date DESC LIMIT 1').get() as { weight_kg: number } | undefined
    fields.start_value = latest?.weight_kg ?? null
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
  if (goal.input_type === 'quit' || goal.input_type === 'weight') {
    res.status(400).json({ error: goal.input_type === 'quit' ? 'Use reset to start a quit goal again' : 'Log body weight with the body metrics' })
    return
  }
  if (goal.input_type === 'both') {
    res.status(400).json({ error: 'Add a session to a count and amount goal' })
    return
  }
  const date = isoLocal(parseDate(body.date))
  const existing = db.prepare('SELECT value FROM custom_goal_logs WHERE goal_id = ? AND date = ?').get(id, date) as { value: number } | undefined

  let value: number
  if (isNum(body.value)) value = body.value
  else if (isNum(body.delta)) value = (existing?.value ?? 0) + body.delta
  else { res.status(400).json({ error: 'value or delta (number) is required' }); return }

  value = Math.max(0, Math.round(value * 1000) / 1000)
  if (goal.input_type === 'mood' && !(value === 0 || (Number.isInteger(value) && value <= 5))) {
    res.status(400).json({ error: 'A mood is a whole number from 1 to 5 (0 clears it)' })
    return
  }
  if (goal.input_type === 'toggle') value = value > 0 ? 1 : 0

  db.prepare(`
    INSERT INTO custom_goal_logs (goal_id, date, value) VALUES (?, ?, ?)
    ON CONFLICT(goal_id, date) DO UPDATE SET value = excluded.value
  `).run(id, date, value)
  res.json({ goal_id: id, date, value })
})

// POST /api/custom-goals/:id/sessions  — body: { date?, amount?, times?, note?, choices? }. Adds one session with its own amount.
router.post('/:id/sessions', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const goal = id ? (db.prepare('SELECT * FROM custom_goals WHERE id = ?').get(id) as GoalRow | undefined) : undefined
  if (!id || !goal) { res.status(404).json({ error: 'Goal not found' }); return }
  if (goal.input_type !== 'both') { res.status(400).json({ error: 'Only count and amount goals have sessions' }); return }
  const body = (req.body ?? {}) as Record<string, unknown>
  const amount = body.amount === undefined ? 0 : body.amount
  if (!isNum(amount) || amount < 0 || amount > 1_000_000) { res.status(400).json({ error: 'amount must be a number, 0 or more' }); return }
  const times = body.times === undefined ? 1 : body.times
  if (!(typeof times === 'number' && Number.isInteger(times) && times >= 1 && times <= 100)) { res.status(400).json({ error: 'times must be a whole number from 1 to 100' }); return }
  const extras = parseExtras((db.prepare('SELECT extras FROM custom_goals WHERE id = ?').get(id) as { extras: string | null }).extras)
  let note: string | null = null
  if (body.note !== undefined && body.note !== null && body.note !== '') {
    if (!extras.note) { res.status(400).json({ error: 'This goal does not take notes' }); return }
    if (typeof body.note !== 'string' || body.note.length > 500) { res.status(400).json({ error: 'note must be text, up to 500 characters' }); return }
    note = body.note.trim() || null
  }
  const chosen: Record<string, string> = {}
  if (body.choices !== undefined && body.choices !== null) {
    if (typeof body.choices !== 'object' || Array.isArray(body.choices)) { res.status(400).json({ error: 'choices must be an object' }); return }
    for (const [label, value] of Object.entries(body.choices as Record<string, unknown>)) {
      if (value === null || value === '') continue
      const choice = extras.choices.find((c) => c.label === label)
      if (!choice) { res.status(400).json({ error: `This goal has no choice called ${label}` }); return }
      if (typeof value !== 'string' || !choice.options.includes(value)) { res.status(400).json({ error: `${value} is not one of the options for ${label}` }); return }
      chosen[label] = value
    }
  }
  const date = isoLocal(parseDate(body.date))
  const added = db.prepare('INSERT INTO custom_goal_sessions (goal_id, date, amount, times, note, choices) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, date, Math.round(amount * 1000) / 1000, times, note, Object.keys(chosen).length ? JSON.stringify(chosen) : null)
  res.status(201).json({ id: Number(added.lastInsertRowid), goal_id: id, date, amount, times, note, choices: chosen })
})
// DELETE /api/custom-goals/:id/sessions/latest?date=YYYY-MM-DD  — removes the most recent session of that day
router.delete('/:id/sessions/latest', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const goal = id ? (db.prepare('SELECT id, input_type FROM custom_goals WHERE id = ?').get(id) as { id: number; input_type: string } | undefined) : undefined
  if (!id || !goal) { res.status(404).json({ error: 'Goal not found' }); return }
  const date = isoLocal(parseDate(req.query.date))
  const last = db.prepare('SELECT id FROM custom_goal_sessions WHERE goal_id = ? AND date = ? ORDER BY id DESC LIMIT 1').get(id, date) as { id: number } | undefined
  if (!last) { res.status(404).json({ error: 'No session to remove for that day' }); return }
  db.prepare('DELETE FROM custom_goal_sessions WHERE id = ?').run(last.id)
  res.json({ deleted: true, id: last.id })
})
// DELETE /api/custom-goals/:id/sessions/:sessionId  — removes one session
router.delete('/:id/sessions/:sessionId', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const sessionId = Number(req.params.sessionId)
  const found = id && Number.isInteger(sessionId) ? db.prepare('SELECT id FROM custom_goal_sessions WHERE id = ? AND goal_id = ?').get(sessionId, id) : undefined
  if (!found) { res.status(404).json({ error: 'Session not found' }); return }
  db.prepare('DELETE FROM custom_goal_sessions WHERE id = ?').run(sessionId)
  res.json({ deleted: true, id: sessionId })
})
// POST /api/custom-goals/:id/reset  — a quit goal starts again today (or on body.date). The longest run is kept.
router.post('/:id/reset', (req: Request, res: Response) => {
  const db = getDb()
  const id = parseId(req)
  const goal = id ? (db.prepare('SELECT * FROM custom_goals WHERE id = ?').get(id) as GoalRow | undefined) : undefined
  if (!id || !goal) { res.status(404).json({ error: 'Goal not found' }); return }
  if (goal.input_type !== 'quit') { res.status(400).json({ error: 'Only quit goals can be reset' }); return }
  const today = isoLocal(new Date())
  const since = typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date) && req.body.date <= today ? req.body.date : today
  const run = goal.quit_since ? Math.max(0, daysBetween(goal.quit_since, today)) : 0
  db.prepare('UPDATE custom_goals SET quit_since = ?, best_days = ? WHERE id = ?').run(since, Math.max(goal.best_days ?? 0, run), id)
  res.json(withProgress(db.prepare('SELECT * FROM custom_goals WHERE id = ?').get(id) as GoalRow, parseDate(today)))
})
export default router
