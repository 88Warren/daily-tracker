import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { toActivity, toStepsDay, toSleepDay } from '../utils/garmin'
import { localTime } from '../utils/reminders'

const TOKEN_URL = 'personalapitoken-service/personal-api/personal-api-key/token'

function clean() {
  const db = getDb()
  db.prepare("DELETE FROM activity_entries WHERE date LIKE '2038-%' OR external_id LIKE 'garmin:T%'").run()
  db.prepare("DELETE FROM ignored_activities WHERE external_id LIKE 'garmin:T%' OR external_id LIKE 'apple:G%'").run()
  db.prepare("DELETE FROM workout_sessions WHERE external_id LIKE 'garmin:T%' OR external_id LIKE 'apple:G%' OR name = 'Garmin spin'").run()
  db.prepare('DELETE FROM garmin_connection').run()
  db.prepare('DELETE FROM daily_wellness').run()
  db.prepare("DELETE FROM app_settings WHERE key = 'timezone'").run()
}
beforeEach(() => { clean(); jest.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { jest.restoreAllMocks(); clean() })

type Handler = (url: string, init?: RequestInit) => { status?: number; json?: unknown; text?: string } | Error

/** A token like Garmin's: three dot-separated parts, with an expiry in the middle one. */
function jwt(expiresInSeconds = 86400, tag = 'a') {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${part({ alg: 'RS256' })}.${part({ exp: Math.floor(Date.now() / 1000) + expiresInSeconds, tag })}.signature${tag}`
}

function mockGarmin(handler: Handler) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const out = handler(String(input), init)
    if (out instanceof Error) throw out
    return { ok: (out.status ?? 200) < 400, status: out.status ?? 200, json: async () => out.json, text: async () => out.text ?? JSON.stringify(out.json ?? {}) } as Response
  })
}

const today = () => localTime(new Date(), 'Europe/London').date
const run = (id: string, distance: number, duration: number, extra: Record<string, unknown> = {}) => ({
  activityId: id, activityType: { typeKey: 'running' }, distance, duration, startTimeLocal: `${today()} 07:30:00`, ...extra,
})

async function connect() {
  mockGarmin((url) => (url.includes(TOKEN_URL) ? { text: jwt(86400, '1') } : { json: [] }))
  const res = await request(app).put('/api/garmin/key').send({ api_key: 'my-garmin-key', expires_in_days: 90 })
  jest.restoreAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  return res
}

describe('toActivity', () => {
  it('reads runs and walks in metres and seconds, and ignores other sports', () => {
    expect(toActivity({ activityId: 7, activityType: { typeKey: 'treadmill_running' }, distance: 5000, duration: 1500, startTimeLocal: '2038-03-02 07:00:00' }, 'Europe/London'))
      .toEqual({ id: '7', kind: 'Run', date: '2038-03-02', km: 5, minutes: 25 })
    expect(toActivity({ activityId: 8, activityType: { typeKey: 'walking' }, distance: 3218.688, duration: 3600, startTimeLocal: '2038-03-02 12:00:00' }, 'Europe/London'))
      .toMatchObject({ kind: 'Walk', km: 3.219, minutes: 60 })
    expect(toActivity({ activityId: 9, activityType: { typeKey: 'strength_training' }, distance: 0, duration: 3000, startTimeLocal: '2038-03-02 12:00:00' }, 'Europe/London')).toBeNull()
  })

  it('falls back to UTC time converted to your time zone, and to summaryDTO fields', () => {
    // 23:30 UTC on 1 July is 00:30 on 2 July in London
    expect(toActivity({ activityId: 1, activityType: { typeKey: 'running' }, distance: 2000, duration: 600, startTimeGMT: '2038-07-01 23:30:00' }, 'Europe/London')?.date).toBe('2038-07-02')
    expect(toActivity({ activityId: 2, activityTypeDTO: { typeKey: 'walking' }, summaryDTO: { distance: 1500, duration: 900, startTimeLocal: '2038-05-05 08:00:00' } }, 'Europe/London'))
      .toMatchObject({ kind: 'Walk', date: '2038-05-05', km: 1.5, minutes: 15 })
  })

  it('skips tiny or unreadable activities', () => {
    expect(toActivity({ activityId: 1, activityType: { typeKey: 'running' }, distance: 20, duration: 10, startTimeLocal: '2038-01-01 07:00:00' }, 'Europe/London')).toBeNull()
    expect(toActivity({ activityType: { typeKey: 'running' }, distance: 5000, duration: 1500, startTimeLocal: '2038-01-01 07:00:00' }, 'Europe/London')).toBeNull()
    expect(toActivity({ activityId: 1, activityType: { typeKey: 'running' }, distance: 5000, duration: 1500 }, 'Europe/London')).toBeNull()
  })
})

describe('connecting', () => {
  it('reads the access token Garmin sends back as plain text, and also accepts one wrapped in JSON', async () => {
    mockGarmin(() => ({ text: jwt(3600) + '\n' }))
    expect((await request(app).put('/api/garmin/key').send({ api_key: 'k1' })).status).toBe(201)
    jest.restoreAllMocks(); jest.spyOn(console, 'error').mockImplementation(() => {})
    mockGarmin(() => ({ json: { access_token: jwt(3600) } }))
    expect((await request(app).put('/api/garmin/key').send({ api_key: 'k2' })).status).toBe(201)
  })

  it('refuses a reply that is not an access token', async () => {
    for (const text of ['', '<html>Service unavailable</html>', 'not-a-token']) {
      jest.restoreAllMocks(); jest.spyOn(console, 'error').mockImplementation(() => {})
      mockGarmin(() => ({ text }))
      const res = await request(app).put('/api/garmin/key').send({ api_key: 'k' })
      expect([text, res.status]).toEqual([text, 502])
    }
    expect((await request(app).get('/api/garmin')).body.connected).toBe(false)
  })

  it('renews the token from the expiry inside it', async () => {
    mockGarmin(() => ({ text: jwt(600) })) // 10 minutes
    await request(app).put('/api/garmin/key').send({ api_key: 'k' })
    const row = getDb().prepare('SELECT token_expires_at AS t FROM garmin_connection').get() as { t: number }
    const minutes = (row.t - Date.now()) / 60000
    expect(minutes).toBeGreaterThan(3)
    expect(minutes).toBeLessThan(6) // 10 minutes less the 5 it renews early
  })

  it('checks the key with Garmin, saves it, and never sends it back', async () => {
    const res = await connect()
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ connected: true, last_status: 'new' })
    expect(res.body.days_until_expiry).toBeGreaterThanOrEqual(89)
    expect(JSON.stringify(res.body)).not.toContain('my-garmin-key')
    expect(JSON.stringify((await request(app).get('/api/garmin')).body)).not.toContain('my-garmin-key')
  })

  it('refuses a key Garmin rejects, a key that could not be checked, and bad input', async () => {
    mockGarmin(() => ({ status: 401, json: {} }))
    const rejected = await request(app).put('/api/garmin/key').send({ api_key: 'wrong' })
    expect(rejected.status).toBe(400)
    expect(rejected.body.error).toMatch(/did not accept/)

    jest.restoreAllMocks(); jest.spyOn(console, 'error').mockImplementation(() => {})
    mockGarmin(() => new Error('offline'))
    expect((await request(app).put('/api/garmin/key').send({ api_key: 'k' })).status).toBe(502)

    expect((await request(app).put('/api/garmin/key').send({ api_key: '  ' })).status).toBe(400)
    expect((await request(app).put('/api/garmin/key').send({ api_key: 'two words' })).status).toBe(400)
    expect((await request(app).put('/api/garmin/key').send({ api_key: 'k', expires_in_days: 45 })).status).toBe(400)
    expect((await request(app).get('/api/garmin')).body.connected).toBe(false)
  })

  it('needs a connection before syncing, and forgets the key when disconnected', async () => {
    expect((await request(app).post('/api/garmin/sync').send({})).status).toBe(409)
    await connect()
    expect((await request(app).delete('/api/garmin')).body.connected).toBe(false)
  })
})

describe('syncing', () => {
  it('adds new runs and walks with distance and time, and uses the saved token', async () => {
    await connect()
    const fetchMock = mockGarmin((url) => url.includes(TOKEN_URL)
      ? { text: jwt(86400, '2') }
      : { json: [
          run('T1', 5040, 1500),
          { activityId: 'T2', activityType: { typeKey: 'walking' }, distance: 3000, duration: 2400, startTimeLocal: `${today()} 12:15:00` },
          { activityId: 'T3', activityType: { typeKey: 'cycling' }, distance: 20000, duration: 3000, startTimeLocal: `${today()} 17:00:00` },
        ] })
    const res = await request(app).post('/api/garmin/sync').send({})
    expect(res.status).toBe(200)
    expect(res.body.result).toMatchObject({ found: 2, added: 2, linked: 0, skipped: 0 })
    const rows = getDb().prepare("SELECT type, km, minutes, source, external_id FROM activity_entries WHERE external_id LIKE 'garmin:T%' ORDER BY type").all()
    expect(rows).toEqual([
      { type: 'Run', km: 5.04, minutes: 25, source: 'garmin', external_id: 'garmin:T1' },
      { type: 'Walk', km: 3, minutes: 40, source: 'garmin', external_id: 'garmin:T2' },
    ])
    expect((await request(app).get('/api/garmin')).body).toMatchObject({ last_status: 'ok' })
    // The key was exchanged when connecting; the sync reused that token
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes(TOKEN_URL))).toBe(false)
    const listCall = fetchMock.mock.calls.find(([u]) => String(u).includes('activities/search/activities'))
    expect((listCall?.[1]?.headers as Record<string, string>).Authorization).toMatch(/^Bearer .+\.signature1$/)
  })

  it('brings in classes and cycling as sessions with heart rate, but not strength training', async () => {
    await connect()
    mockGarmin(() => ({ json: [
      { activityId: 'T31', activityName: 'Spin class', activityType: { typeKey: 'indoor_cycling' }, duration: 2700, averageHR: 141.6, maxHR: 172, startTimeLocal: `${today()} 18:00:00` },
      { activityId: 'T32', activityType: { typeKey: 'hiit' }, duration: 1200, startTimeLocal: `${today()} 07:00:00` },
      { activityId: 'T33', activityType: { typeKey: 'strength_training' }, duration: 3000, startTimeLocal: `${today()} 12:00:00` },
      { activityId: 'T35', activityName: 'Ice Skating', activityType: { typeKey: 'ice_skating' }, duration: 5400, startTimeLocal: `${today()} 14:00:00` },
      { activityId: 'T36', activityType: { typeKey: 'other' }, duration: 1500, startTimeLocal: `${today()} 09:00:00` },
      run('T34', 5000, 1500),
    ] }))
    const res = await request(app).post('/api/garmin/sync').send({})
    expect(res.body.result).toMatchObject({ found: 1, added: 1, sessions: { found: 4, added: 4, linked: 0, skipped: 0 } })
    const rows = getDb().prepare("SELECT kind, name, minutes, avg_hr, max_hr, source FROM workout_sessions WHERE external_id LIKE 'garmin:T%' ORDER BY kind").all()
    expect(rows).toEqual([
      { kind: 'cycle', name: 'Spin class', minutes: 45, avg_hr: 142, max_hr: 172, source: 'garmin' },
      { kind: 'hiit', name: 'Hiit', minutes: 20, avg_hr: null, max_hr: null, source: 'garmin' },
      { kind: 'other', name: 'Ice Skating', minutes: 90, avg_hr: null, max_hr: null, source: 'garmin' },
      { kind: 'other', name: 'Other', minutes: 25, avg_hr: null, max_hr: null, source: 'garmin' },
    ])
  })
  it('does not count a class twice when the phone already sent it, and ties one you typed in to the watch', async () => {
    await connect()
    const db = getDb()
    db.prepare("INSERT INTO workout_sessions (date, kind, name, minutes, source, external_id) VALUES (?, 'hiit', 'HIIT', 19, 'apple_health', 'apple:G9')").run(today())
    db.prepare("INSERT INTO workout_sessions (date, kind, name, minutes) VALUES (?, 'cycle', 'Garmin spin', 40)").run(today())
    mockGarmin(() => ({ json: [
      { activityId: 'T41', activityType: { typeKey: 'hiit' }, duration: 1200, startTimeLocal: `${today()} 07:00:00` },
      { activityId: 'T42', activityType: { typeKey: 'indoor_cycling' }, duration: 2700, averageHR: 140, startTimeLocal: `${today()} 18:00:00` },
    ] }))
    const res = await request(app).post('/api/garmin/sync').send({})
    expect(res.body.result.sessions).toEqual({ found: 2, added: 0, linked: 1, skipped: 1 })
    expect(db.prepare("SELECT COUNT(*) AS n FROM workout_sessions WHERE kind = 'hiit' AND date = ?").get(today())).toEqual({ n: 1 })
    expect(db.prepare("SELECT name, minutes, avg_hr, external_id FROM workout_sessions WHERE kind = 'cycle' AND date = ?").get(today()))
      .toEqual({ name: 'Garmin spin', minutes: 40, avg_hr: 140, external_id: 'garmin:T42' })
  })
  it('does not add an activity twice, and never brings back one you deleted', async () => {
    await connect()
    mockGarmin(() => ({ json: [run('T1', 5000, 1500)] }))
    await request(app).post('/api/garmin/sync').send({})
    const again = await request(app).post('/api/garmin/sync').send({})
    expect(again.body.result).toMatchObject({ added: 0, skipped: 1 })

    const row = getDb().prepare("SELECT id FROM activity_entries WHERE external_id = 'garmin:T1'").get() as { id: number }
    expect((await request(app).delete(`/api/activities/${row.id}`)).status).toBe(200)
    const afterDelete = await request(app).post('/api/garmin/sync').send({})
    expect(afterDelete.body.result).toMatchObject({ added: 0, skipped: 1 })
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM activity_entries WHERE external_id = 'garmin:T1'").get()).toEqual({ n: 0 })
  })

  it('links a run already in the app on the same day instead of adding it again, filling in a missing time', async () => {
    await connect()
    const db = getDb()
    db.prepare('INSERT INTO activity_entries (date, type, km, minutes) VALUES (?, ?, ?, 0)').run(today(), 'Run', 5.0)
    db.prepare('INSERT INTO activity_entries (date, type, km, minutes) VALUES (?, ?, ?, 40)').run(today(), 'Walk', 8.0)
    mockGarmin(() => ({ json: [run('T1', 5040, 1500), run('T9', 12000, 4000)] }))
    const res = await request(app).post('/api/garmin/sync').send({})
    expect(res.body.result).toMatchObject({ found: 2, linked: 1, added: 1 })
    const linked = db.prepare("SELECT km, minutes FROM activity_entries WHERE external_id = 'garmin:T1'").get()
    expect(linked).toEqual({ km: 5, minutes: 25 }) // your distance is kept, the missing time is filled in
    // A walk of a similar size is not a run, so it was left alone
    expect(db.prepare("SELECT COUNT(*) AS n FROM activity_entries WHERE type = 'Walk' AND date = ? AND external_id IS NULL").get(today())).toEqual({ n: 1 })
  })

  it('previews without changing anything', async () => {
    await connect()
    mockGarmin(() => ({ json: [run('T1', 5000, 1500)] }))
    const res = await request(app).post('/api/garmin/sync').send({ dryRun: true })
    expect(res.body.result).toMatchObject({ added: 1, dryRun: true })
    expect(getDb().prepare("SELECT COUNT(*) AS n FROM activity_entries WHERE external_id = 'garmin:T1'").get()).toEqual({ n: 0 })
    expect((await request(app).get('/api/garmin')).body.last_status).toBe('new')
  })

  it('gets a new token once if the saved one has expired', async () => {
    await connect()
    let listCalls = 0
    mockGarmin((url) => {
      if (url.includes(TOKEN_URL)) return { text: jwt(86400, 'fresh') }
      if (!url.includes('activities/search/activities')) return { json: [] }
      listCalls++
      return listCalls === 1 ? { status: 401, json: {} } : { json: [run('T1', 5000, 1500)] }
    })
    const res = await request(app).post('/api/garmin/sync').send({})
    expect(res.body.result.added).toBe(1)
    expect(listCalls).toBe(2)
  })

  it('reports an expired key and stops until a new one is added', async () => {
    await connect()
    mockGarmin((url) => (url.includes(TOKEN_URL) ? { status: 401, json: {} } : { status: 401, json: {} }))
    const res = await request(app).post('/api/garmin/sync').send({})
    expect(res.status).toBe(401)
    expect(res.body.status).toMatchObject({ last_status: 'key_invalid' })
    expect(res.body.status.last_message).toMatch(/new key/)
  })

  it('reports Garmin being unreachable or sending something unexpected, and keeps what is there', async () => {
    await connect()
    mockGarmin(() => new Error('offline'))
    const offline = await request(app).post('/api/garmin/sync').send({})
    expect(offline.status).toBe(502)
    expect(offline.body.status.last_status).toBe('error')

    jest.restoreAllMocks(); jest.spyOn(console, 'error').mockImplementation(() => {})
    mockGarmin(() => ({ json: { surprise: true } }))
    expect((await request(app).post('/api/garmin/sync').send({})).status).toBe(502)
  })

  it('accepts activities wrapped in an object, and rejects a bad number of days', async () => {
    await connect()
    mockGarmin(() => ({ json: { activities: [run('T1', 5000, 1500)] } }))
    expect((await request(app).post('/api/garmin/sync').send({})).body.result.added).toBe(1)
    for (const days of [0, 400, 1.5, 'x']) {
      expect((await request(app).post('/api/garmin/sync').send({ days })).status).toBe(400)
    }
  })
})

describe('toStepsDay and toSleepDay', () => {
  it('reads steps from the item or from inside "values"', () => {
    expect(toStepsDay({ calendarDate: '2038-03-02', totalSteps: 8123.4, stepGoal: 10000 })).toEqual({ date: '2038-03-02', steps: 8123, goal: 10000 })
    expect(toStepsDay({ calendarDate: '2038-03-02', values: { totalSteps: 500, stepGoal: 0 } })).toEqual({ date: '2038-03-02', steps: 500, goal: null })
    expect(toStepsDay({ calendarDate: '2038-03-02' })).toBeNull()
    expect(toStepsDay({ totalSteps: 5 })).toBeNull()
  })
  it('reads a night of sleep, flat or inside dailySleepDTO, and ignores nights with no sleep', () => {
    const night = { calendarDate: '2038-03-02', sleepTimeSeconds: 27000, deepSleepSeconds: 5400, lightSleepSeconds: 14400, remSleepSeconds: 5400, awakeSleepSeconds: 1800, sleepScores: { overall: { value: 82 } } }
    expect(toSleepDay(night)).toEqual({ date: '2038-03-02', minutes: 450, score: 82, deep: 90, light: 240, rem: 90, awake: 30 })
    expect(toSleepDay({ dailySleepDTO: night })).toMatchObject({ minutes: 450, score: 82 })
    expect(toSleepDay({ calendarDate: '2038-03-02', sleepTimeSeconds: 0 })).toBeNull()
    expect(toSleepDay({ calendarDate: '2038-03-02' })).toBeNull()
    expect(toSleepDay({ calendarDate: '2038-03-02', sleepTimeSeconds: 3600, sleepScores: { overall: { value: 400 } } })?.score).toBeNull()
  })
})

describe('syncing steps and sleep', () => {
  const day = () => today()
  const stepsBody = (steps: number) => [{ calendarDate: day(), totalSteps: steps, stepGoal: 10000 }]
  const sleepBody = (seconds: number) => [{ calendarDate: day(), sleepTimeSeconds: seconds, deepSleepSeconds: 3600, lightSleepSeconds: 14400, remSleepSeconds: 5400, sleepScores: { overall: { value: 77 } } }]
  const handler = (steps: unknown, sleep: unknown): Handler => (url) => {
    if (url.includes(TOKEN_URL)) return { text: jwt(86400, '1') }
    if (url.includes('stats/steps/daily')) return { json: steps }
    if (url.includes('dailySleepSummariesByDate')) return { json: sleep }
    return { json: [] }
  }
  it('saves steps and sleep, and the dashboard endpoint returns them', async () => {
    await connect()
    mockGarmin(handler(stepsBody(8123), sleepBody(25200)))
    const res = await request(app).post('/api/garmin/sync').send({})
    expect(res.body.result).toMatchObject({ steps: 1, sleep: 1, wellness_error: null })
    const w = (await request(app).get('/api/wellness').query({ date: day() })).body
    expect(w).toMatchObject({ has_data: true, steps: 8123, step_goal: 10000, sleep_minutes: 420, sleep_score: 77, deep_minutes: 60, rem_minutes: 90 })
  })
  it('updates the same day on the next sync instead of adding a row', async () => {
    await connect()
    mockGarmin(handler(stepsBody(3000), sleepBody(25200)))
    await request(app).post('/api/garmin/sync').send({})
    jest.restoreAllMocks(); jest.spyOn(console, 'error').mockImplementation(() => {})
    mockGarmin(handler(stepsBody(9000), []))
    await request(app).post('/api/garmin/sync').send({})
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM daily_wellness WHERE date = ?').get(day())).toEqual({ n: 1 })
    // Steps updated, and the sleep saved earlier is kept when a later sync has none
    expect(getDb().prepare('SELECT steps, sleep_minutes FROM daily_wellness WHERE date = ?').get(day())).toEqual({ steps: 9000, sleep_minutes: 420 })
  })
  it('a preview saves nothing', async () => {
    await connect()
    mockGarmin(handler(stepsBody(8123), sleepBody(25200)))
    const res = await request(app).post('/api/garmin/sync').send({ dryRun: true })
    expect(res.body.result).toMatchObject({ steps: 1, sleep: 1, dryRun: true })
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM daily_wellness').get()).toEqual({ n: 0 })
  })
  it('still imports runs when steps or sleep fail, and says so', async () => {
    await connect()
    mockGarmin((url) => {
      if (url.includes(TOKEN_URL)) return { text: jwt(86400, '1') }
      if (url.includes('stats/steps/daily')) return { status: 400, json: {} }
      if (url.includes('dailySleepSummariesByDate')) return { json: sleepBody(25200) }
      return { json: [run('T1', 5000, 1500)] }
    })
    const res = await request(app).post('/api/garmin/sync').send({})
    expect(res.status).toBe(200)
    expect(res.body.result).toMatchObject({ added: 1, steps: 0, sleep: 1 })
    expect(res.body.result.wellness_error).toMatch(/steps/)
    expect(res.body.status.last_status).toBe('ok')
  })
  it('asks for a long range a week at a time', async () => {
    await connect()
    const spy = mockGarmin(handler([], []))
    await request(app).post('/api/garmin/sync').send({ days: 30 })
    const stepCalls = spy.mock.calls.filter(([u]) => String(u).includes('stats/steps/daily')).map(([u]) => String(u))
    expect(stepCalls.length).toBe(4)
    for (const u of stepCalls) {
      const [, from, to] = /daily\/(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})/.exec(u) as RegExpExecArray
      expect((Date.parse(to) - Date.parse(from)) / 86400000).toBeLessThanOrEqual(7)
    }
  })
})

describe('GET /api/wellness', () => {
  it('says there is no data until something has synced, and checks the date', async () => {
    expect((await request(app).get('/api/wellness').query({ date: '2038-01-01' })).body).toMatchObject({ has_data: false, steps: null, sleep_minutes: null })
    expect((await request(app).get('/api/wellness').query({ date: 'today' })).status).toBe(400)
  })
})
