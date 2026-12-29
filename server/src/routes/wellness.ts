import { Router, Request, Response } from 'express'
import type Database from 'better-sqlite3'
import { getDb } from '../db/database'
import { getISOWeekBounds } from '../utils/dates'

/**
 * Steps and sleep from the watch (Garmin), with your own goals for them.
 * Goals are settings: steps_target (steps a day) and sleep_target (hours a night). Without a steps goal,
 * Garmin's own step goal for the day is used; without a sleep goal there is none.
 */
const router = Router()

interface Row {
  date: string
  steps: number | null
  step_goal: number | null
  sleep_minutes: number | null
  sleep_score: number | null
  deep_minutes: number | null
  light_minutes: number | null
  rem_minutes: number | null
  awake_minutes: number | null
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Your goals, or null when not set. */
function goals(db: Database.Database): { steps: number | null; sleepHours: number | null } {
  const get = (key: string) => {
    const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined
    const n = row ? Number(row.value) : NaN
    return Number.isFinite(n) && n > 0 ? n : null
  }
  return { steps: get('steps_target'), sleepHours: get('sleep_target') }
}

const hasData = (db: Database.Database) => db.prepare('SELECT 1 FROM daily_wellness LIMIT 1').get() !== undefined

// GET /api/wellness?date=YYYY-MM-DD — that day's steps and sleep, and the goals for them. has_data says whether
// any have ever been synced, so the dashboard can leave the cards out for someone with no watch connected.
router.get('/', (req: Request, res: Response) => {
  const date = typeof req.query.date === 'string' ? req.query.date : ''
  if (!DATE.test(date)) {
    res.status(400).json({ error: 'date must be YYYY-MM-DD' })
    return
  }
  const db = getDb()
  const row = db.prepare('SELECT date, steps, step_goal, sleep_minutes, sleep_score, deep_minutes, light_minutes, rem_minutes, awake_minutes FROM daily_wellness WHERE date = ?').get(date) as Row | undefined
  const g = goals(db)
  res.json({
    date,
    has_data: hasData(db),
    steps: row?.steps ?? null,
    // Your goal wins over Garmin's
    step_goal: g.steps ?? row?.step_goal ?? null,
    sleep_minutes: row?.sleep_minutes ?? null,
    sleep_goal_minutes: g.sleepHours === null ? null : Math.round(g.sleepHours * 60),
    sleep_score: row?.sleep_score ?? null,
    deep_minutes: row?.deep_minutes ?? null,
    light_minutes: row?.light_minutes ?? null,
    rem_minutes: row?.rem_minutes ?? null,
    awake_minutes: row?.awake_minutes ?? null,
  })
})

// GET /api/wellness/week?week=YYYY-Www (default this week, Monday to Sunday) — the week's steps and sleep together:
// total and average steps, average sleep, and how many days met each goal. Days with nothing synced are left out of
// the averages rather than counted as 0.
router.get('/week', (req: Request, res: Response) => {
  let bounds: { start: string; end: string }
  try {
    bounds = getISOWeekBounds(typeof req.query.week === 'string' ? req.query.week : undefined)
  } catch {
    res.status(400).json({ error: 'week must look like 2026-W05' })
    return
  }
  const db = getDb()
  const rows = db.prepare('SELECT date, steps, step_goal, sleep_minutes FROM daily_wellness WHERE date >= ? AND date <= ? ORDER BY date')
    .all(bounds.start, bounds.end) as Array<Pick<Row, 'date' | 'steps' | 'step_goal' | 'sleep_minutes'>>
  const g = goals(db)
  const stepDays = rows.filter((r) => r.steps !== null)
  const nights = rows.filter((r) => r.sleep_minutes !== null)
  const stepsTotal = stepDays.reduce((s, r) => s + (r.steps as number), 0)
  const sleepTotal = nights.reduce((s, r) => s + (r.sleep_minutes as number), 0)
  const sleepGoal = g.sleepHours === null ? null : Math.round(g.sleepHours * 60)
  // A day counts against your goal, or that day's Garmin goal when you have not set one
  const stepGoalFor = (r: { step_goal: number | null }) => g.steps ?? r.step_goal
  res.json({
    start: bounds.start,
    end: bounds.end,
    has_data: hasData(db),
    days: rows.map((r) => ({ date: r.date, steps: r.steps, sleep_minutes: r.sleep_minutes })),
    steps_total: stepsTotal,
    steps_days: stepDays.length,
    steps_average: stepDays.length ? Math.round(stepsTotal / stepDays.length) : null,
    step_goal: g.steps,
    steps_goal_met: stepDays.filter((r) => { const goal = stepGoalFor(r); return goal !== null && (r.steps as number) >= goal }).length,
    sleep_nights: nights.length,
    sleep_average_minutes: nights.length ? Math.round(sleepTotal / nights.length) : null,
    sleep_goal_minutes: sleepGoal,
    sleep_goal_met: sleepGoal === null ? 0 : nights.filter((r) => (r.sleep_minutes as number) >= sleepGoal).length,
  })
})

export default router
