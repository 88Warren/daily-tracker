import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'
import { GarminAuthError, GarminError, exchangeKey, getConnection, publicStatus, syncGarmin } from '../utils/garmin'
import { getTimezone, localTime } from '../utils/reminders'

const router = Router()

const EXPIRY_CHOICES = [30, 90, 180, 365]

// GET /api/garmin — whether it is connected and how the last sync went. The key itself is never sent back.
router.get('/', (_req: Request, res: Response) => {
  res.json(publicStatus())
})

// PUT /api/garmin/key — body { api_key, expires_in_days? }. Checks the key with Garmin before saving it.
router.put('/key', async (req: Request, res: Response) => {
  const key = typeof req.body?.api_key === 'string' ? req.body.api_key.trim().replace(/^ApiKey\s+/i, '') : ''
  if (!key || key.length > 500 || /\s/.test(key)) {
    res.status(400).json({ error: 'Paste the key exactly as Garmin showed it' })
    return
  }
  const days = Number(req.body?.expires_in_days)
  if (req.body?.expires_in_days !== undefined && !EXPIRY_CHOICES.includes(days)) {
    res.status(400).json({ error: `expires_in_days must be one of ${EXPIRY_CHOICES.join(', ')}` })
    return
  }
  let token: { token: string; expiresAt: number }
  try {
    token = await exchangeKey(key)
  } catch (e) {
    if (e instanceof GarminAuthError) {
      res.status(400).json({ error: 'Garmin did not accept that key. Check it was copied in full, and that it has not expired.' })
    } else {
      res.status(502).json({ error: e instanceof GarminError ? e.message : 'Could not check the key with Garmin' })
    }
    return
  }
  const today = localTime(new Date(), getTimezone()).date
  const expires = req.body?.expires_in_days === undefined ? null : new Date(Date.parse(today + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10)
  getDb().prepare(`
    INSERT INTO garmin_connection (id, api_key, key_expires_on, access_token, token_expires_at, last_status, last_message, alerted_on, updated_at)
    VALUES (1, ?, ?, ?, ?, 'new', 'Connected. Nothing has been imported yet.', NULL, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET api_key = excluded.api_key, key_expires_on = excluded.key_expires_on,
      access_token = excluded.access_token, token_expires_at = excluded.token_expires_at,
      last_status = 'new', last_message = excluded.last_message, alerted_on = NULL, updated_at = excluded.updated_at
  `).run(key, expires, token.token, token.expiresAt)
  res.status(201).json(publicStatus())
})

// POST /api/garmin/sync — body { days?, dryRun? }. dryRun says what would happen without changing anything.
router.post('/sync', async (req: Request, res: Response) => {
  if (!getConnection()) {
    res.status(409).json({ error: 'Garmin is not connected' })
    return
  }
  const days = req.body?.days === undefined ? undefined : Number(req.body.days)
  if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 365)) {
    res.status(400).json({ error: 'days must be a whole number from 1 to 365' })
    return
  }
  try {
    const result = await syncGarmin({ days, dryRun: req.body?.dryRun === true })
    res.json({ result, status: publicStatus() })
  } catch (e) {
    if (e instanceof GarminAuthError) {
      res.status(401).json({ error: 'Garmin no longer accepts the key. Create a new key in Garmin Connect and paste it here.', status: publicStatus() })
    } else {
      console.error('Garmin sync failed:', e instanceof Error ? e.message : e)
      res.status(502).json({ error: e instanceof Error ? e.message : 'The sync failed', status: publicStatus() })
    }
  }
})

// DELETE /api/garmin — forget the key. Activities already synced stay.
router.delete('/', (_req: Request, res: Response) => {
  getDb().prepare('DELETE FROM garmin_connection WHERE id = 1').run()
  res.json(publicStatus())
})

export default router
