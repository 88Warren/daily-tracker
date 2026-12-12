import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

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

  res.json({
    start,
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
  })
})

export default router
