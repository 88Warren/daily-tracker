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
])

// GET /api/settings — returns all settings as a flat object
router.get('/', (_req: Request, res: Response) => {
  const db = getDb()
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{ key: string; value: string }>
  const settings: Record<string, string | number> = {}
  for (const row of rows) {
    // Coerce numeric values
    const num = Number(row.value)
    settings[row.key] = isNaN(num) || row.key === 'theme' ? row.value : num
  }
  res.json({ settings })
})

// PUT /api/settings — update one or more settings
// Body: { kcal_target?: number, protein_target?: number, ... }
router.put('/', (req: Request, res: Response) => {
  const db = getDb()
  const body = req.body as Record<string, unknown>
  const upsert = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `)
  const updates = db.transaction((data: Record<string, unknown>) => {
    for (const [key, val] of Object.entries(data)) {
      if (!ALLOWED_KEYS.has(key)) continue
      upsert.run(key, String(val))
    }
  })
  updates(body)
  // Return updated settings
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{ key: string; value: string }>
  const settings: Record<string, string | number> = {}
  for (const row of rows) {
    const num = Number(row.value)
    settings[row.key] = isNaN(num) || row.key === 'theme' ? row.value : num
  }
  res.json({ settings })
})

export default router
