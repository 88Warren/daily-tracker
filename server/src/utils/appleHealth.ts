import crypto from 'crypto'
import { getDb } from '../db/database'

// Apple Health has no online API: the data stays on the iPhone. The Health Auto Export app on the phone
// reads it and POSTs workouts to /api/apple-health/ingest with this app's token in an Authorization header.
// Only runs and walks with a distance are used, like the Garmin sync.

interface Connection {
  token_hash: string
  last_sync_at: string | null
  last_status: string
  last_message: string | null
}

export function getConnection(): Connection | null {
  return (getDb().prepare('SELECT * FROM apple_health_connection WHERE id = 1').get() as Connection | undefined) ?? null
}

export interface PublicStatus {
  connected: boolean
  last_sync_at: string | null
  last_status: string | null
  last_message: string | null
}

export function publicStatus(): PublicStatus {
  const c = getConnection()
  if (!c) return { connected: false, last_sync_at: null, last_status: null, last_message: null }
  return { connected: true, last_sync_at: c.last_sync_at, last_status: c.last_status, last_message: c.last_message }
}

const hash = (token: string) => crypto.createHash('sha256').update(token).digest('hex')

/** Makes a new token (replacing any old one). It is returned once and only its hash is kept. */
export function createToken(): string {
  const token = 'ahk_' + crypto.randomBytes(24).toString('base64url')
  getDb().prepare(`
    INSERT INTO apple_health_connection (id, token_hash, last_sync_at, last_status, last_message, updated_at)
    VALUES (1, ?, NULL, 'new', 'Connected. Nothing has been received yet.', datetime('now'))
    ON CONFLICT(id) DO UPDATE SET token_hash = excluded.token_hash, last_sync_at = NULL,
      last_status = 'new', last_message = excluded.last_message, updated_at = excluded.updated_at
  `).run(hash(token))
  return token
}

export function tokenMatches(token: string): boolean {
  const c = getConnection()
  if (!c || !token) return false
  const a = Buffer.from(hash(token), 'hex')
  const b = Buffer.from(c.token_hash, 'hex')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

export interface AppleWorkout {
  id: string
  kind: 'Run' | 'Walk'
  date: string
  km: number
  minutes: number
}

const KM_PER: Record<string, number> = { km: 1, m: 0.001, mi: 1.609344, yd: 0.0009144, ft: 0.0003048 }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

/** One Health Auto Export workout as a run or walk, or null for any other sport, or if it has no usable distance or date. */
export function toWorkout(raw: unknown): AppleWorkout | null {
  const w = obj(raw)
  const name = typeof w.name === 'string' ? w.name.toLowerCase() : ''
  const kind = /\brun/.test(name) ? 'Run' : /walk/.test(name) ? 'Walk' : null
  if (!kind) return null

  const dist = obj(w.distance)
  const unit = typeof dist.units === 'string' ? dist.units.trim().toLowerCase() : ''
  const factor = KM_PER[unit]
  if (typeof dist.qty !== 'number' || !Number.isFinite(dist.qty) || factor === undefined) return null
  const km = dist.qty * factor
  if (km < 0.1) return null

  // "2024-02-06 07:00:00 -0800" is already the phone's local time, so the date is the first ten characters
  const start = typeof w.start === 'string' ? w.start : ''
  if (!/^\d{4}-\d{2}-\d{2}/.test(start)) return null

  const seconds = typeof w.duration === 'number' && Number.isFinite(w.duration) && w.duration > 0 ? w.duration : 0
  const id = typeof w.id === 'string' && w.id ? w.id : `${start}|${name}`
  return {
    id,
    kind,
    date: start.slice(0, 10),
    km: Math.round(km * 1000) / 1000,
    minutes: Math.round((seconds / 60) * 100) / 100,
  }
}

/** The workouts in a Health Auto Export body: { data: { workouts: [...] } }. Null if the body has none. */
export function workoutsIn(body: unknown): unknown[] | null {
  const b = obj(body)
  const w = obj(b.data).workouts ?? b.workouts
  return Array.isArray(w) ? w : null
}

export interface IngestResult {
  received: number
  /** Runs and walks with a distance among them. */
  found: number
  added: number
  /** Already in the app (typed in or imported earlier): now tied to the Apple workout so it is not added again. */
  linked: number
  /** Already received before, deleted in the app, or already in from another source such as Garmin. */
  skipped: number
}

/** Distances typed in or imported from other apps are rounded, so match within a small margin. */
const sameDistance = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.25, 0.08 * Math.max(a, b))

export function ingestWorkouts(workouts: unknown[]): IngestResult {
  const db = getDb()
  const found = workouts.map(toWorkout).filter((w): w is AppleWorkout => w !== null).sort((a, b) => a.date.localeCompare(b.date))
  const known = db.prepare('SELECT 1 FROM activity_entries WHERE external_id = ?')
  const ignored = db.prepare('SELECT 1 FROM ignored_activities WHERE external_id = ?')
  const candidates = db.prepare('SELECT id, km, external_id FROM activity_entries WHERE date = ? AND type = ?')
  const link = db.prepare('UPDATE activity_entries SET external_id = ?, minutes = CASE WHEN minutes > 0 THEN minutes ELSE ? END WHERE id = ?')
  const insert = db.prepare("INSERT INTO activity_entries (date, type, km, minutes, source, external_id) VALUES (?, ?, ?, ?, 'apple_health', ?)")

  const result: IngestResult = { received: workouts.length, found: found.length, added: 0, linked: 0, skipped: 0 }
  const claimed = new Set<number>()
  db.transaction(() => {
    for (const w of found) {
      const externalId = `apple:${w.id}`
      if (known.get(externalId) || ignored.get(externalId)) { result.skipped++; continue }
      const rows = candidates.all(w.date, w.kind) as Array<{ id: number; km: number; external_id: string | null }>
      const match = rows.find((r) => !claimed.has(r.id) && sameDistance(r.km, w.km))
      if (match) {
        claimed.add(match.id)
        if (match.external_id) { result.skipped++; continue } // the same run, already in from Garmin
        link.run(externalId, w.minutes, match.id)
        result.linked++
      } else {
        insert.run(w.date, w.kind, w.km, w.minutes, externalId)
        result.added++
      }
    }
  })()
  return result
}

export function recordResult(r: IngestResult): void {
  const message = r.found === 0
    ? `Received ${r.received} ${r.received === 1 ? 'workout' : 'workouts'}, none were runs or walks with a distance.`
    : `Received ${r.received}: added ${r.added}, linked ${r.linked} already in the app, skipped ${r.skipped}.`
  getDb().prepare("UPDATE apple_health_connection SET last_sync_at = datetime('now'), last_status = 'ok', last_message = ? WHERE id = 1").run(message)
}

export function recordProblem(message: string): void {
  getDb().prepare("UPDATE apple_health_connection SET last_status = 'error', last_message = ? WHERE id = 1").run(message)
}
