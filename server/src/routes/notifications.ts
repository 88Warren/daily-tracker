import { Router, Request, Response } from 'express'
import { getDb, getRequestUserId } from '../db/database'
import { publicKey, pushConfigured, sendPush } from '../utils/push'
import { REMINDERS, REMINDER_KINDS, getPrefs, getTimezone, isValidTimezone } from '../utils/reminders'

const router = Router()

const MAX_SUBSCRIPTIONS = 20
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

function setTimezone(tz: string) {
  getDb().prepare(`
    INSERT INTO app_settings (key, value, updated_at) VALUES ('timezone', ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(tz)
}

function status() {
  const labels = new Map(REMINDERS.map((r) => [r.kind, r.label]))
  return {
    configured: pushConfigured(),
    public_key: publicKey(),
    timezone: getTimezone(),
    devices: (getDb().prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get() as { n: number }).n,
    // The built-in reminders (press-ups, food, water...) belong to the original account. Others get reminders for their own goals.
    reminders: getRequestUserId() === null ? getPrefs().map((p) => ({ ...p, label: labels.get(p.kind) })) : [],
  }
}

// GET /api/notifications — whether push is set up, the reminders and their times
router.get('/', (_req: Request, res: Response) => {
  res.json(status())
})

// PUT /api/notifications — body { reminders?: [{ kind, enabled, time }], timezone? }
router.put('/', (req: Request, res: Response) => {
  const db = getDb()
  const { reminders, timezone } = req.body as { reminders?: unknown; timezone?: unknown }
  if (timezone !== undefined && (typeof timezone !== 'string' || !isValidTimezone(timezone))) {
    res.status(400).json({ error: 'timezone is not recognised' })
    return
  }
  if (reminders !== undefined && getRequestUserId() === null) {
    if (!Array.isArray(reminders)) {
      res.status(400).json({ error: 'reminders must be a list' })
      return
    }
    for (const r of reminders as Array<{ kind?: unknown; enabled?: unknown; time?: unknown }>) {
      if (!REMINDER_KINDS.includes(r?.kind as never) || typeof r.enabled !== 'boolean' || typeof r.time !== 'string' || !HHMM.test(r.time)) {
        res.status(400).json({ error: 'each reminder needs a kind, enabled true or false, and a time like 17:30' })
        return
      }
    }
    const upsert = db.prepare(`
      INSERT INTO reminder_prefs (kind, enabled, time) VALUES (?, ?, ?)
      ON CONFLICT(kind) DO UPDATE SET enabled = excluded.enabled, time = excluded.time
    `)
    db.transaction(() => {
      for (const r of reminders as Array<{ kind: string; enabled: boolean; time: string }>) upsert.run(r.kind, r.enabled ? 1 : 0, r.time)
    })()
  }
  if (typeof timezone === 'string') setTimezone(timezone)
  res.json(status())
})

// POST /api/notifications/subscribe — body { subscription: { endpoint, keys: { p256dh, auth } }, timezone? }
router.post('/subscribe', (req: Request, res: Response) => {
  const db = getDb()
  const sub = req.body?.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined
  const endpoint = sub?.endpoint
  const p256dh = sub?.keys?.p256dh
  const auth = sub?.keys?.auth
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !/^https:\/\//.test(endpoint)
    || typeof p256dh !== 'string' || p256dh.length > 200 || typeof auth !== 'string' || auth.length > 100) {
    res.status(400).json({ error: 'A push subscription with an https endpoint and keys is required' })
    return
  }
  const known = db.prepare('SELECT 1 FROM push_subscriptions WHERE endpoint = ?').get(endpoint)
  const total = (db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get() as { n: number }).n
  if (!known && total >= MAX_SUBSCRIPTIONS) {
    res.status(400).json({ error: 'Too many devices are subscribed' })
    return
  }
  db.prepare(`
    INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES (?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth
  `).run(endpoint, p256dh, auth)
  const tz = req.body?.timezone
  if (typeof tz === 'string' && isValidTimezone(tz)) setTimezone(tz)
  res.status(201).json(status())
})

// POST /api/notifications/unsubscribe — body { endpoint }
router.post('/unsubscribe', (req: Request, res: Response) => {
  const endpoint = req.body?.endpoint
  if (typeof endpoint !== 'string') {
    res.status(400).json({ error: 'endpoint is required' })
    return
  }
  getDb().prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint)
  res.json(status())
})

// POST /api/notifications/test — body { endpoint? }: sends a test to that device, or to all of them
router.post('/test', async (req: Request, res: Response) => {
  if (!pushConfigured()) {
    res.status(409).json({ error: 'Notifications are not set up on the server' })
    return
  }
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : undefined
  const delivered = await sendPush({ title: 'Tracker', body: 'Notifications are working.', url: '/settings', tag: 'test' }, endpoint)
  if (delivered === 0) {
    res.status(502).json({ error: 'The test could not be delivered. Turn notifications off and on again on this device.' })
    return
  }
  res.json({ delivered })
})

export default router
