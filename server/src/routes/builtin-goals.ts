import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { readList, writeList } from './layout'
import { BUILT_IN_FEATURES, BuiltInFeature, BuiltInTarget, featureByKey } from '../utils/builtinGoals'

const router = Router()
const TRACKER_KEY = { food: 'track_food', water: 'track_water', workouts: 'track_workouts' } as const

type Db = ReturnType<typeof getDb>
const thisYear = () => new Date().getFullYear()

function setSetting(db: Db, key: string, value: string | number) {
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, String(value))
}
const getSetting = (db: Db, key: string): string | undefined =>
  (db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value

function currentValue(db: Db, t: BuiltInTarget): number | null {
  const w = t.where
  if (w.type === 'weekly') {
    const r = db.prepare('SELECT target FROM weekly_goal_targets WHERE year = ? AND goal_key = ?').get(thisYear(), w.goal_key) as { target: number } | undefined
    return r?.target ?? null
  }
  if (w.type === 'yearly') {
    const r = db.prepare('SELECT target FROM goal_targets WHERE year = ? AND goal_key = ?').get(thisYear(), w.goal_key) as { target: number } | undefined
    return r?.target ?? null
  }
  const v = getSetting(db, w.key)
  return v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v)
}

function isEnabled(db: Db, f: BuiltInFeature, hidden: Set<string>): boolean {
  if (f.cards.length > 0) return f.cards.every((c) => !hidden.has(c))
  return f.trackers ? f.trackers.every((t) => getSetting(db, TRACKER_KEY[t]) !== '0') : false
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
/** Weekdays 0 (Sunday) to 6 (Saturday), comma separated; none means every day. */
const validDays = (d: unknown) =>
  d === null || d === undefined || (typeof d === 'string' && d.split(',').every((x) => /^[0-6]$/.test(x)) && new Set(d.split(',')).size === d.split(',').length)

function reminderOf(db: Db, key: string): { time: string | null; days: string | null } {
  const r = db.prepare('SELECT time, days FROM builtin_reminders WHERE feature_key = ?').get(key) as { time: string; days: string | null } | undefined
  return { time: r?.time ?? null, days: r?.days ?? null }
}

function describe(db: Db, hidden: Set<string>) {
  return BUILT_IN_FEATURES.map((f) => ({
    reminder: reminderOf(db, f.key),
    key: f.key,
    label: f.label,
    blurb: f.blurb,
    enabled: isEnabled(db, f, hidden),
    targets: f.targets.map((t) => ({ id: t.id, label: t.label, unit: t.unit, default: t.default, optional: !!t.optional, value: currentValue(db, t) })),
  }))
}

function applyTarget(db: Db, t: BuiltInTarget, value: number | null) {
  const w = t.where
  const year = thisYear()
  if (w.type === 'weekly') {
    if (value === null) return
    db.prepare(`
      INSERT INTO weekly_goal_targets (year, goal_key, target, label, unit) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(year, goal_key) DO UPDATE SET target = excluded.target
    `).run(year, w.goal_key, value, w.label, w.unit)
  } else if (w.type === 'yearly') {
    if (value === null) {
      db.prepare('DELETE FROM goal_targets WHERE year >= ? AND goal_key = ?').run(year, w.goal_key)
      return
    }
    const q = (n: number) => Math.round((value * n) / 4)
    db.prepare(`
      INSERT INTO goal_targets (year, goal_key, target, direction, label, unit, q1, q2, q3, q4) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(year, goal_key) DO UPDATE SET target = excluded.target, q1 = excluded.q1, q2 = excluded.q2, q3 = excluded.q3, q4 = excluded.q4
    `).run(year, w.goal_key, value, w.direction, w.label, w.unit, q(1), q(2), q(3), q(4))
  } else if (value === null) {
    db.prepare('DELETE FROM app_settings WHERE key = ?').run(w.key)
  } else {
    setSetting(db, w.key, value)
  }
}

// GET /api/builtin-goals — every built-in feature, whether this account has it on, and its targets
router.get('/', (_req: Request, res: Response) => {
  const db = getDb()
  res.json({ features: describe(db, new Set(readList('hidden'))) })
})

// PUT /api/builtin-goals/:key — body { targets?: { [id]: number | null }, reminder?: { time: 'HH:MM' | null, days?: '1,3,5' | null } }
// Switches the feature on (its cards, trackers and default targets) and sets any targets given.
router.put('/:key', (req: Request, res: Response) => {
  const f = featureByKey(String(req.params.key))
  if (!f) { res.status(404).json({ error: 'Unknown built-in goal' }); return }
  const given = (req.body?.targets ?? {}) as Record<string, unknown>
  for (const t of f.targets) {
    const v = given[t.id]
    if (v === undefined) continue
    const ok = v === null ? !!t.optional : typeof v === 'number' && Number.isFinite(v) && v > 0
    if (!ok) { res.status(400).json({ error: `${t.label} must be a number above 0${t.optional ? ' or blank' : ''}` }); return }
  }
  const reminder = req.body?.reminder as { time?: unknown; days?: unknown } | undefined
  if (reminder !== undefined) {
    const timeOk = reminder?.time === null || (typeof reminder?.time === 'string' && HHMM.test(reminder.time))
    if (!timeOk || !validDays(reminder?.days) || (reminder?.time === null && reminder?.days)) {
      res.status(400).json({ error: 'reminder needs a time like 18:30 (or null to turn it off) and weekdays from 0 to 6' })
      return
    }
  }
  const db = getDb()
  db.transaction(() => {
    if (reminder?.time === null) db.prepare('DELETE FROM builtin_reminders WHERE feature_key = ?').run(f.key)
    else if (reminder) {
      db.prepare(`
        INSERT INTO builtin_reminders (feature_key, time, days) VALUES (?, ?, ?)
        ON CONFLICT(feature_key) DO UPDATE SET time = excluded.time, days = excluded.days
      `).run(f.key, reminder.time as string, (reminder.days as string | null | undefined) || null)
    }
    writeList('hidden', readList('hidden').filter((id) => !f.cards.includes(id)))
    for (const tracker of f.trackers ?? []) setSetting(db, TRACKER_KEY[tracker], 1)
    for (const t of f.targets) applyTarget(db, t, given[t.id] === undefined ? t.default : (given[t.id] as number | null))
  })()
  res.json({ features: describe(db, new Set(readList('hidden'))) })
})

// DELETE /api/builtin-goals/:key — switches the feature off. What was logged is kept.
router.delete('/:key', (req: Request, res: Response) => {
  const f = featureByKey(String(req.params.key))
  if (!f) { res.status(404).json({ error: 'Unknown built-in goal' }); return }
  const db = getDb()
  db.transaction(() => {
    db.prepare('DELETE FROM builtin_reminders WHERE feature_key = ?').run(f.key)
    writeList('hidden', [...new Set([...readList('hidden'), ...f.cards])])
    const year = thisYear()
    for (const t of f.targets) {
      const w = t.where
      if (w.type === 'weekly') db.prepare('DELETE FROM weekly_goal_targets WHERE year >= ? AND goal_key = ?').run(year, w.goal_key)
      else if (w.type === 'yearly') db.prepare('DELETE FROM goal_targets WHERE year >= ? AND goal_key = ?').run(year, w.goal_key)
      else db.prepare('DELETE FROM app_settings WHERE key = ?').run(w.key)
    }
    // Water has no card of its own, so switching it off means turning the water tracker off
    if (f.cards.length === 0) for (const tracker of f.trackers ?? []) setSetting(db, TRACKER_KEY[tracker], 0)
  })()
  res.json({ features: describe(db, new Set(readList('hidden'))) })
})

export default router
