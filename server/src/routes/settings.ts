import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

const ALLOWED_KEYS = new Set([
  'kcal_target',
  'protein_target',
  'water_target',
  'pressups_target',
  'alcohol_weekly_target',
  'theme',
  // Accent colour, gold unless changed
  'accent',
  // The colour behind accent = custom, as #RRGGBB
  'accent_custom',
  // Optional trackers: 1 on, 0 off. Not set means on (the original account).
  'track_food',
  'track_water',
  'track_workouts',
  // Weights training (programmes and sets) on the Workout page: 1 on, 0 off. Not set means on.
  'track_weights',
  // How distances and weights are shown and typed in. Data is stored in km and kg either way.
  'distance_unit',
  'weight_unit',
  // Your goals for steps (a day) and sleep (hours a night), from the watch
  'steps_target',
  'sleep_target',
])
// Settings that only take one of a few words
const CHOICES: Record<string, string[]> = {
  distance_unit: ['mi', 'km'],
  weight_unit: ['kg', 'lb', 'st'],
  theme: ['light', 'dark'],
  accent: ['gold', 'rose', 'coral', 'green', 'teal', 'blue', 'purple', 'custom'],
}
// Targets that can be removed again (null), because a goal is optional
const CLEARABLE = new Set(['water_target', 'kcal_target', 'protein_target', 'steps_target', 'sleep_target'])
// Sensible ranges for number settings that have one
const RANGES: Record<string, [number, number]> = {
  steps_target: [100, 100000],
  sleep_target: [1, 16],
}

// GET /api/settings — returns all settings as a flat object
router.get('/', (_req: Request, res: Response) => {
  const db = getDb()
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{ key: string; value: string }>
  const settings: Record<string, string | number> = {}
  for (const row of rows) {
    // Coerce numeric values
    const num = Number(row.value)
    settings[row.key] = isNaN(num) || row.key in CHOICES ? row.value : num
  }
  res.json({ settings })
})

// PUT /api/settings — update one or more settings
// Body: { kcal_target?: number, protein_target?: number, ... }
router.put('/', (req: Request, res: Response) => {
  const db = getDb()
  const body = (req.body ?? {}) as Record<string, unknown>
  for (const [key, [lo, hi]] of Object.entries(RANGES)) {
    const v = body[key]
    if (v === null || v === undefined || v === '') continue
    const n = Number(v)
    if (!Number.isFinite(n) || n < lo || n > hi) {
      res.status(400).json({ error: `${key} must be from ${lo} to ${hi}` })
      return
    }
  }
  if (body.accent_custom !== undefined && body.accent_custom !== null && !/^#[0-9a-fA-F]{6}$/.test(String(body.accent_custom))) {
    res.status(400).json({ error: 'accent_custom must be a colour like #3A7BD5' })
    return
  }
  for (const [key, allowed] of Object.entries(CHOICES)) {
    if (key in body && body[key] !== null && body[key] !== undefined && !allowed.includes(String(body[key]))) {
      res.status(400).json({ error: `${key} must be one of ${allowed.join(', ')}` })
      return
    }
  }
  const upsert = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `)
  const updates = db.transaction((data: Record<string, unknown>) => {
    for (const [key, val] of Object.entries(data)) {
      if (!ALLOWED_KEYS.has(key)) continue
      if (val === null && CLEARABLE.has(key)) { db.prepare('DELETE FROM app_settings WHERE key = ?').run(key); continue }
      if (val === null || val === undefined) continue
      upsert.run(key, String(val))
    }
  })
  updates(body)
  // Return updated settings
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{ key: string; value: string }>
  const settings: Record<string, string | number> = {}
  for (const row of rows) {
    const num = Number(row.value)
    settings[row.key] = isNaN(num) || row.key in CHOICES ? row.value : num
  }
  res.json({ settings })
})

export default router
