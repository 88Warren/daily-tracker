import { getDb } from '../db/database'

/** What kind of session it was. Weights stay on the builder; these are for everything else. */
export const SESSION_KINDS = ['circuit', 'class', 'hiit', 'hyrox', 'home', 'yoga', 'pilates', 'swim', 'cycle', 'other'] as const
export type SessionKind = (typeof SESSION_KINDS)[number]

/** A workout other than a run or a walk, read from Apple Health or Garmin */
export interface SyncedSession {
  /** 'apple:<id>' or 'garmin:<id>', so the same workout is never added twice */
  externalId: string
  date: string
  kind: SessionKind
  name: string
  minutes: number | null
  avgHr: number | null
  maxHr: number | null
}
export interface SessionSyncResult { added: number; linked: number; skipped: number }

/**
 * Strength training is left out: a weights day is logged in the workout builder, so bringing in the
 * watch's copy as well would count it as two workouts. So are things that are not a workout, like a
 * cooldown or meditation. Anything else comes in, as "other" when it is not one of the kinds below
 * (ice skating, golf, a hike, Garmin's own "Other").
 */
const SKIP = /strength|weight|lifting|resistance|cooldown|warm.?up|meditat|breath|mindful|transition|multi.?sport|preparation/
const KINDS: Array<[RegExp, SyncedSession['kind']]> = [
  [/high.?intensity|hiit|interval/, 'hiit'],
  [/yoga/, 'yoga'],
  [/pilates|barre/, 'pilates'],
  [/swim/, 'swim'],
  [/cycl|bik|spin|ride/, 'cycle'],
]
/** What kind of session a watch or Health workout name is, or null for anything that should not be imported. */
export function kindFor(name: string): SyncedSession['kind'] | null {
  const n = name.toLowerCase().replace(/[_-]/g, ' ')
  if (SKIP.test(n)) return null
  for (const [re, kind] of KINDS) if (re.test(n)) return kind
  return 'other'
}

const roundMinutes = (m: number) => Math.round(m * 10) / 10
/** Two copies of one workout (a typed one, one from the watch and one from the phone) have about the same length. */
const sameLength = (a: number | null, b: number | null) => a === null || b === null || Math.abs(a - b) <= Math.max(5, 0.2 * Math.max(a, b))

/**
 * Brings synced sessions in. One already in the app on the same day, of the same kind and about the same
 * length (typed in, or from the other of Apple Health and Garmin) is tied to the new one instead of added
 * again. Two workouts from the same source are always separate sessions, even if they are the same kind on
 * the same day, because each has its own id there. A session you deleted stays deleted. With dryRun nothing is written.
 */
export function importSessions(sessions: SyncedSession[], source: 'apple_health' | 'garmin', dryRun = false): SessionSyncResult {
  const db = getDb()
  const known = db.prepare('SELECT 1 FROM workout_sessions WHERE external_id = ?')
  const ignored = db.prepare('SELECT 1 FROM ignored_activities WHERE external_id = ?')
  const candidates = db.prepare('SELECT id, minutes, avg_hr, max_hr, external_id FROM workout_sessions WHERE date = ? AND kind = ?')
  const link = db.prepare('UPDATE workout_sessions SET external_id = ?, source = ?, minutes = COALESCE(minutes, ?), avg_hr = COALESCE(avg_hr, ?), max_hr = COALESCE(max_hr, ?) WHERE id = ?')
  const insert = db.prepare('INSERT INTO workout_sessions (date, kind, name, minutes, avg_hr, max_hr, source, external_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const result: SessionSyncResult = { added: 0, linked: 0, skipped: 0 }
  const ownPrefix = source === 'apple_health' ? 'apple:' : 'garmin:'
  const claimed = new Set<number>()
  db.transaction(() => {
    for (const s of [...sessions].sort((a, b) => a.date.localeCompare(b.date))) {
      if (known.get(s.externalId) || ignored.get(s.externalId)) { result.skipped++; continue }
      const minutes = s.minutes !== null ? roundMinutes(s.minutes) : null
      const rows = candidates.all(s.date, s.kind) as Array<{ id: number; minutes: number | null; external_id: string | null }>
      const match = rows.find((r) => !claimed.has(r.id) && !r.external_id?.startsWith(ownPrefix) && sameLength(r.minutes, minutes))
      if (match) {
        claimed.add(match.id)
        if (match.external_id) { result.skipped++; continue } // the same workout, already in from the other source
        if (!dryRun) link.run(s.externalId, source, minutes, s.avgHr, s.maxHr, match.id)
        result.linked++
      } else {
        if (!dryRun) insert.run(s.date, s.kind, s.name, minutes, s.avgHr, s.maxHr, source, s.externalId)
        result.added++
      }
    }
  })()
  return result
}
