import { Router, Request, Response } from 'express'
import { getDb, runWithDb, userDbExists } from '../db/database'
import { authEnabled } from '../auth/config'
import { nonOwnerUserIds } from '../auth/store'
import { createToken, getConnection, ingestWorkouts, publicStatus, recordProblem, recordResult, tokenMatches, workoutsIn } from '../utils/appleHealth'

/**
 * Which account a token belongs to: null for the original account (tracker.db), a user id for any other, or
 * undefined when no account has it. Each account makes its own token in Settings and keeps only its hash.
 */
function accountForToken(token: string): number | null | undefined {
  if (tokenMatches(token)) return null // outside a request scope getDb() is the original account
  if (!authEnabled()) return undefined
  for (const id of nonOwnerUserIds()) {
    if (userDbExists(id) && runWithDb(id, () => tokenMatches(token))) return id
  }
  return undefined
}
/**
 * POST /api/apple-health/ingest: called by the Health Auto Export app on the iPhone, which cannot sign in
 * with a cookie. It sends the token made in Settings as "Authorization: Bearer <token>". Mounted before sign-in.
 * The token says whose runs and walks these are, so they are saved in that account's own database.
 */
export const ingestRouter = Router()
ingestRouter.post('/ingest', (req: Request, res: Response) => {
  const header = req.get('authorization') ?? ''
  const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1] ?? ''
  const account = token ? accountForToken(token) : undefined
  if (account === undefined) {
    res.status(401).json({ error: 'Invalid token' })
    return
  }
  const inAccount = <T>(fn: () => T): T => (account === null ? fn() : runWithDb(account, fn))
  const workouts = workoutsIn(req.body)
  if (!workouts) {
    // The automation may be set to Health Metrics, not Workouts
    inAccount(() => recordProblem('The last request had no workouts. In Health Auto Export, set the Data Type to Workouts.'))
    res.status(400).json({ error: 'No workouts in the request' })
    return
  }
  const result = inAccount(() => {
    const r = ingestWorkouts(workouts)
    recordResult(r)
    return r
  })
  res.json(result)
})

/** Settings for the signed-in account: its own token and status. Mounted after sign-in. */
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
