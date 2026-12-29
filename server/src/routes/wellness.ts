import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
const router = Router()
interface Row {
  date: string
  steps: number | null
  step_goal: number | null
  sleep_minutes: number | null
  sleep_score: number | null
  deep_minutes: number | null
  light_minutes: number | null
  rem_minutes: number | null
  awake_minutes: number | null
}
// GET /api/wellness?date=YYYY-MM-DD — that day's steps and sleep from the watch. has_data says whether any have ever been
// synced, so the dashboard can leave the cards out for someone with no watch connected.
router.get('/', (req: Request, res: Response) => {
  const date = typeof req.query.date === 'string' ? req.query.date : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: 'date must be YYYY-MM-DD' })
    return
  }
  const db = getDb()
  const row = db.prepare('SELECT date, steps, step_goal, sleep_minutes, sleep_score, deep_minutes, light_minutes, rem_minutes, awake_minutes FROM daily_wellness WHERE date = ?').get(date) as Row | undefined
  const any = db.prepare('SELECT 1 FROM daily_wellness LIMIT 1').get() !== undefined
  res.json({
    date,
    has_data: any,
    steps: row?.steps ?? null,
    step_goal: row?.step_goal ?? null,
    sleep_minutes: row?.sleep_minutes ?? null,
    sleep_score: row?.sleep_score ?? null,
    deep_minutes: row?.deep_minutes ?? null,
    light_minutes: row?.light_minutes ?? null,
    rem_minutes: row?.rem_minutes ?? null,
    awake_minutes: row?.awake_minutes ?? null,
  })
})
export default router
