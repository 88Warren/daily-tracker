import { Router, Request, Response } from 'express'
import { SERVICES, buildSummary, cleanValues, getExternal, saveExternal, serviceDef } from '../utils/yearReview'

const router = Router()

function yearOf(v: unknown): number | null {
  const n = Number(v)
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null
}

// GET /api/review/services — which services can be filled in, and their fields
router.get('/services', (_req: Request, res: Response) => {
  res.json({ services: SERVICES })
})

// GET /api/review/summary?year=2025 — your own year, worked out from what you logged,
// with the year before for comparison
router.get('/summary', (req: Request, res: Response) => {
  const year = yearOf(req.query.year ?? new Date().getFullYear())
  if (year === null) {
    res.status(400).json({ error: 'year must be a year such as 2025' })
    return
  }
  const summary = buildSummary(year)
  const before = buildSummary(year - 1)
  const had = before.movement.active_days > 0 || before.alcohol.units > 0 || before.books.finished > 0 || before.weights.sets > 0
  res.json({
    ...summary,
    previous: had
      ? {
          year: year - 1,
          active_days: before.movement.active_days,
          miles_total: before.movement.miles_total,
          weights_sessions: before.weights.sessions,
          alcohol_units: before.alcohol.units,
          drink_free_days: before.alcohol.drink_free_days,
          books: before.books.finished,
        }
      : null,
  })
})

// GET /api/review/external?year=2025 — what you typed in from other services, and the year before
router.get('/external', (req: Request, res: Response) => {
  const year = yearOf(req.query.year ?? new Date().getFullYear())
  if (year === null) {
    res.status(400).json({ error: 'year must be a year such as 2025' })
    return
  }
  res.json({ year, services: getExternal(year), previous: getExternal(year - 1) })
})

// PUT /api/review/external/:service?year=2025 — body { values }. Replaces that service's numbers for the year;
// saving with nothing filled in removes them.
router.put('/external/:service', (req: Request, res: Response) => {
  const year = yearOf(req.query.year)
  const def = serviceDef(String(req.params.service))
  if (year === null || !def) {
    res.status(400).json({ error: 'A valid year and service are required' })
    return
  }
  const values = cleanValues(def, req.body?.values)
  if (typeof values === 'string') {
    res.status(400).json({ error: values })
    return
  }
  saveExternal(year, def.key, values)
  res.json({ year, service: def.key, values, services: getExternal(year) })
})

export default router
