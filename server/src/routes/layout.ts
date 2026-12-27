import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

const PAGES = ['today', 'week', 'month', 'year']
const ID_RE = /^[A-Za-z0-9_:.-]{1,64}$/
const MAX_IDS = 300

export function readList(key: string): string[] {
  const row = getDb().prepare('SELECT value FROM ui_layout WHERE key = ?').get(key) as { value: string } | undefined
  if (!row) return []
  try {
    const parsed = JSON.parse(row.value)
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : []
  } catch {
    return []
  }
}

export function writeList(key: string, ids: string[]) {
  getDb()
    .prepare(`
      INSERT INTO ui_layout (key, value, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `)
    .run(key, JSON.stringify(ids))
}

/** Returns a de-duplicated list of valid ids, or null if the input is not a valid id list. */
function cleanIds(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length > MAX_IDS) return null
  if (!input.every((v) => typeof v === 'string' && ID_RE.test(v))) return null
  return Array.from(new Set(input as string[]))
}

function snapshot() {
  const orders: Record<string, string[]> = {}
  for (const page of PAGES) orders[page] = readList(`order:${page}`)
  return { orders, hidden: readList('hidden') }
}

// GET /api/layout
router.get('/', (_req: Request, res: Response) => {
  res.json(snapshot())
})

// PUT /api/layout — body: { page, order } and/or { hidden }
router.put('/', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>

  let order: string[] | null = null
  if ('order' in body || 'page' in body) {
    if (typeof body.page !== 'string' || !PAGES.includes(body.page)) {
      res.status(400).json({ error: `page must be one of ${PAGES.join(', ')}` })
      return
    }
    order = cleanIds(body.order)
    if (!order) { res.status(400).json({ error: 'order must be a list of card ids' }); return }
  }

  let hidden: string[] | null = null
  if ('hidden' in body) {
    hidden = cleanIds(body.hidden)
    if (!hidden) { res.status(400).json({ error: 'hidden must be a list of card ids' }); return }
  }

  if (!order && !hidden) { res.status(400).json({ error: 'Nothing to save' }); return }

  if (order) writeList(`order:${body.page as string}`, order)
  if (hidden) writeList('hidden', hidden)
  res.json(snapshot())
})

export default router
