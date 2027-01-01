import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { toSession, toWorkout } from '../utils/appleHealth'

function clean() {
  const db = getDb()
  db.prepare("DELETE FROM activity_entries WHERE date LIKE '2038-%'").run()
  db.prepare("DELETE FROM workout_sessions WHERE date LIKE '2038-%'").run()
  db.prepare("DELETE FROM ignored_activities WHERE external_id LIKE 'apple:T%'").run()
  db.prepare('DELETE FROM apple_health_connection').run()
}
beforeEach(clean)
afterEach(clean)

const workout = (id: string, name: string, qty: number, units: string, extra: Record<string, unknown> = {}) => ({
  id, name, start: '2038-03-02 07:00:00 +0000', end: '2038-03-02 07:30:00 +0000', duration: 1800, distance: { qty, units }, ...extra,
})
const send = (token: string, workouts: unknown[]) =>
  request(app).post('/api/apple-health/ingest').set('Authorization', `Bearer ${token}`).send({ data: { workouts } })
async function connect(): Promise<string> {
  const res = await request(app).post('/api/apple-health/token')
  return res.body.token
}

describe('toWorkout', () => {
  it('reads runs and walks and converts the distance to km', () => {
    expect(toWorkout(workout('T1', 'Running', 5, 'km'))).toEqual({ id: 'T1', kind: 'Run', date: '2038-03-02', km: 5, minutes: 30 })
    expect(toWorkout(workout('T2', 'Outdoor Walk', 2, 'mi'))).toMatchObject({ kind: 'Walk', km: 3.219 })
    expect(toWorkout(workout('T3', 'Walking', 1500, 'm'))).toMatchObject({ kind: 'Walk', km: 1.5 })
  })
  it('uses the phone\'s local date, not UTC', () => {
    expect(toWorkout(workout('T4', 'Running', 5, 'km', { start: '2038-03-02 23:30:00 -0800' }))?.date).toBe('2038-03-02')
  })
  it('ignores other sports, missing distances, unknown units and tiny distances', () => {
    expect(toWorkout(workout('T5', 'Cycling', 20, 'km'))).toBeNull()
    expect(toWorkout({ id: 'T6', name: 'Running', start: '2038-03-02 07:00:00 +0000', duration: 600 })).toBeNull()
    expect(toWorkout(workout('T7', 'Running', 5, 'parsecs'))).toBeNull()
    expect(toWorkout(workout('T8', 'Running', 20, 'm'))).toBeNull()
    expect(toWorkout(workout('T9', 'Running', 5, 'km', { start: 'yesterday' }))).toBeNull()
  })
})

describe('Apple Health settings', () => {
  it('starts disconnected, makes a token once, and never returns it again', async () => {
    expect((await request(app).get('/api/apple-health')).body).toMatchObject({ connected: false })
    const res = await request(app).post('/api/apple-health/token')
    expect(res.status).toBe(201)
    expect(res.body.token).toMatch(/^ahk_/)
    const status = await request(app).get('/api/apple-health')
    expect(status.body.connected).toBe(true)
    expect(JSON.stringify(status.body)).not.toContain(res.body.token)
    expect(JSON.stringify(getDb().prepare('SELECT * FROM apple_health_connection').all())).not.toContain(res.body.token)
  })
  it('replaces the old token when a new one is made', async () => {
    const first = await connect()
    const second = await connect()
    expect((await send(first, [])).status).toBe(401)
    expect((await send(second, [])).status).toBe(200)
  })
  it('disconnecting stops the token working but keeps imported runs', async () => {
    const token = await connect()
    await send(token, [workout('T10', 'Running', 5, 'km')])
    await request(app).delete('/api/apple-health')
    expect((await send(token, [])).status).toBe(401)
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM activity_entries WHERE date LIKE '2038-%'").get()).toEqual({ n: 1 })
  })
})

describe('toSession', () => {
  it('reads classes, HIIT and yoga with their length and heart rate, and leaves out runs, walks and strength training', () => {
    expect(toSession({ id: 'S1', name: 'High Intensity Interval Training', start: '2038-03-02 18:00:00 +0000', duration: 1800, avgHeartRate: { qty: 151.4, units: 'bpm' }, maxHeartRate: { qty: 178, units: 'bpm' } }))
      .toEqual({ externalId: 'apple:S1', date: '2038-03-02', kind: 'hiit', name: 'High Intensity Interval Training', minutes: 30, avgHr: 151, maxHr: 178 })
    expect(toSession({ id: 'S2', name: 'Yoga', start: '2038-03-02 07:00:00 +0000', duration: 2700, heartRate: { avg: { qty: 90 }, max: { qty: 120 } } }))
      .toMatchObject({ kind: 'yoga', minutes: 45, avgHr: 90, maxHr: 120 })
    expect(toSession({ id: 'S3', name: 'Mixed Cardio', start: '2038-03-02 07:00:00 +0000', duration: 600 })).toMatchObject({ kind: 'other', avgHr: null })
    expect(toSession({ id: 'S4', name: 'Ice Skating', start: '2038-03-02 07:00:00 +0000', duration: 3600 })).toMatchObject({ kind: 'other', name: 'Ice Skating', minutes: 60 })
    for (const name of ['Running', 'Outdoor Walk', 'Traditional Strength Training', 'Functional Strength Training', 'Cooldown']) {
      expect(toSession({ id: 'x', name, start: '2038-03-02 07:00:00 +0000', duration: 600 })).toBeNull()
    }
  })
})
describe('POST /api/apple-health/ingest', () => {
  it('rejects a missing, wrong or malformed token', async () => {
    const token = await connect()
    expect((await request(app).post('/api/apple-health/ingest').send({ data: { workouts: [] } })).status).toBe(401)
    expect((await send('wrong', [])).status).toBe(401)
    expect((await request(app).post('/api/apple-health/ingest').set('Authorization', token).send({})).status).toBe(401)
  })
  it('rejects every request when nothing is connected', async () => {
    expect((await send('anything', [])).status).toBe(401)
  })
  it('adds runs and walks to the activity log, cycling as a session, and ignores strength training', async () => {
    const token = await connect()
    const res = await send(token, [
      workout('T11', 'Running', 5, 'km'), workout('T12', 'Cycling', 20, 'km'), workout('T13', 'Walking', 2, 'km', { start: '2038-03-03 09:00:00 +0000' }),
      workout('T14', 'Traditional Strength Training', 0, 'km'),
    ])
    expect(res.body).toEqual({ received: 4, found: 2, added: 2, linked: 0, skipped: 0, sessions: { found: 1, added: 1, linked: 0, skipped: 0 } })
    const rows = getDb().prepare("SELECT type, km, minutes, source, external_id FROM activity_entries WHERE date LIKE '2038-%' ORDER BY date").all()
    expect(rows).toEqual([
      { type: 'Run', km: 5, minutes: 30, source: 'apple_health', external_id: 'apple:T11' },
      { type: 'Walk', km: 2, minutes: 30, source: 'apple_health', external_id: 'apple:T13' },
    ])
    expect((await request(app).get('/api/apple-health')).body).toMatchObject({ last_status: 'ok' })
  })
  it('brings in classes once, ties one you typed in to the phone, and keeps a deleted one deleted', async () => {
    const token = await connect()
    const db = getDb()
    db.prepare("INSERT INTO workout_sessions (date, kind, name, minutes) VALUES ('2038-03-02', 'yoga', 'Morning flow', 42)").run()
    const sent = [
      workout('T21', 'Yoga', 0, 'km', { duration: 2700, avgHeartRate: { qty: 88, units: 'bpm' } }),
      workout('T22', 'Pilates', 0, 'km', { duration: 3000 }),
    ]
    const first = await send(token, sent)
    expect(first.body.sessions).toEqual({ found: 2, added: 1, linked: 1, skipped: 0 })
    const rows = db.prepare("SELECT kind, name, minutes, avg_hr, source, external_id FROM workout_sessions WHERE date = '2038-03-02' ORDER BY kind").all()
    expect(rows).toEqual([
      { kind: 'pilates', name: 'Pilates', minutes: 50, avg_hr: null, source: 'apple_health', external_id: 'apple:T22' },
      // the one you typed in keeps its name and length, and gains the heart rate
      { kind: 'yoga', name: 'Morning flow', minutes: 42, avg_hr: 88, source: 'apple_health', external_id: 'apple:T21' },
    ])
    expect((await send(token, sent)).body.sessions).toMatchObject({ added: 0, linked: 0, skipped: 2 })
    const id = (db.prepare("SELECT id FROM workout_sessions WHERE external_id = 'apple:T22'").get() as { id: number }).id
    expect((await request(app).delete(`/api/workout-sessions/${id}`)).status).toBe(200)
    expect((await send(token, sent)).body.sessions).toMatchObject({ added: 0, skipped: 2 })
    expect(db.prepare("SELECT COUNT(*) AS n FROM workout_sessions WHERE date = '2038-03-02'").get()).toEqual({ n: 1 })
  })
  it('keeps two workouts of the same kind on the same day as two sessions', async () => {
    const token = await connect()
    const res = await send(token, [
      workout('T51', 'Yoga', 0, 'km', { duration: 1500, start: '2038-03-05 07:00:00 +0000' }),
      workout('T52', 'Yoga', 0, 'km', { duration: 1560, start: '2038-03-05 18:00:00 +0000' }),
    ])
    expect(res.body.sessions).toEqual({ found: 2, added: 2, linked: 0, skipped: 0 })
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM workout_sessions WHERE date = '2038-03-05'").get()).toEqual({ n: 2 })
  })
  it('does not add the same workout twice', async () => {
    const token = await connect()
    await send(token, [workout('T14', 'Running', 5, 'km')])
    const again = await send(token, [workout('T14', 'Running', 5, 'km')])
    expect(again.body).toMatchObject({ added: 0, skipped: 1 })
  })
  it('links a run already in the app on that day instead of adding it again', async () => {
    const token = await connect()
    getDb().prepare("INSERT INTO activity_entries (date, type, km, minutes) VALUES ('2038-03-02', 'Run', 5.1, 0)").run()
    const res = await send(token, [workout('T15', 'Running', 5, 'km')])
    expect(res.body).toMatchObject({ added: 0, linked: 1 })
    expect(getDb().prepare("SELECT km, minutes, external_id FROM activity_entries WHERE date = '2038-03-02'").all())
      .toEqual([{ km: 5.1, minutes: 30, external_id: 'apple:T15' }])
  })
  it('skips a run that is already in from Garmin', async () => {
    const token = await connect()
    getDb().prepare("INSERT INTO activity_entries (date, type, km, minutes, external_id) VALUES ('2038-03-02', 'Run', 5, 30, 'garmin:T1')").run()
    const res = await send(token, [workout('T16', 'Running', 5, 'km')])
    expect(res.body).toMatchObject({ added: 0, linked: 0, skipped: 1 })
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM activity_entries WHERE date = '2038-03-02'").get()).toEqual({ n: 1 })
  })
  it('keeps an activity deleted in the app deleted', async () => {
    const token = await connect()
    getDb().prepare("INSERT INTO ignored_activities (external_id) VALUES ('apple:T17')").run()
    const res = await send(token, [workout('T17', 'Running', 5, 'km')])
    expect(res.body).toMatchObject({ added: 0, skipped: 1 })
  })
  it('says so when the request has no workouts (the automation is set to Health Metrics)', async () => {
    const token = await connect()
    const res = await request(app).post('/api/apple-health/ingest').set('Authorization', `Bearer ${token}`).send({ data: { metrics: [] } })
    expect(res.status).toBe(400)
    expect((await request(app).get('/api/apple-health')).body).toMatchObject({ last_status: 'error' })
  })
})
