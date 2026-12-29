import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { createToken, getConnection, ingestWorkouts, publicStatus, recordProblem, recordResult, tokenMatches, workoutsIn } from '../utils/appleHealth'

/**
 * POST /api/apple-health/ingest: called by the Health Auto Export app on the iPhone, which cannot sign in
 * with a cookie. It sends the token made in Settings as "Authorization: Bearer <token>". Mounted before sign-in.
 */
export const ingestRouter = Router()
ingestRouter.post('/ingest', (req: Request, res: Response) => {
  const header = req.get('authorization') ?? ''
  const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? ''
  if (!tokenMatches(token)) {
    res.status(401).json({ error: 'Invalid token' })
    return
  }
  const workouts = workoutsIn(req.body)
  if (!workouts) {
    // The automation may be set to Health Metrics, not Workouts
    recordProblem('The last request had no workouts. In Health Auto Export, set the Data Type to Workouts.')
    res.status(400).json({ error: 'No workouts in the request' })
    return
  }
  const result = ingestWorkouts(workouts)
  recordResult(result)
  res.json(result)
})

/** Settings for the owner's account. Mounted after sign-in. */
const router = Router()

// GET /api/apple-health: whether it is connected and what the last request did. The token is never sent back.
router.get('/', (_req: Request, res: Response) => {
  res.json(publicStatus())
})

// POST /api/apple-health/token: makes a new token, replacing any old one. The token is shown once.
router.post('/token', (_req: Request, res: Response) => {
  const token = createToken()
  res.status(201).json({ token, status: publicStatus() })
})

// DELETE /api/apple-health: forget the token. Activities already received stay.
router.delete('/', (_req: Request, res: Response) => {
  if (getConnection()) getDb().prepare('DELETE FROM apple_health_connection WHERE id = 1').run()
  res.json(publicStatus())
})

export default router
