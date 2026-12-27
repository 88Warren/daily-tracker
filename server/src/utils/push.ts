import webpush from 'web-push'
import { getDb, runWithDb, userDbExists } from '../db/database'
import { authEnabled } from '../auth/config'
import { nonOwnerUserIds } from '../auth/store'
import { runReminders } from './reminders'
import type { PushPayload } from './reminders'

const CHECK_EVERY_MS = 60 * 1000
// A reminder that has not been delivered within an hour is no longer worth showing
const TTL_SECONDS = 60 * 60

export function pushConfigured(): boolean {
  return Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)
}

export function publicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null
}

let ready = false
function setup() {
  if (ready) return
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
    process.env.VAPID_PUBLIC_KEY as string,
    process.env.VAPID_PRIVATE_KEY as string,
  )
  ready = true
}

interface SubscriptionRow { endpoint: string; p256dh: string; auth: string }

/** Sends to every saved device (or just one), drops devices that no longer exist, returns how many it reached. */
export async function sendPush(payload: PushPayload, onlyEndpoint?: string): Promise<number> {
  if (!pushConfigured()) return 0
  setup()
  const db = getDb()
  const rows = (onlyEndpoint
    ? db.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ?').all(onlyEndpoint)
    : db.prepare('SELECT * FROM push_subscriptions').all()) as SubscriptionRow[]
  let delivered = 0
  for (const row of rows) {
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify(payload),
        { TTL: TTL_SECONDS },
      )
      delivered++
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      // 404 and 410 mean the phone removed the subscription
      if (status === 404 || status === 410) db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(row.endpoint)
      else console.error('Push notification failed:', status ?? e)
    }
  }
  return delivered
}

/** Sends the reminder that is due for one account, if any. Each account has its own devices and goals. */
async function checkOne(now: Date, builtins: boolean) {
  await runReminders(now, (payload) => sendPush(payload), { builtins })
}

/**
 * Checks once a minute whether a reminder is due, for the original account and for every other account.
 * Does nothing until the VAPID keys are set.
 */
export function startReminderSchedule(): void {
  if (!pushConfigured()) {
    console.log('Reminders are off: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to turn them on')
    return
  }
  setInterval(async () => {
    const now = new Date()
    try {
      await checkOne(now, true)
    } catch (e) {
      console.error('Reminder check failed:', e)
    }
    if (!authEnabled()) return
    for (const id of nonOwnerUserIds()) {
      if (!userDbExists(id)) continue
      try {
        await runWithDb(id, () => checkOne(now, false))
      } catch (e) {
        console.error(`Reminder check failed for account ${id}:`, e)
      }
    }
  }, CHECK_EVERY_MS).unref()
}
