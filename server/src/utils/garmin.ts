import { getDb } from '../db/database'
import { getTimezone, localTime } from './reminders'
import { sendPush } from './push'
import { importSessions, kindFor } from './sessionSync'
import type { SyncedSession } from './sessionSync'

// Garmin Connect Personal API: read-only access to your own data with a key made on the Garmin Connect website.
// The key is exchanged for an access token that lasts 24 hours (there are no refresh tokens).
const BASE = 'https://personal.connectapi.garmin.com'
const TOKEN_URL = `${BASE}/personalapitoken-service/personal-api/personal-api-key/token`
const LIST_PATH = '/activitylist-service/activities/search/activities'
const TIMEOUT_MS = 15000
const PAGE_SIZE = 100
const MAX_PAGES = 5
const SYNC_EVERY_MS = 60 * 60 * 1000
const AUTO_SYNC_DAYS = 7

/** Garmin did not accept the key or token. The key has probably expired or been deleted. */
export class GarminAuthError extends Error {}
/** Garmin could not be reached or answered with something unexpected. */
export class GarminError extends Error {}

interface Connection {
  api_key: string
  key_expires_on: string | null
  access_token: string | null
  token_expires_at: number | null
  last_sync_at: string | null
  last_status: string
  last_message: string | null
  alerted_on: string | null
}

export function getConnection(): Connection | null {
  return (getDb().prepare('SELECT * FROM garmin_connection WHERE id = 1').get() as Connection | undefined) ?? null
}

export interface PublicStatus {
  connected: boolean
  key_expires_on: string | null
  days_until_expiry: number | null
  last_sync_at: string | null
  last_status: string | null
  last_message: string | null
}

export function publicStatus(): PublicStatus {
  const c = getConnection()
  if (!c) return { connected: false, key_expires_on: null, days_until_expiry: null, last_sync_at: null, last_status: null, last_message: null }
  let days: number | null = null
  if (c.key_expires_on) {
    days = Math.ceil((Date.parse(c.key_expires_on + 'T23:59:59Z') - Date.now()) / 86400000)
  }
  return {
    connected: true,
    key_expires_on: c.key_expires_on,
    days_until_expiry: days,
    last_sync_at: c.last_sync_at,
    last_status: c.last_status,
    last_message: c.last_message,
  }
}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new GarminError('Could not reach Garmin')
  }
}

/** When a JWT access token runs out, from its "exp" claim (seconds since 1970), or null if it cannot be read. */
function jwtExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { exp?: unknown }
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

/**
 * Swaps the API key for an access token. Garmin answers with the token itself as plain text (a JWT),
 * not wrapped in JSON, so both forms are accepted.
 */
export async function exchangeKey(apiKey: string): Promise<{ token: string; expiresAt: number }> {
  const res = await request(TOKEN_URL, { method: 'POST', headers: { Authorization: `ApiKey ${apiKey}` } })
  if (res.status === 401 || res.status === 403) throw new GarminAuthError('Garmin did not accept that key')
  if (!res.ok) throw new GarminError(`Garmin returned ${res.status} for the key`)

  const text = (await res.text().catch(() => '')).trim()
  let token = text.replace(/^"|"$/g, '')
  let seconds: number | null = null
  if (text.startsWith('{')) {
    try {
      const body = JSON.parse(text) as Record<string, unknown>
      token = [body.access_token, body.accessToken, body.token].find((t): t is string => typeof t === 'string') ?? ''
      if (typeof body.expires_in === 'number') seconds = body.expires_in
    } catch { token = '' }
  }
  // An access token is three dot-separated parts. Anything else (an error page, say) is not one.
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new GarminError('Garmin did not return an access token')

  const fromToken = jwtExpiry(token)
  const expiresAt = fromToken ?? Date.now() + (seconds ?? 24 * 3600) * 1000
  // Renew a little early
  return { token, expiresAt: Math.max(expiresAt - 5 * 60 * 1000, Date.now() + 60 * 1000) }
}

async function tokenFor(c: Connection, forceNew = false): Promise<string> {
  if (!forceNew && c.access_token && c.token_expires_at && c.token_expires_at > Date.now()) return c.access_token
  const { token, expiresAt } = await exchangeKey(c.api_key)
  getDb().prepare('UPDATE garmin_connection SET access_token = ?, token_expires_at = ? WHERE id = 1').run(token, expiresAt)
  c.access_token = token
  c.token_expires_at = expiresAt
  return token
}

// ── Reading activities ────────────────────────────────────────────────────────

export interface GarminActivity {
  id: string
  kind: 'Run' | 'Walk'
  date: string
  km: number
  minutes: number
}

const RUN_TYPES = new Set(['running', 'trail_running', 'treadmill_running', 'track_running', 'virtual_run', 'ultra_run', 'indoor_running', 'obstacle_run'])
const WALK_TYPES = new Set(['walking', 'casual_walking', 'speed_walking', 'indoor_walking'])

/** The list of activities from a response, whether Garmin sends a bare list or wraps it. */
function activitiesIn(body: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(body)) return body as Array<Record<string, unknown>>
  if (body && typeof body === 'object') {
    for (const key of ['activities', 'activityList', 'items', 'data', 'results']) {
      const v = (body as Record<string, unknown>)[key]
      if (Array.isArray(v)) return v as Array<Record<string, unknown>>
    }
  }
  throw new GarminError('Garmin sent activities in a shape the app does not recognise')
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Turns one Garmin activity into a run or walk, or null for anything else (or if it cannot be read). */
export function toActivity(raw: Record<string, unknown>, timeZone: string): GarminActivity | null {
  const summary = obj(raw.summaryDTO)
  const typeKey = [obj(raw.activityType).typeKey, obj(raw.activityTypeDTO).typeKey, raw.activityType]
    .find((t): t is string => typeof t === 'string')
    ?.toLowerCase()
  const kind = typeKey && RUN_TYPES.has(typeKey) ? 'Run' : typeKey && WALK_TYPES.has(typeKey) ? 'Walk' : null
  if (!kind) return null

  const id = raw.activityId ?? raw.summaryId ?? raw.id
  const metres = num(raw.distance) ?? num(summary.distance)
  const seconds = num(raw.duration) ?? num(summary.duration) ?? num(raw.movingDuration) ?? 0
  if ((typeof id !== 'number' && typeof id !== 'string') || metres === null || metres < 100) return null

  // Garmin sends times as "YYYY-MM-DD HH:MM:SS": local time if given, otherwise UTC to convert
  const local = [raw.startTimeLocal, summary.startTimeLocal].find((t): t is string => typeof t === 'string')
  const gmt = [raw.startTimeGMT, summary.startTimeGMT].find((t): t is string => typeof t === 'string')
  let date: string | null = null
  if (local && /^\d{4}-\d{2}-\d{2}/.test(local)) date = local.slice(0, 10)
  else if (gmt && /^\d{4}-\d{2}-\d{2}/.test(gmt)) {
    const t = new Date(gmt.replace(' ', 'T') + (gmt.endsWith('Z') ? '' : 'Z'))
    if (!isNaN(t.getTime())) date = localTime(t, timeZone).date
  }
  if (!date) return null

  return {
    id: String(id),
    kind,
    date,
    km: Math.round((metres / 1000) * 1000) / 1000,
    minutes: Math.round((seconds / 60) * 100) / 100,
  }
}

/** Turns one Garmin activity into a session (a class, HIIT, yoga, cycling...), or null for a run, a walk, strength training or anything else. */
export function toSession(raw: Record<string, unknown>, timeZone: string): SyncedSession | null {
  const summary = obj(raw.summaryDTO)
  const typeKey = [obj(raw.activityType).typeKey, obj(raw.activityTypeDTO).typeKey, raw.activityType]
    .find((t): t is string => typeof t === 'string')
    ?.toLowerCase()
  if (!typeKey || RUN_TYPES.has(typeKey) || WALK_TYPES.has(typeKey)) return null
  const kind = kindFor(typeKey)
  const id = raw.activityId ?? raw.summaryId ?? raw.id
  if (!kind || (typeof id !== 'number' && typeof id !== 'string')) return null
  const local = [raw.startTimeLocal, summary.startTimeLocal].find((t): t is string => typeof t === 'string')
  const gmt = [raw.startTimeGMT, summary.startTimeGMT].find((t): t is string => typeof t === 'string')
  let date: string | null = null
  if (local && /^\d{4}-\d{2}-\d{2}/.test(local)) date = local.slice(0, 10)
  else if (gmt && /^\d{4}-\d{2}-\d{2}/.test(gmt)) {
    const t = new Date(gmt.replace(' ', 'T') + (gmt.endsWith('Z') ? '' : 'Z'))
    if (!isNaN(t.getTime())) date = localTime(t, timeZone).date
  }
  if (!date) return null
  const seconds = num(raw.duration) ?? num(summary.duration) ?? 0
  const hr = (v: unknown) => { const n = num(v); return n !== null && n > 0 ? Math.round(n) : null }
  const label = typeof raw.activityName === 'string' && raw.activityName.trim() ? raw.activityName.trim() : typeKey.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
  return {
    externalId: `garmin:${id}`,
    date,
    kind,
    name: label,
    minutes: seconds > 0 ? seconds / 60 : null,
    avgHr: hr(raw.averageHR) ?? hr(summary.averageHR),
    maxHr: hr(raw.maxHR) ?? hr(summary.maxHR),
  }
}

/** One GET with the access token. A 401 may just be an expired token, so a new one is tried once. */
async function getJson(c: Connection, url: string): Promise<unknown> {
  const get = async (force: boolean) => request(url, { headers: { Authorization: `Bearer ${await tokenFor(c, force)}` } })
  let res = await get(false)
  if (res.status === 401) res = await get(true)
  if (res.status === 401 || res.status === 403) throw new GarminAuthError('Garmin did not accept the key')
  if (res.status === 429) throw new GarminError('Garmin is limiting requests. It will try again later.')
  if (!res.ok) throw new GarminError(`Garmin returned ${res.status}`)
  const text = (await res.text().catch(() => '')).trim()
  if (!text) return []
  try { return JSON.parse(text) } catch { throw new GarminError('Garmin sent something the app could not read') }
}

async function listActivities(c: Connection, startDate: string, endDate: string): Promise<Array<Record<string, unknown>>> {
  const all: Array<Record<string, unknown>> = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${BASE}${LIST_PATH}?start=${page * PAGE_SIZE}&limit=${PAGE_SIZE}&startDate=${startDate}&endDate=${endDate}`
    const batch = activitiesIn(await getJson(c, url))
    all.push(...batch)
    if (batch.length < PAGE_SIZE) break
  }
  return all
}

// ── Steps and sleep ───────────────────────────────────────────────────────────

// Garmin limits one steps request to 28 days and one sleep request to 31, and a long window can come back
// as an empty 400, so both are asked for a week at a time.
const STEPS_PATH = '/usersummary-service/stats/steps/daily'
const SLEEP_PATH = '/sleep-service/sleep/dailySleepSummariesByDate'
const CHUNK_DAYS = 7
const CHUNK_PAUSE_MS = 300

export interface StepsDay { date: string; steps: number; goal: number | null }
export interface SleepDay {
  date: string
  minutes: number
  score: number | null
  deep: number | null
  light: number | null
  rem: number | null
  awake: number | null
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}/
const firstNum = (...vs: unknown[]): number | null => {
  for (const v of vs) { const n = num(v); if (n !== null) return n }
  return null
}
const minutesOf = (seconds: number | null): number | null => (seconds === null ? null : Math.round(seconds / 60))

/** A list from a response, bare or wrapped under one of these keys. */
function listIn(body: unknown, keys: string[]): unknown[] {
  if (Array.isArray(body)) return body
  if (body && typeof body === 'object') {
    for (const key of keys) {
      const v = (body as Record<string, unknown>)[key]
      if (Array.isArray(v)) return v
    }
  }
  throw new GarminError('Garmin sent steps or sleep in a shape the app does not recognise')
}

/** One day of steps, whether the fields sit on the item or inside "values". Null if it has no date or count. */
export function toStepsDay(raw: unknown): StepsDay | null {
  const item = obj(raw)
  const values = obj(item.values)
  const date = [item.calendarDate, values.calendarDate].find((d): d is string => typeof d === 'string' && DATE_RE.test(d))
  const steps = firstNum(item.totalSteps, values.totalSteps)
  if (!date || steps === null || steps < 0) return null
  const goal = firstNum(item.stepGoal, values.stepGoal)
  return { date: date.slice(0, 10), steps: Math.round(steps), goal: goal !== null && goal > 0 ? Math.round(goal) : null }
}

/** One night of sleep, filed under the day you woke up. Null if there is no date or no sleep time (not zero: nothing recorded). */
export function toSleepDay(raw: unknown): SleepDay | null {
  const item = obj(raw)
  const inner = obj(item.dailySleepDTO)
  const d = Object.keys(inner).length ? inner : item
  const date = [d.calendarDate, item.calendarDate].find((x): x is string => typeof x === 'string' && DATE_RE.test(x))
  const deep = num(d.deepSleepSeconds), light = num(d.lightSleepSeconds), rem = num(d.remSleepSeconds), awake = num(d.awakeSleepSeconds)
  const total = firstNum(d.sleepTimeSeconds) ?? (deep !== null || light !== null || rem !== null ? (deep ?? 0) + (light ?? 0) + (rem ?? 0) : null)
  if (!date || total === null || total <= 0) return null
  const score = firstNum(obj(obj(d.sleepScores).overall).value, d.sleepScore, obj(d.sleepScores).overall)
  return {
    date: date.slice(0, 10),
    minutes: Math.round(total / 60),
    score: score !== null && score >= 0 && score <= 100 ? Math.round(score) : null,
    deep: minutesOf(deep), light: minutesOf(light), rem: minutesOf(rem), awake: minutesOf(awake),
  }
}

export interface WellnessResult {
  /** Days of steps and nights of sleep found (and saved, unless it was a preview). */
  steps: number
  sleep: number
  /** Set when steps or sleep could not be fetched. Runs and walks are not affected. */
  error: string | null
}

const addDays = (day: string, n: number) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Brings daily steps and sleep in for the days from start to end. A failure other than the key being refused is reported, not thrown. */
async function syncWellness(c: Connection, start: string, end: string, dryRun: boolean): Promise<WellnessResult> {
  const db = getDb()
  const result: WellnessResult = { steps: 0, sleep: 0, error: null }
  const saveSteps = db.prepare(`
    INSERT INTO daily_wellness (date, steps, step_goal) VALUES (?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET steps = excluded.steps, step_goal = COALESCE(excluded.step_goal, step_goal), updated_at = datetime('now')
  `)
  const saveSleep = db.prepare(`
    INSERT INTO daily_wellness (date, sleep_minutes, sleep_score, deep_minutes, light_minutes, rem_minutes, awake_minutes) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(date) DO UPDATE SET sleep_minutes = excluded.sleep_minutes, sleep_score = excluded.sleep_score, deep_minutes = excluded.deep_minutes,
      light_minutes = excluded.light_minutes, rem_minutes = excluded.rem_minutes, awake_minutes = excluded.awake_minutes, updated_at = datetime('now')
  `)
  const problems: string[] = []
  let first = true
  for (let from = start; from <= end; from = addDays(from, CHUNK_DAYS + 1)) {
    const to = addDays(from, CHUNK_DAYS) < end ? addDays(from, CHUNK_DAYS) : end
    if (!first) await sleep(CHUNK_PAUSE_MS)
    first = false
    try {
      const body = await getJson(c, `${BASE}${STEPS_PATH}/${from}/${to}`)
      const days = listIn(body, ['dailySteps', 'steps', 'items', 'data', 'results']).map(toStepsDay)
        .filter((d): d is StepsDay => d !== null && d.date >= start && d.date <= end)
      for (const d of days) if (!dryRun) saveSteps.run(d.date, d.steps, d.goal)
      result.steps += days.length
    } catch (e) {
      if (e instanceof GarminAuthError) throw e
      problems.push(`steps: ${e instanceof Error ? e.message : 'failed'}`)
    }
    try {
      const body = await getJson(c, `${BASE}${SLEEP_PATH}?startDate=${from}&endDate=${to}`)
      const nights = listIn(body, ['dailySleepSummaries', 'sleepSummaries', 'dailySleepDTOs', 'sleep', 'items', 'data', 'results']).map(toSleepDay)
        .filter((d): d is SleepDay => d !== null && d.date >= start && d.date <= end)
      for (const n of nights) if (!dryRun) saveSleep.run(n.date, n.minutes, n.score, n.deep, n.light, n.rem, n.awake)
      result.sleep += nights.length
    } catch (e) {
      if (e instanceof GarminAuthError) throw e
      problems.push(`sleep: ${e instanceof Error ? e.message : 'failed'}`)
    }
  }
  if (problems.length) result.error = Array.from(new Set(problems)).join('; ')
  return result
}

// ── Syncing ───────────────────────────────────────────────────────────────────

export interface SyncResult {
  start: string
  end: string
  /** Runs and walks Garmin has in the window. */
  found: number
  added: number
  /** Already in the app (typed in or imported earlier): now tied to the Garmin activity so it is not added again. */
  linked: number
  /** Already synced before, or deleted in the app. */
  skipped: number
  /** Classes, HIIT, yoga and the like Garmin has in the window, which go to the workout sessions. */
  sessions: { found: number; added: number; linked: number; skipped: number }
  dryRun: boolean
  /** Days of steps and nights of sleep found in the same window. */
  steps: number
  sleep: number
  /** Why steps or sleep could not be fetched, if they could not. Runs and walks still went in. */
  wellness_error: string | null
}

/** Distances typed in or imported from other apps are rounded, so match within a small margin. */
const sameDistance = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.25, 0.08 * Math.max(a, b))

/**
 * Brings runs and walks from Garmin into the app. Anything already in the app on the same day with
 * about the same distance is linked to the Garmin activity instead of being added again, and a
 * deleted activity stays deleted. With dryRun nothing is written.
 */
export async function syncGarmin(opts: { days?: number; dryRun?: boolean } = {}): Promise<SyncResult> {
  const c = getConnection()
  if (!c) throw new GarminError('Garmin is not connected')
  const db = getDb()
  const days = Math.min(Math.max(Math.round(opts.days ?? AUTO_SYNC_DAYS), 1), 365)
  const tz = getTimezone()
  const end = localTime(new Date(), tz).date
  const start = addDays(end, -days)

  let activities: GarminActivity[]
  let sessions: SyncedSession[]
  try {
    const raws = await listActivities(c, start, end)
    activities = raws
      .map((raw) => toActivity(raw, tz))
      .filter((a): a is GarminActivity => a !== null && a.date >= start && a.date <= end)
      .sort((a, b) => a.date.localeCompare(b.date))
    sessions = raws
      .map((raw) => toSession(raw, tz))
      .filter((s): s is SyncedSession => s !== null && s.date >= start && s.date <= end)
  } catch (e) {
    if (!opts.dryRun) recordFailure(e)
    throw e
  }

  const known = db.prepare('SELECT 1 FROM activity_entries WHERE external_id = ?')
  const ignored = db.prepare('SELECT 1 FROM ignored_activities WHERE external_id = ?')
  // Also match a run that came in from Apple Health, so a watch and a phone do not add it twice
  const candidates = db.prepare("SELECT id, km, minutes FROM activity_entries WHERE date = ? AND type = ? AND (external_id IS NULL OR external_id LIKE 'apple:%')")
  const link = db.prepare('UPDATE activity_entries SET external_id = ?, minutes = CASE WHEN minutes > 0 THEN minutes ELSE ? END WHERE id = ?')
  const insert = db.prepare("INSERT INTO activity_entries (date, type, km, minutes, source, external_id) VALUES (?, ?, ?, ?, 'garmin', ?)")

  const result: SyncResult = { start, end, found: activities.length, added: 0, linked: 0, skipped: 0, sessions: { found: sessions.length, added: 0, linked: 0, skipped: 0 }, dryRun: !!opts.dryRun, steps: 0, sleep: 0, wellness_error: null }
  const claimed = new Set<number>()
  const apply = db.transaction(() => {
    for (const a of activities) {
      const externalId = `garmin:${a.id}`
      if (known.get(externalId) || ignored.get(externalId)) { result.skipped++; continue }
      const rows = candidates.all(a.date, a.kind) as Array<{ id: number; km: number; minutes: number }>
      const match = rows.find((r) => !claimed.has(r.id) && sameDistance(r.km, a.km))
      if (match) {
        claimed.add(match.id)
        if (!opts.dryRun) link.run(externalId, a.minutes, match.id)
        result.linked++
      } else {
        if (!opts.dryRun) insert.run(a.date, a.kind, a.km, a.minutes, externalId)
        result.added++
      }
    }
  })
  apply()
  result.sessions = { found: sessions.length, ...importSessions(sessions, 'garmin', !!opts.dryRun) }

  try {
    const w = await syncWellness(c, start, end, !!opts.dryRun)
    result.steps = w.steps
    result.sleep = w.sleep
    result.wellness_error = w.error
  } catch (e) {
    if (!opts.dryRun) recordFailure(e)
    throw e
  }

  if (!opts.dryRun) {
    const s = result.sessions
    const message = `Added ${result.added}, linked ${result.linked} already in the app, skipped ${result.skipped}. Classes and other workouts: added ${s.added}, linked ${s.linked}. Steps for ${result.steps} days, sleep for ${result.sleep} nights.`
      + (result.wellness_error ? ` Could not get ${result.wellness_error}.` : '')
    db.prepare("UPDATE garmin_connection SET last_sync_at = datetime('now'), last_status = 'ok', last_message = ? WHERE id = 1").run(message)
  }
  return result
}

/** Remembers why a sync failed, and tells you once a day if the key itself has stopped working. */
function recordFailure(e: unknown) {
  const db = getDb()
  const auth = e instanceof GarminAuthError
  const message = auth
    ? 'Garmin no longer accepts the key. It has probably expired. Create a new key in Garmin Connect and paste it here.'
    : e instanceof Error ? e.message : 'The sync failed'
  db.prepare("UPDATE garmin_connection SET last_status = ?, last_message = ?, access_token = CASE WHEN ? THEN NULL ELSE access_token END WHERE id = 1")
    .run(auth ? 'key_invalid' : 'error', message, auth ? 1 : 0)
  if (auth) {
    const today = localTime(new Date(), getTimezone()).date
    const c = getConnection()
    if (c && c.alerted_on !== today) {
      db.prepare('UPDATE garmin_connection SET alerted_on = ? WHERE id = 1').run(today)
      sendPush({ title: 'Garmin key expired', body: 'Runs and walks have stopped syncing. Add a new key in Settings.', url: '/settings', tag: 'garmin-key' }).catch(() => {})
    }
  }
}

/** Syncs every hour while connected and the key still works. */
export function startGarminSchedule(): void {
  setInterval(() => {
    const c = getConnection()
    if (!c || c.last_status === 'key_invalid') return
    const today = localTime(new Date(), getTimezone()).date
    if (c.key_expires_on && c.key_expires_on < today) return
    syncGarmin({ days: AUTO_SYNC_DAYS }).catch((e) => console.error('Garmin sync failed:', e instanceof Error ? e.message : e))
  }, SYNC_EVERY_MS).unref()
}
