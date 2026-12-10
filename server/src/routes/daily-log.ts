import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

function isEntryKey(key: string): boolean {
  if (key === 'settings' || key === 'books') return true
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false

  const date = new Date(`${key}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === key
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

router.get('/', (_req: Request, res: Response) => {
  const rows = getDb()
    .prepare('SELECT entry_key, value FROM daily_log_data ORDER BY entry_key')
    .all() as Array<{ entry_key: string; value: string }>

  const entries: Record<string, unknown> = {}
  for (const row of rows) {
    entries[row.entry_key] = JSON.parse(row.value)
  }
  res.json({ entries })
})

router.put('/:key', (req: Request, res: Response) => {
  const key = req.params.key
  if (typeof key !== 'string' || !isEntryKey(key)) {
    res.status(400).json({ error: 'key must be a valid date, "settings", or "books"' })
    return
  }
  if (!isRecord(req.body)) {
    res.status(400).json({ error: 'value must be a JSON object' })
    return
  }

  getDb().prepare(`
    INSERT INTO daily_log_data (entry_key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(entry_key) DO UPDATE SET
      value = excluded.value,
      updated_at = datetime('now')
  `).run(key, JSON.stringify(req.body))

  res.json({ key, value: req.body })
})

export default router
