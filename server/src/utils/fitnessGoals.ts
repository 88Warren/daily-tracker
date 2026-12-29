import { getDb } from '../db/database'
import { isoLocal, pad, parseDate, weekBounds } from './customGoals'

/** Activity types a fitness goal can count. They match activity_entries.type. */
export const FITNESS_ACTIVITIES = ['Run', 'Walk'] as const
export const FITNESS_MEASURES = ['distance', 'sessions'] as const
export const FITNESS_PERIODS = ['day', 'week', 'month', 'year'] as const

export type FitnessMeasure = (typeof FITNESS_MEASURES)[number]
export type FitnessPeriod = (typeof FITNESS_PERIODS)[number]

export interface FitnessGoalRow {
  id: number
  label: string
  /** comma separated activity types, e.g. "Run" or "Run,Walk" */
  activities: string
  /** A session only counts when it reaches these. Empty means any logged session counts. */
  min_km: number | null
  min_minutes: number | null
  sort_order: number
  /** reminder: a time like 18:30 and weekdays 0-6 (none means every day) */
  remind_time: string | null
  remind_days: string | null
  created_at: string
}

export interface FitnessMeasureRow {
  id: number
  goal_id: number
  measure: FitnessMeasure
  period: FitnessPeriod
  /** distance is kept in km; sessions is a whole number */
  target: number
}

/** First and last day (inclusive) of the day, week, month or year that contains date. */
export function periodBounds(period: FitnessPeriod, date: Date): { start: string; end: string } {
  const y = date.getFullYear()
  const m = pad(date.getMonth() + 1)
  if (period === 'day') return { start: isoLocal(date), end: isoLocal(date) }
  if (period === 'week') return weekBounds(date)
  if (period === 'month') return { start: `${y}-${m}-01`, end: `${y}-${m}-31` }
  return { start: `${y}-01-01`, end: `${y}-12-31` }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** What the goal's activities add up to between two dates. Manual, Garmin and Apple Health entries all count. */
export function fitnessTotals(goal: FitnessGoalRow, start: string, end: string): { distance: number; sessions: number } {
  const types = goal.activities.split(',').filter(Boolean)
  if (types.length === 0) return { distance: 0, sessions: 0 }
  const rows = getDb()
    .prepare(`SELECT km, minutes FROM activity_entries WHERE type IN (${types.map(() => '?').join(',')}) AND date >= ? AND date <= ?`)
    .all(...types, start, end) as Array<{ km: number; minutes: number }>
  const counted = rows.filter((r) => r.km >= (goal.min_km ?? 0) && r.minutes >= (goal.min_minutes ?? 0))
  return { distance: round2(counted.reduce((n, r) => n + r.km, 0)), sessions: counted.length }
}

/** A goal with its measures and where each stands on the given date. The goal is met only when every measure is met. */
export function fitnessGoalWithProgress(goal: FitnessGoalRow, date: Date) {
  const measures = getDb()
    .prepare('SELECT * FROM fitness_goal_measures WHERE goal_id = ? ORDER BY id')
    .all(goal.id) as FitnessMeasureRow[]
  const withProgress = measures.map((m) => {
    const { start, end } = periodBounds(m.period, date)
    const current = fitnessTotals(goal, start, end)[m.measure === 'distance' ? 'distance' : 'sessions']
    return { id: m.id, measure: m.measure, period: m.period, target: m.target, current, met: current >= m.target }
  })
  return {
    ...goal,
    activities: goal.activities.split(',').filter(Boolean),
    measures: withProgress,
    met: withProgress.length > 0 && withProgress.every((m) => m.met),
  }
}

// ── History and year in review ────────────────────────────────────────────────

/** Where each day, week, month or year that overlaps start to end begins. */
export function periodStarts(period: FitnessPeriod, start: string, end: string): Date[] {
  const out: Date[] = []
  const last = parseDate(end)
  const first = parseDate(start)
  let d: Date
  if (period === 'day') d = first
  else if (period === 'week') d = parseDate(weekBounds(first).start)
  else if (period === 'month') d = new Date(first.getFullYear(), first.getMonth(), 1)
  else d = new Date(first.getFullYear(), 0, 1)
  while (d <= last) {
    out.push(d)
    d = period === 'day' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
      : period === 'week' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)
      : period === 'month' ? new Date(d.getFullYear(), d.getMonth() + 1, 1)
      : new Date(d.getFullYear() + 1, 0, 1)
  }
  return out
}

/**
 * How each target did over every day, week, month or year that overlaps start to end.
 * Periods that ended before the goal was made are left out, so a goal added mid-year is not marked as missed
 * for the weeks before it existed. Periods that have not started yet are left out too.
 */
export function fitnessHistory(goal: FitnessGoalRow, start: string, end: string, today: string = isoLocal(new Date())) {
  const made = goal.created_at.slice(0, 10)
  const measures = getDb()
    .prepare('SELECT * FROM fitness_goal_measures WHERE goal_id = ? ORDER BY id')
    .all(goal.id) as FitnessMeasureRow[]
  return measures.map((m) => {
    const periods = periodStarts(m.period, start, end)
      .map((d) => periodBounds(m.period, d))
      .filter((b) => b.end >= made && b.start <= today)
      .map((b) => {
        const t = fitnessTotals(goal, b.start, b.end)
        const value = m.measure === 'distance' ? t.distance : t.sessions
        return { start: b.start, end: b.end, value, met: value >= m.target, complete: b.end < today }
      })
    // A period still running counts only once it is met
    const counted = periods.filter((p) => p.complete || p.met)
    return {
      id: m.id, measure: m.measure, period: m.period, target: m.target,
      periods,
      met_periods: counted.filter((p) => p.met).length,
      total_periods: counted.length,
    }
  })
}
