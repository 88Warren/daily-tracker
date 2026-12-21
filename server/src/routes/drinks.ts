import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

// ── Date and day-total helpers (UTC, so results never shift with the server's time zone) ──
const round2 = (n: number) => Math.round(n * 100) / 100

function addDaysIso(day: string, n: number): string {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Monday of the week containing `day`. */
function mondayOf(day: string): string {
  const dow = (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7
  return addDaysIso(day, -dow)
}

interface DayTotals { drinks: number; units: number; drink_free: boolean }

/** Drinks, units and drink-free flag for every day from start to end that has anything logged. */
function dayTotals(start: string, end: string): Map<string, DayTotals> {
  const db = getDb()
  const out = new Map<string, DayTotals>()
  const get = (d: string) => {
    let t = out.get(d)
    if (!t) { t = { drinks: 0, units: 0, drink_free: false }; out.set(d, t) }
    return t
  }
  const drinks = db
    .prepare('SELECT date, COUNT(*) AS n, SUM(units) AS units FROM drink_entries WHERE date >= ? AND date <= ? GROUP BY date')
    .all(start, end) as Array<{ date: string; n: number; units: number }>
  for (const r of drinks) { const t = get(r.date); t.drinks += r.n; t.units += r.units }
  const habits = db
    .prepare(`SELECT date, habit_key, SUM(value) AS value FROM habit_logs
              WHERE habit_key IN ('alcohol_units', 'drink_free') AND date >= ? AND date <= ? GROUP BY date, habit_key`)
    .all(start, end) as Array<{ date: string; habit_key: string; value: number }>
  for (const h of habits) {
    const t = get(h.date)
    if (h.habit_key === 'alcohol_units') t.units += h.value
    else if (h.value >= 1) t.drink_free = true
  }
  return out
}

function sumDays(totals: Map<string, DayTotals>, start: string, end: string) {
  let drinks = 0, units = 0, dfd = 0
  for (let d = start; d <= end; d = addDaysIso(d, 1)) {
    const t = totals.get(d)
    if (!t) continue
    drinks += t.drinks
    units += t.units
    if (t.drink_free) dfd++
  }
  return { drinks, units: round2(units), drink_free_days: dfd }
}

function weeklyTarget(): number {
  const row = getDb().prepare("SELECT value FROM app_settings WHERE key = 'alcohol_weekly_target'").get() as { value: string } | undefined
  const n = Number(row?.value)
  return Number.isFinite(n) && n > 0 ? n : 14
}

const MAX_QUANTITY = 20

// GET /api/drinks/saved — drinks you have logged before (name, size, strength), most recent first
router.get('/saved', (_req: Request, res: Response) => {
  const drinks = getDb()
    .prepare('SELECT id, name, ml, abv, kcal FROM saved_drinks ORDER BY last_used DESC, id DESC LIMIT 40')
    .all()
  res.json({ drinks })
})

// DELETE /api/drinks/saved/:id — forget a saved drink. Logged drinks are not touched.
router.delete('/saved/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id)
  const r = getDb().prepare('DELETE FROM saved_drinks WHERE id = ?').run(id)
  if (r.changes === 0) {
    res.status(404).json({ error: 'Saved drink not found' })
    return
  }
  res.json({ deleted: true, id })
})

// GET /api/drinks?date=2025-01-01
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const date = (req.query.date as string) || new Date().toISOString().slice(0, 10)
  const entries = db
    .prepare('SELECT * FROM drink_entries WHERE date = ? ORDER BY created_at')
    .all(date)

  // Also return this week's unit total and drink-free day count
  const today = new Date(date + 'T12:00:00')
  const dow = (today.getDay() + 6) % 7 // Monday = 0
  const weekStart = new Date(today)
  weekStart.setDate(today.getDate() - dow)
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekStart.getDate() + 6)
  const ws = weekStart.toISOString().slice(0, 10)
  const we = weekEnd.toISOString().slice(0, 10)

  const weeklyUnits = db.prepare(`
    SELECT COALESCE(SUM(units), 0) as total
    FROM drink_entries
    WHERE date >= ? AND date <= ?
  `).get(ws, we) as { total: number }

  // Also add alcohol_units from habit_logs for the week (legacy compat)
  const habitUnits = db.prepare(`
    SELECT COALESCE(SUM(value), 0) as total
    FROM habit_logs
    WHERE habit_key = 'alcohol_units' AND date >= ? AND date <= ?
  `).get(ws, we) as { total: number }

  const drinkFreeDays = db.prepare(`
    SELECT COUNT(*) as count
    FROM habit_logs
    WHERE habit_key = 'drink_free' AND value = 1 AND date >= ? AND date <= ?
  `).get(ws, we) as { count: number }

  // Calories in the day's drinks. Drinks logged without calories count as 0.
  const kcal = db.prepare('SELECT COALESCE(SUM(kcal), 0) AS total FROM drink_entries WHERE date = ?').get(date) as { total: number }

  res.json({
    date,
    entries,
    kcal_total: Math.round(kcal.total),
    week_start: ws,
    week_end: we,
    weekly_units: (weeklyUnits?.total || 0) + (habitUnits?.total || 0),
    drink_free_days: drinkFreeDays?.count || 0,
  })
})

// POST /api/drinks — log a drink
// Body: { date?, name, ml, abv, units, kcal?, quantity? }. units and kcal are for one drink; quantity (1 to 20,
// default 1) adds that many separate drinks, so 2 pints counts as 2 drinks and either can be removed on its own.
// A drink with a size and strength is remembered (with its calories) so it can be picked again next time.
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const { date, name, ml, abv, units, quantity } = req.body as {
    date?: string
    name: string
    ml: number
    abv: number
    units: number
    quantity?: number
  }
  const rawKcal = (req.body as { kcal?: unknown }).kcal
  const kcal = rawKcal === undefined || rawKcal === null || rawKcal === '' ? null : Number(rawKcal)
  if (kcal !== null && (!Number.isFinite(kcal) || kcal < 0 || kcal > 5000)) {
    res.status(400).json({ error: 'kcal must be a number from 0 to 5000' })
    return
  }
  if (!name || units === undefined) {
    res.status(400).json({ error: 'name and units are required' })
    return
  }
  const count = quantity === undefined ? 1 : Number(quantity)
  if (!Number.isInteger(count) || count < 1 || count > MAX_QUANTITY) {
    res.status(400).json({ error: `quantity must be a whole number from 1 to ${MAX_QUANTITY}` })
    return
  }
  const entryDate = date || new Date().toISOString().slice(0, 10)
  const insert = db.prepare('INSERT INTO drink_entries (date, name, ml, abv, units, kcal) VALUES (?, ?, ?, ?, ?, ?)')
  const firstId = db.transaction(() => {
    let first = 0
    for (let i = 0; i < count; i++) {
      const r = insert.run(entryDate, name, ml ?? 0, abv ?? 0, units, kcal)
      if (i === 0) first = Number(r.lastInsertRowid)
    }
    const cleanName = String(name).trim().replace(/\s+/g, ' ').slice(0, 60)
    if (cleanName && Number(ml) > 0 && Number(abv) > 0) {
      db.prepare(`
        INSERT INTO saved_drinks (name, ml, abv, kcal, last_used) VALUES (?, ?, ?, ?, datetime('now'))
        ON CONFLICT(name) DO UPDATE SET ml = excluded.ml, abv = excluded.abv,
          kcal = COALESCE(excluded.kcal, saved_drinks.kcal), last_used = excluded.last_used
      `).run(cleanName, Number(ml), Number(abv), kcal)
    }
    return first
  })()
  const row = db.prepare('SELECT * FROM drink_entries WHERE id = ?').get(firstId)
  res.status(201).json({ ...(row as object), quantity: count })
})

// DELETE /api/drinks/:id
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT id FROM drink_entries WHERE id = ?').get(id)
  if (!existing) {
    res.status(404).json({ error: 'Drink entry not found' })
    return
  }
  db.prepare('DELETE FROM drink_entries WHERE id = ?').run(id)
  res.json({ deleted: true, id: Number(id) })
})

// GET /api/drinks/week?date=2025-01-01 — the Monday-to-Sunday week containing `date`,
// one row per day with its drinks, units and drink-free flag
router.get('/week', (req: Request, res: Response) => {
  const db = getDb()
  const date = (req.query.date as string) || new Date().toISOString().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T12:00:00Z').getTime())) {
    res.status(400).json({ error: 'date must be YYYY-MM-DD' })
    return
  }
  // UTC maths throughout so the week never shifts with the server's time zone
  const anchor = new Date(date + 'T12:00:00Z')
  const dow = (anchor.getUTCDay() + 6) % 7 // Monday = 0
  const dates: string[] = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(anchor)
    d.setUTCDate(anchor.getUTCDate() - dow + i)
    dates.push(d.toISOString().slice(0, 10))
  }
  const ws = dates[0]
  const we = dates[6]

  const entries = db
    .prepare('SELECT * FROM drink_entries WHERE date >= ? AND date <= ? ORDER BY created_at, id')
    .all(ws, we) as Array<{ date: string; units: number }>
  const habitRows = db
    .prepare(`SELECT date, habit_key, value FROM habit_logs
              WHERE habit_key IN ('alcohol_units', 'drink_free') AND date >= ? AND date <= ?`)
    .all(ws, we) as Array<{ date: string; habit_key: string; value: number }>

  const days = dates.map((d) => {
    const dayEntries = entries.filter((e) => e.date === d)
    // Units typed straight into the old daily habit have no drink rows, but still count
    const legacyUnits = habitRows
      .filter((h) => h.date === d && h.habit_key === 'alcohol_units')
      .reduce((sum, h) => sum + h.value, 0)
    const units = dayEntries.reduce((sum, e) => sum + e.units, 0) + legacyUnits
    const drinkFree = habitRows.some((h) => h.date === d && h.habit_key === 'drink_free' && h.value === 1)
    return {
      date: d,
      entries: dayEntries,
      drinks: dayEntries.length,
      units: Math.round(units * 100) / 100,
      legacy_units: Math.round(legacyUnits * 100) / 100,
      drink_free: drinkFree,
    }
  })

  const targetRow = db.prepare("SELECT value FROM app_settings WHERE key = 'alcohol_weekly_target'").get() as { value: string } | undefined
  const target = Number(targetRow?.value)

  res.json({
    week_start: ws,
    week_end: we,
    days,
    total_drinks: days.reduce((s, d) => s + d.drinks, 0),
    total_units: Math.round(days.reduce((s, d) => s + d.units, 0) * 100) / 100,
    drink_free_days: days.filter((d) => d.drink_free).length,
    weekly_target: Number.isFinite(target) && target > 0 ? target : 14,
  })
})

// GET /api/drinks/month?month=2025-03 — a calendar month: every day, each Monday-to-Sunday week
// touching it (with a change against the week before), and the year so far against the yearly goal
router.get('/month', (req: Request, res: Response) => {
  const month = (req.query.month as string) || new Date().toISOString().slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(month) || isNaN(new Date(month + '-01T12:00:00Z').getTime())) {
    res.status(400).json({ error: 'month must be YYYY-MM' })
    return
  }
  const db = getDb()
  const first = month + '-01'
  const next = new Date(first + 'T12:00:00Z')
  next.setUTCMonth(next.getUTCMonth() + 1)
  const last = addDaysIso(next.toISOString().slice(0, 10), -1)
  const prevLast = addDaysIso(first, -1)
  const prevFirst = prevLast.slice(0, 7) + '-01'
  const year = Number(month.slice(0, 4))

  // One query covering the week before the first week (for its arrow) through the last week
  const firstMonday = mondayOf(first)
  const lastSunday = addDaysIso(mondayOf(last), 6)
  const totals = dayTotals(addDaysIso(firstMonday, -7), lastSunday)

  const days: Array<{ date: string } & DayTotals> = []
  for (let d = first; d <= last; d = addDaysIso(d, 1)) {
    const t = totals.get(d)
    days.push({ date: d, drinks: t?.drinks ?? 0, units: round2(t?.units ?? 0), drink_free: t?.drink_free ?? false })
  }

  const weeks: Array<{ week_start: string; week_end: string; drinks: number; units: number; drink_free_days: number; change: 'up' | 'down' | 'same' }> = []
  for (let ws = firstMonday; ws <= last; ws = addDaysIso(ws, 7)) {
    const we = addDaysIso(ws, 6)
    const cur = sumDays(totals, ws, we)
    const prev = sumDays(totals, addDaysIso(ws, -7), addDaysIso(ws, -1))
    weeks.push({
      week_start: ws,
      week_end: we,
      ...cur,
      change: cur.units > prev.units ? 'up' : cur.units < prev.units ? 'down' : 'same',
    })
  }

  const cur = sumDays(totals, first, last)
  const prevTotals = dayTotals(prevFirst, prevLast)
  const prev = sumDays(prevTotals, prevFirst, prevLast)

  // Year so far, up to the end of this month, against the yearly alcohol goal (units below target)
  const ytd = sumDays(dayTotals(`${year}-01-01`, last), `${year}-01-01`, last)
  const targetRow = db.prepare("SELECT target FROM goal_targets WHERE year = ? AND goal_key = 'alcohol_units'").get(year) as { target: number } | undefined
  const yearTarget = targetRow?.target && targetRow.target > 0 ? targetRow.target : 400
  const today = new Date().toISOString().slice(0, 10)
  const paceEnd = today < last ? today : last
  const daysInYear = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000
  const dayOfYear = paceEnd < `${year}-01-01`
    ? 0
    : Math.round((Date.UTC(year, Number(paceEnd.slice(5, 7)) - 1, Number(paceEnd.slice(8, 10))) - Date.UTC(year, 0, 1)) / 86400000) + 1

  res.json({
    month,
    month_start: first,
    month_end: last,
    days,
    weeks,
    ...cur,
    previous: { month: prevFirst.slice(0, 7), ...prev },
    year: {
      year,
      units: ytd.units,
      drinks: ytd.drinks,
      drink_free_days: ytd.drink_free_days,
      target: yearTarget,
      pace_units: round2((yearTarget * dayOfYear) / daysInYear),
    },
    weekly_target: weeklyTarget(),
  })
})

// GET /api/drinks/weekly-units?year=2025 — for yearly alcohol goal
router.get('/weekly-units', (req: Request, res: Response) => {
  const db = getDb()
  const year = (req.query.year as string) || new Date().getFullYear().toString()
  const rows = db.prepare(`
    SELECT strftime('%Y-%W', date) as week, SUM(units) as total
    FROM drink_entries
    WHERE strftime('%Y', date) = ?
    GROUP BY week
    ORDER BY week
  `).all(year) as Array<{ week: string; total: number }>
  res.json({ year, weeks: rows })
})

export default router
