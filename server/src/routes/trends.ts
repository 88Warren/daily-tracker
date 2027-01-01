import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

// A run counts as a 5K when its distance is in this range
const FIVE_K_KM = 5
const FIVE_K_MIN_KM = 4.8
const FIVE_K_MAX_KM = 5.3

// GET /api/trends?start=2025-01-01&end=2025-01-31
// Returns everything the Trends page needs in one call.
router.get('/', (req: Request, res: Response) => {
  const db = getDb()
  const { start, end } = req.query as { start?: string; end?: string }

  if (!start || !end) {
    res.status(400).json({ error: 'start and end query params required' })
    return
  }

  // ── Summary stats ───────────────────────────────────────────────────────────

  // Alcohol units from drink_entries
  const totalUnits = db.prepare(`
    SELECT COALESCE(SUM(units), 0) as total
    FROM drink_entries
    WHERE date >= ? AND date <= ?
  `).get(start, end) as { total: number }

  // Drink-free days
  const drinkFreeDays = db.prepare(`
    SELECT COUNT(*) as count
    FROM habit_logs
    WHERE habit_key = 'drink_free' AND value = 1 AND date >= ? AND date <= ?
  `).get(start, end) as { count: number }

  // ── Weight & body fat data points ──────────────────────────────────────────

  const weightPoints = db.prepare(`
    SELECT date, weight_kg as value
    FROM body_metrics
    WHERE weight_kg IS NOT NULL AND date >= ? AND date <= ?
    ORDER BY date
  `).all(start, end) as Array<{ date: string; value: number }>

  const bodyFatPoints = db.prepare(`
    SELECT date, body_fat_pct as value
    FROM body_metrics
    WHERE body_fat_pct IS NOT NULL AND date >= ? AND date <= ?
    ORDER BY date
  `).all(start, end) as Array<{ date: string; value: number }>

  // ── Alcohol bar buckets ─────────────────────────────────────────────────────
  // Group by week (YYYY-WW) or month depending on range length — client decides,
  // so we just return daily totals and let the client bucket them.
  const alcoholDaily = db.prepare(`
    SELECT date, COALESCE(SUM(units), 0) as value
    FROM drink_entries
    WHERE date >= ? AND date <= ?
    GROUP BY date
    ORDER BY date
  `).all(start, end) as Array<{ date: string; value: number }>

  // ── Distance bar buckets ────────────────────────────────────────────────────
  const distanceDaily = db.prepare(`
    SELECT date, COALESCE(SUM(km), 0) as value
    FROM activity_entries
    WHERE date >= ? AND date <= ?
    GROUP BY date
    ORDER BY date
  `).all(start, end) as Array<{ date: string; value: number }>

  // ── Lift history ────────────────────────────────────────────────────────────
  // List of exercises that have been logged (for the selector)
  const liftExercises = db.prepare(`
    SELECT DISTINCT exercise
    FROM workout_sets
    WHERE kg IS NOT NULL
    ORDER BY exercise
  `).all() as Array<{ exercise: string }>

  // Best (heaviest) set per day for each exercise in range
  const liftPoints = db.prepare(`
    SELECT date, exercise, MAX(kg) as value, reps
    FROM workout_sets
    WHERE kg IS NOT NULL AND date >= ? AND date <= ?
    GROUP BY date, exercise
    ORDER BY date
  `).all(start, end) as Array<{ date: string; exercise: string; value: number; reps: number }>

  // ── 5K run times ──────────────────────────────────────────────────────────
  // Runs close to 5 km that have a time. GPS distances vary (a parkrun reads 4.9 to 5.2 km), so each
  // time is scaled to exactly 5 km to compare like with like. value is minutes.
  const run5kPoints = db.prepare(`
    SELECT date, km, minutes, minutes * ${FIVE_K_KM} / km AS value
    FROM activity_entries
    WHERE type = 'Run' AND minutes > 0 AND km >= ${FIVE_K_MIN_KM} AND km <= ${FIVE_K_MAX_KM} AND date >= ? AND date <= ?
    ORDER BY date, id
  `).all(start, end) as Array<{ date: string; km: number; minutes: number; value: number }>

  // ── Steps and sleep (from the watch) ──────────────────────────────────────
  const stepsDaily = db.prepare('SELECT date, steps AS value FROM daily_wellness WHERE steps IS NOT NULL AND date >= ? AND date <= ? ORDER BY date')
    .all(start, end) as Array<{ date: string; value: number }>
  // Hours, to one decimal place
  const sleepDaily = db.prepare('SELECT date, ROUND(sleep_minutes / 60.0, 1) AS value FROM daily_wellness WHERE sleep_minutes IS NOT NULL AND date >= ? AND date <= ? ORDER BY date')
    .all(start, end) as Array<{ date: string; value: number }>

  // What this account has ever logged, so a new account can leave out charts it has no data for
  const any = (sql: string) => !!db.prepare(sql).get()
  const has = {
    workouts: any('SELECT 1 FROM workout_sets LIMIT 1') || any('SELECT 1 FROM workout_days LIMIT 1') || any('SELECT 1 FROM workout_sessions LIMIT 1'),
    weight: any('SELECT 1 FROM body_metrics WHERE weight_kg IS NOT NULL LIMIT 1'),
    body_fat: any('SELECT 1 FROM body_metrics WHERE body_fat_pct IS NOT NULL LIMIT 1'),
    lifts: any('SELECT 1 FROM workout_sets WHERE kg IS NOT NULL LIMIT 1'),
    alcohol: any('SELECT 1 FROM drink_entries LIMIT 1') || any("SELECT 1 FROM habit_logs WHERE habit_key = 'drink_free' LIMIT 1"),
    distance: any('SELECT 1 FROM activity_entries LIMIT 1'),
    steps: any('SELECT 1 FROM daily_wellness WHERE steps IS NOT NULL LIMIT 1'),
    sleep: any('SELECT 1 FROM daily_wellness WHERE sleep_minutes IS NOT NULL LIMIT 1'),
    five_k: any(`SELECT 1 FROM activity_entries WHERE type = 'Run' AND minutes > 0 AND km >= ${FIVE_K_MIN_KM} AND km <= ${FIVE_K_MAX_KM} LIMIT 1`),
  }
  res.json({
    start,
    has,
    end,
    summary: {
      total_units:     totalUnits.total,
      drink_free_days: drinkFreeDays.count,
    },
    weight_points:    weightPoints,
    body_fat_points:  bodyFatPoints,
    alcohol_daily:    alcoholDaily,
    distance_daily:   distanceDaily,
    lift_exercises:   liftExercises.map((r) => r.exercise),
    lift_points:      liftPoints,
    run_5k_points:    run5kPoints,
    steps_daily:      stepsDaily,
    sleep_daily:      sleepDaily,
  })
})

export default router
