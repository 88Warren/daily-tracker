import { getDb } from '../db/database'

/**
 * How a goal is logged. quit, mood and weight are special: they do not add up amounts like the first three.
 * both counts sessions and adds up an amount, with one row per session in custom_goal_sessions.
 */
export const INPUT_TYPES = ['counter', 'toggle', 'value', 'quit', 'mood', 'weight', 'both'] as const
export type InputType = (typeof INPUT_TYPES)[number]
/** Types that live on the Today page and have no weekly or monthly roll-up. */
/** Tracked one day at a time, so always a daily goal */
export const DAILY_ONLY_TYPES: readonly string[] = ['quit', 'mood']
/** Have their own card, and cannot be switched to another way of logging. Body weight can repeat daily, weekly, monthly or yearly. */
export const OWN_CARD_TYPES: readonly string[] = ['quit', 'mood', 'weight']
/** Types whose entries are one number per goal per day in custom_goal_logs. */
export const LOGGED_TYPES: readonly string[] = ['counter', 'toggle', 'value', 'mood']

export interface GoalRow {
  id: number
  period: 'day' | 'week' | 'month' | 'year'
  label: string
  unit: string
  target: number
  input_type: InputType
  step: number
  direction: 'above' | 'below'
  display: string
  rollup: number
  fed_by_id: number | null
  q1: number | null
  q2: number | null
  q3: number | null
  q4: number | null
  sort_order: number
  /** quit goals: the day the habit was stopped, and the longest run so far */
  quit_since: string | null
  best_days: number
  /** body weight goals: the weight when the goal was made */
  start_value: number | null
  /** reminder: time like 18:30, and which days (weekdays 0-6 for daily and weekly goals, a day of the month for the rest) */
  remind_time: string | null
  remind_days: string | null
  /** count and amount goals: the amount to reach (target is the number of sessions) and its unit */
  amount_target: number | null
  amount_unit: string
  /** count and amount goals: the details asked for with each session, as JSON (see parseExtras) */
  extras: string | null
  /** amount goals fed by the watch: a key of SOURCES, or null when typed in by hand */
  source: string | null
}

// ── Data sources ──────────────────────────────────────────────────────────────
/**
 * Amount goals can be fed by the watch. Garmin steps and sleep are kept per day in daily_wellness.
 * Where the watch has a value for a day it is used, and anything typed in for that day is ignored.
 * Days the watch has not synced fall back to what was typed in.
 */
export const SOURCES = {
  garmin_steps: { label: 'Garmin steps', column: 'steps', divisor: 1, unit: 'steps' },
  garmin_sleep: { label: 'Garmin sleep', column: 'sleep_minutes', divisor: 60, unit: 'hours' },
} as const
export type SourceKey = keyof typeof SOURCES
export const isSource = (v: unknown): v is SourceKey => typeof v === 'string' && Object.prototype.hasOwnProperty.call(SOURCES, v)

/** What a goal has for each day from start to end, and whether the day's value came from the watch. */
export function goalDays(goalId: number, source: string | null, start: string, end: string): Array<{ date: string; value: number; from_source: boolean }> {
  const db = getDb()
  const typed = db.prepare('SELECT date, value FROM custom_goal_logs WHERE goal_id = ? AND date >= ? AND date <= ? ORDER BY date').all(goalId, start, end) as Array<{ date: string; value: number }>
  if (!isSource(source)) return typed.map((t) => ({ ...t, from_source: false }))
  const { column, divisor } = SOURCES[source] // the column comes from the fixed list above, never from the request
  const watched = db.prepare(`SELECT date, ${column} AS v FROM daily_wellness WHERE ${column} IS NOT NULL AND date >= ? AND date <= ?`).all(start, end) as Array<{ date: string; v: number }>
  const days = new Map<string, { value: number; from_source: boolean }>(typed.map((t) => [t.date, { value: t.value, from_source: false }]))
  for (const w of watched) days.set(w.date, { value: Math.round((w.v / divisor) * 100) / 100, from_source: true })
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) => ({ date, ...d }))
}

// ── Extra details for sessions ────────────────────────────────────────────────
export interface GoalChoice { label: string; options: string[] }
export interface GoalExtras { note: boolean; choices: GoalChoice[] }
export const NO_EXTRAS: GoalExtras = { note: false, choices: [] }

/** The extras saved on a goal. Anything missing or unreadable means none. */
export function parseExtras(raw: string | null | undefined): GoalExtras {
  if (!raw) return NO_EXTRAS
  try {
    const v = JSON.parse(raw) as Partial<GoalExtras>
    return { note: !!v.note, choices: Array.isArray(v.choices) ? v.choices : [] }
  } catch {
    return NO_EXTRAS
  }
}

/** Checks extras sent by the app. Returns the cleaned value, or the reason it was refused. */
export function cleanExtras(v: unknown): { error: string } | { extras: GoalExtras } {
  if (v === null || v === undefined) return { extras: NO_EXTRAS }
  if (typeof v !== 'object' || Array.isArray(v)) return { error: 'extras must be an object' }
  const { note, choices } = v as { note?: unknown; choices?: unknown }
  if (note !== undefined && typeof note !== 'boolean') return { error: 'extras.note must be true or false' }
  const out: GoalChoice[] = []
  if (choices !== undefined) {
    if (!Array.isArray(choices) || choices.length > 2) return { error: 'A goal can have up to 2 choices' }
    for (const c of choices as Array<{ label?: unknown; options?: unknown }>) {
      const label = typeof c?.label === 'string' ? c.label.trim() : ''
      if (!label || label.length > 30) return { error: 'Each choice needs a name (max 30 characters)' }
      if (out.some((o) => o.label.toLowerCase() === label.toLowerCase())) return { error: 'Choices need different names' }
      if (!Array.isArray(c.options) || c.options.length < 2 || c.options.length > 12) return { error: `${label} needs 2 to 12 options` }
      const options = (c.options as unknown[]).map((o) => (typeof o === 'string' ? o.trim() : ''))
      if (options.some((o) => !o || o.length > 30)) return { error: 'Each option needs text (max 30 characters)' }
      if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { error: `${label} has the same option twice` }
      out.push({ label, options })
    }
  }
  return { extras: { note: note === true, choices: out } }
}

// ── Date helpers (local time, so dates never shift across midnight/UTC) ──────
export const pad = (n: number) => String(n).padStart(2, '0')
export const isoLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export function parseDate(s?: unknown): Date {
  if (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const n = new Date()
  return new Date(n.getFullYear(), n.getMonth(), n.getDate())
}
export function weekBounds(d: Date) {
  const diff = d.getDay() === 0 ? -6 : 1 - d.getDay()
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff)
  const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)
  return { start: isoLocal(mon), end: isoLocal(sun) }
}
/** Whole days from one ISO date to another. */
export function daysBetween(from: string, to: string): number {
  const a = parseDate(from)
  const b = parseDate(to)
  return Math.round((b.getTime() - a.getTime()) / 86_400_000)
}

// ── Computed progress ────────────────────────────────────────────────────────
export function withProgress(g: GoalRow, date: Date) {
  const db = getDb()
  const sum = (goalId: number, start: string, end: string) => {
    const source = goalId === g.id ? g.source : ((db.prepare('SELECT source FROM custom_goals WHERE id = ?').get(goalId) as { source: string | null } | undefined)?.source ?? null)
    return goalDays(goalId, source, start, end).reduce((n, d) => n + d.value, 0)
  }
  const day = isoLocal(date)
  const week = weekBounds(date)
  const y = date.getFullYear()
  const month = `${y}-${pad(date.getMonth() + 1)}`
  const out: Record<string, unknown> = {
    ...g,
    rollup: !!g.rollup,
    today_value: sum(g.id, day, day),
    source_label: isSource(g.source) ? SOURCES[g.source].label : null,
    // true when today's number came from the watch, so typing one in would be ignored
    source_today: isSource(g.source) && goalDays(g.id, g.source, day, day).some((d) => d.from_source),
  }
  if (g.input_type === 'both') {
    // Each session counts as many times as it was done (rounds), so three rounds in one go count three
    const total = (start: string, end: string) =>
      db.prepare('SELECT COALESCE(SUM(times), 0) AS n, COALESCE(SUM(amount), 0) AS a FROM custom_goal_sessions WHERE goal_id = ? AND date >= ? AND date <= ?')
        .get(g.id, start, end) as { n: number; a: number }
    const today = total(day, day)
    out.today_value = today.n
    out.extras = parseExtras(g.extras)
    out.today_sessions = (db.prepare('SELECT id, amount, times, note, choices FROM custom_goal_sessions WHERE goal_id = ? AND date = ? ORDER BY id').all(g.id, day) as Array<{ id: number; amount: number; times: number; note: string | null; choices: string | null }>)
      .map((s) => ({ id: s.id, amount: s.amount, times: s.times, note: s.note, choices: s.choices ? JSON.parse(s.choices) : {} }))
    out.today_amount = Math.round(today.a * 1000) / 1000
    const span = g.period === 'day' ? { start: day, end: day }
      : g.period === 'week' ? week
      : g.period === 'month' ? { start: `${month}-01`, end: `${month}-31` }
      : { start: `${y}-01-01`, end: `${y}-12-31` }
    const now = total(span.start, span.end)
    out.current = now.n
    out.amount_current = Math.round(now.a * 1000) / 1000
    if (g.period === 'day') {
      const w = total(week.start, week.end)
      out.week_total = w.n
      out.week_target = g.target * 7
      out.week_amount = Math.round(w.a * 1000) / 1000
      out.week_amount_target = (g.amount_target ?? 0) * 7
    } else if (g.period === 'year') {
      const m = total(`${month}-01`, `${month}-31`)
      out.month_total = m.n
      out.month_amount = Math.round(m.a * 1000) / 1000
    }
    out.fed_by_label = null
    return out
  }
  if (g.input_type === 'quit') {
    const days = g.quit_since ? Math.max(0, daysBetween(g.quit_since, day)) : 0
    out.quit_days = days
    out.best_days = Math.max(g.best_days ?? 0, days)
    out.current = days
  } else if (g.input_type === 'weight') {
    // Weight is logged with the body metrics, so it also feeds the weight chart on History
    const latest = db.prepare('SELECT weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL AND date <= ? ORDER BY date DESC LIMIT 1')
      .get(day) as { weight_kg: number } | undefined
    out.latest_weight = latest?.weight_kg ?? null
    out.current = latest?.weight_kg ?? 0
  } else if (g.period === 'day') {
    out.current = out.today_value
    out.week_total = sum(g.id, week.start, week.end)
    out.week_target = g.target * 7
  } else {
    // Weekly, monthly and yearly goals add up their own logs plus those of the goals that fill them in
    const feeder = g.fed_by_id
      ? (db.prepare('SELECT id, label FROM custom_goals WHERE id = ?').get(g.fed_by_id) as { id: number; label: string } | undefined)
      : undefined
    const total = (goalId: number, start: string, end: string, depth = 0): number => {
      const next = depth < 4
        ? (db.prepare('SELECT fed_by_id FROM custom_goals WHERE id = ?').get(goalId) as { fed_by_id: number | null } | undefined)?.fed_by_id
        : null
      return sum(goalId, start, end) + (next ? total(next, start, end, depth + 1) : 0)
    }
    if (g.period === 'week') {
      out.current = total(g.id, week.start, week.end)
    } else if (g.period === 'month') {
      out.current = total(g.id, `${month}-01`, `${month}-31`)
    } else {
      out.current = total(g.id, `${y}-01-01`, `${y}-12-31`)
      out.month_total = total(g.id, `${month}-01`, `${month}-31`)
    }
    out.fed_by_label = feeder?.label ?? null
  }
  return out
}
