import request from 'supertest'
import fs from 'fs'
import path from 'path'
import app from '../index'
import { setGoogleExchange } from './index'
import { getDbDir } from '../db/database'

const OWNER = 'owner@example.com'
const NEW_USER = 'newbie@example.com'

let nextIdentity = { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' }
const saved: Record<string, string | undefined> = {}
const ENV = {
  AUTH_ENABLED: 'true', OWNER_EMAIL: OWNER, ALLOWED_EMAILS: NEW_USER, ALLOW_OPEN_REGISTRATION: '',
  APP_ORIGIN: 'http://localhost:3000', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret',
}

beforeAll(() => {
  for (const [k, v] of Object.entries(ENV)) { saved[k] = process.env[k]; process.env[k] = v }
  setGoogleExchange(async () => nextIdentity)
})
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
})

/** Runs the Google round trip and returns an agent holding the session cookie (if one was issued) plus the redirect. */
async function signIn(mode: 'login' | 'register', who: typeof nextIdentity) {
  nextIdentity = who
  const agent = request.agent(app)
  const start = await agent.get(`/api/auth/google?mode=${mode}`)
  const state = new URL(start.headers.location).searchParams.get('state')
  const done = await agent.get(`/api/auth/google/callback?code=abc&state=${state}`)
  return { agent, redirect: done.headers.location as string }
}

const newUser = { sub: 'sub-new', email: NEW_USER, emailVerified: true, name: 'New User' }

describe('sign-in gate', () => {
  it('keeps the health check public and everything else behind sign-in', async () => {
    expect((await request(app).get('/api/health')).status).toBe(200)
    expect((await request(app).get('/api/settings')).status).toBe(401)
    expect((await request(app).get('/api/auth/me')).status).toBe(401)
  })

  it('sends Google a state value and rejects a callback with the wrong one', async () => {
    const agent = request.agent(app)
    await agent.get('/api/auth/google?mode=login')
    const res = await agent.get('/api/auth/google/callback?code=abc&state=forged')
    expect(res.headers.location).toContain('/login?error=state')
  })
})

describe('register and login', () => {
  it('does not log an unknown email in', async () => {
    const { redirect } = await signIn('login', newUser)
    expect(redirect).toBe('http://localhost:3000/login?error=no_account')
  })

  it('refuses to register an email that is not on the allow-list', async () => {
    const { redirect } = await signIn('register', { ...newUser, sub: 'x', email: 'stranger@example.com' })
    expect(redirect).toBe('http://localhost:3000/register?error=not_allowed')
  })

  it('refuses an unverified Google email', async () => {
    const { redirect } = await signIn('register', { ...newUser, emailVerified: false })
    expect(redirect).toContain('error=unverified')
  })

  it('lets anyone register when registration is open', async () => {
    process.env.ALLOW_OPEN_REGISTRATION = 'true'
    const { redirect } = await signIn('register', { sub: 'sub-open', email: 'open@example.com', emailVerified: true, name: 'Open' })
    process.env.ALLOW_OPEN_REGISTRATION = ''
    expect(redirect).toBe('http://localhost:3000/')
  })

  it('registers an allowed email, then logs them in again later', async () => {
    const first = await signIn('register', newUser)
    expect(first.redirect).toBe('http://localhost:3000/')
    const me = await first.agent.get('/api/auth/me')
    expect(me.body.user).toMatchObject({ email: NEW_USER, isOwner: false, passkeys: 0 })
    const again = await signIn('login', newUser)
    expect(again.redirect).toBe('http://localhost:3000/')
  })

  it('logs out', async () => {
    const { agent } = await signIn('login', newUser)
    await agent.post('/api/auth/logout')
    expect((await agent.get('/api/settings')).status).toBe(401)
  })
})

describe('separate data per user', () => {
  it('gives a new user a blank tracker and leaves the owner untouched', async () => {
    const owner = (await signIn('login', { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })).agent
    const user = (await signIn('register', newUser)).agent

    // Owner: the usual defaults. New user: nothing but a theme.
    const ownerSettings = (await owner.get('/api/settings')).body.settings
    expect(ownerSettings.kcal_target).toBe(2200)
    expect((await user.get('/api/settings')).body.settings).toEqual({ theme: 'light', track_food: 0, track_water: 0, track_workouts: 0, distance_unit: 'km', weight_unit: 'kg' })
    expect((await owner.get('/api/layout')).body.hidden).toEqual([])
    expect((await user.get('/api/layout')).body.hidden).toContain('day:calories')

    // A goal made by the new user is theirs alone
    const made = await user.post('/api/custom-goals').send({ period: 'day', label: 'Stretch', target: 1, input_type: 'toggle' })
    expect(made.status).toBe(201)
    expect((await user.get('/api/custom-goals')).body.goals.map((g: { label: string }) => g.label)).toEqual(['Stretch'])
    expect((await owner.get('/api/custom-goals')).body.goals).toEqual([])
  })

  it('backs a new user up to their own file, never over the owner\'s backup', async () => {
    const owner = (await signIn('login', { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })).agent
    const user = (await signIn('login', newUser)).agent
    expect((await user.post('/api/backup')).body.exists).toBe(true)
    expect((await owner.get('/api/backup')).body.exists).toBe(false)
    expect(fs.existsSync(path.join(getDbDir(), 'backups', 'tracker-backup.db'))).toBe(false)
  })

  it('keeps the new user in their own database file', () => {
    const files = fs.readdirSync(path.join(getDbDir(), 'users'))
    expect(files.some((f) => /^\d+\.db$/.test(f))).toBe(true)
    expect(fs.existsSync(path.join(getDbDir(), 'tracker.db'))).toBe(true)
  })
})

describe('passkeys', () => {
  it('needs a signed-in user to add one', async () => {
    expect((await request(app).post('/api/auth/passkey/register/options')).status).toBe(401)
    expect((await request(app).get('/api/auth/passkeys')).status).toBe(401)
  })

  it('offers a challenge for sign-in without needing a session', async () => {
    const res = await request(app).post('/api/auth/passkey/login/options')
    expect(res.status).toBe(200)
    expect(res.body.challenge).toBeTruthy()
    expect(res.body.rpId).toBe('localhost')
    expect(res.body.userVerification).toBe('required')
  })

  it('rejects a sign-in with no challenge or an unknown passkey', async () => {
    expect((await request(app).post('/api/auth/passkey/login/verify').send({ response: { id: 'nope' } })).status).toBe(400)
    const agent = request.agent(app)
    await agent.post('/api/auth/passkey/login/options')
    expect((await agent.post('/api/auth/passkey/login/verify').send({ response: { id: 'nope' } })).status).toBe(401)
  })

  it('creates registration options for a signed-in user', async () => {
    const { agent } = await signIn('login', newUser)
    const res = await agent.post('/api/auth/passkey/register/options')
    expect(res.status).toBe(200)
    expect(res.body.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' })
    expect((await agent.get('/api/auth/passkeys')).body.passkeys).toEqual([])
  })
})

async function changeEmail(agent: ReturnType<typeof request.agent>, to: typeof nextIdentity) {
  const start = await agent.get('/api/auth/google?mode=change-email')
  const state = new URL(start.headers.location).searchParams.get('state')
  nextIdentity = to
  return (await agent.get(`/api/auth/google/callback?code=abc&state=${state}`)).headers.location as string
}

describe('allowed email list', () => {
  const guest = { sub: 'sub-guest', email: 'guest@example.com', emailVerified: true, name: 'Guest' }

  it('lets only the owner see or change it', async () => {
    const owner = (await signIn('login', { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })).agent
    const user = (await signIn('login', newUser)).agent
    expect((await user.get('/api/auth/allowed-emails')).status).toBe(403)
    expect((await user.post('/api/auth/allowed-emails').send({ email: 'x@example.com' })).status).toBe(403)
    expect((await request(app).get('/api/auth/allowed-emails')).status).toBe(401)
    const list = await owner.get('/api/auth/allowed-emails')
    expect(list.body.emails).toContainEqual({ email: NEW_USER, fromServerSettings: true, registered: true })
  })

  it('lets someone register once the owner adds them, and stops again when removed', async () => {
    const owner = (await signIn('login', { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })).agent
    expect((await signIn('register', guest)).redirect).toContain('error=not_allowed')
    expect((await owner.post('/api/auth/allowed-emails').send({ email: ' Guest@Example.com ' })).status).toBe(201)
    expect((await owner.post('/api/auth/allowed-emails').send({ email: 'not-an-email' })).status).toBe(400)
    expect((await signIn('register', guest)).redirect).toBe('http://localhost:3000/')
    await owner.delete('/api/auth/allowed-emails/guest%40example.com')
    const list = (await owner.get('/api/auth/allowed-emails')).body.emails.map((e: { email: string }) => e.email)
    expect(list).not.toContain('guest@example.com')
  })
})

describe('change email', () => {
  it('moves the account to a new Google address and keeps its data', async () => {
    const { agent } = await signIn('login', newUser)
    await agent.post('/api/custom-goals').send({ period: 'day', label: 'Keep me', target: 1 })
    const to = { sub: 'sub-moved', email: 'moved@example.com', emailVerified: true, name: 'Moved' }
    expect(await changeEmail(agent, to)).toBe('http://localhost:3000/profile?saved=email')
    expect((await agent.get('/api/auth/me')).body.user.email).toBe('moved@example.com')
    const again = await signIn('login', to)
    const labels = (await again.agent.get('/api/custom-goals')).body.goals.map((g: { label: string }) => g.label)
    expect(labels).toContain('Keep me')
    // the old Google address no longer signs in
    expect((await signIn('login', newUser)).redirect).toContain('error=no_account')
  })

  it('refuses an address another account already uses', async () => {
    const { agent } = await signIn('login', { sub: 'sub-moved', email: 'moved@example.com', emailVerified: true, name: 'Moved' })
    const taken = await changeEmail(agent, { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })
    expect(taken).toBe('http://localhost:3000/profile?error=email_taken')
  })

  it('keeps the owner as the owner after changing email', async () => {
    const { agent } = await signIn('login', { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })
    await changeEmail(agent, { sub: 'sub-owner2', email: 'owner2@example.com', emailVerified: true, name: 'Owner' })
    expect((await agent.get('/api/auth/me')).body.user).toMatchObject({ email: 'owner2@example.com', isOwner: true })
    expect((await agent.get('/api/settings')).body.settings.kcal_target).toBe(2200)
    await changeEmail(agent, { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })
  })

  it('needs a signed-in user', async () => {
    const res = await request(app).get('/api/auth/google?mode=change-email')
    expect(res.headers.location).toBe('http://localhost:3000/login')
  })
})

describe('owner-only features', () => {
  it('keeps Garmin to the owner', async () => {
    const owner = (await signIn('login', { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })).agent
    process.env.ALLOW_OPEN_REGISTRATION = 'true'
    const user = (await signIn('register', { sub: 'sub-p', email: 'p@example.com', emailVerified: true, name: 'P' })).agent
    process.env.ALLOW_OPEN_REGISTRATION = ''
    for (const url of ['/api/garmin/status']) {
      expect((await user.get(url)).status).toBe(403)
      expect((await owner.get(url)).status).not.toBe(403)
    }
  })
})

describe('notifications for every account', () => {
  it('gives a new account its own devices and no built-in reminders', async () => {
    process.env.ALLOW_OPEN_REGISTRATION = 'true'
    const user = (await signIn('register', { sub: 'sub-n', email: 'n@example.com', emailVerified: true, name: 'N' })).agent
    process.env.ALLOW_OPEN_REGISTRATION = ''
    const owner = (await signIn('login', { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })).agent
    expect((await user.get('/api/notifications')).body.reminders).toEqual([])
    expect((await owner.get('/api/notifications')).body.reminders.length).toBeGreaterThan(0)
  })
})

describe('local test sign-in', () => {
  afterEach(() => { delete process.env.DEV_LOGIN })

  it('is off unless DEV_LOGIN=true', async () => {
    expect((await request(app).get('/api/auth/config')).body.devLogin).toBe(false)
    expect((await request(app).post('/api/auth/dev-login').send({ email: 'a@example.com' })).status).toBe(404)
  })

  it('signs in as any email and gives a new one a blank tracker', async () => {
    process.env.DEV_LOGIN = 'true'
    expect((await request(app).get('/api/auth/config')).body.devLogin).toBe(true)
    const agent = request.agent(app)
    expect((await agent.post('/api/auth/dev-login').send({ email: 'nope' })).status).toBe(400)
    expect((await agent.post('/api/auth/dev-login').send({ email: 'Tester@Example.com' })).status).toBe(200)
    expect((await agent.get('/api/auth/me')).body.user).toMatchObject({ email: 'tester@example.com', isOwner: false })
    expect((await agent.get('/api/settings')).body.settings).toEqual({ theme: 'light', track_food: 0, track_water: 0, track_workouts: 0, distance_unit: 'km', weight_unit: 'kg' })
  })

  it('is refused in production', async () => {
    process.env.DEV_LOGIN = 'true'
    const was = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    expect((await request(app).post('/api/auth/dev-login').send({ email: 'a@example.com' })).status).toBe(404)
    process.env.NODE_ENV = was
  })
})
describe('Apple Health for every account', () => {
  const run = (id: string, date: string) => ({
    id, name: 'Running', start: `${date} 07:00:00 +0000`, end: `${date} 07:30:00 +0000`, duration: 1800, distance: { qty: 5, units: 'km' },
  })
  const ingest = (token: string, workouts: unknown[]) =>
    request(app).post('/api/apple-health/ingest').set('Authorization', `Bearer ${token}`).send({ data: { workouts } })

  it('lets a new account make its own token and saves what arrives in its own tracker, not the owner\'s', async () => {
    const owner = (await signIn('login', { sub: 'sub-owner', email: OWNER, emailVerified: true, name: 'Owner' })).agent
    process.env.ALLOW_OPEN_REGISTRATION = 'true'
    const user = (await signIn('register', { sub: 'sub-ah', email: 'ah@example.com', emailVerified: true, name: 'AH' })).agent
    process.env.ALLOW_OPEN_REGISTRATION = ''

    expect((await user.get('/api/apple-health')).body.connected).toBe(false)
    const made = await user.post('/api/apple-health/token')
    expect(made.status).toBe(201)
    const userToken = made.body.token as string
    const ownerToken = (await owner.post('/api/apple-health/token')).body.token as string
    expect(userToken).not.toBe(ownerToken)

    // the phone sends no cookie: the token alone says whose runs these are
    const sent = await ingest(userToken, [run('AH-USER-1', '2039-04-02')])
    expect(sent.status).toBe(200)
    expect(sent.body).toMatchObject({ found: 1, added: 1 })
    const userRuns = await user.get('/api/activities?date=2039-04-02')
    expect(userRuns.body.entries).toHaveLength(1)
    expect((await owner.get('/api/activities?date=2039-04-02')).body.entries).toHaveLength(0)
    expect((await user.get('/api/apple-health')).body).toMatchObject({ connected: true, last_status: 'ok' })

    // and the owner's token still goes to the owner
    expect((await ingest(ownerToken, [run('AH-OWNER-1', '2039-04-03')])).body.added).toBe(1)
    expect((await owner.get('/api/activities?date=2039-04-03')).body.entries).toHaveLength(1)
    expect((await user.get('/api/activities?date=2039-04-03')).body.entries).toHaveLength(0)

    // a request with no workouts is reported on the account whose token it used
    expect((await ingest(userToken, [])).status).toBe(200)
    expect((await request(app).post('/api/apple-health/ingest').set('Authorization', `Bearer ${userToken}`).send({ data: { metrics: [] } })).status).toBe(400)
    expect((await user.get('/api/apple-health')).body.last_status).toBe('error')
    expect((await owner.get('/api/apple-health')).body.last_status).toBe('ok')
  })

  it('refuses a token no account has, and one that was replaced', async () => {
    process.env.ALLOW_OPEN_REGISTRATION = 'true'
    const user = (await signIn('register', { sub: 'sub-ah2', email: 'ah2@example.com', emailVerified: true, name: 'AH2' })).agent
    process.env.ALLOW_OPEN_REGISTRATION = ''
    const first = (await user.post('/api/apple-health/token')).body.token as string
    await user.post('/api/apple-health/token')
    expect((await ingest(first, [run('AH-OLD', '2039-05-01')])).status).toBe(401)
    expect((await ingest('ahk_nope', [])).status).toBe(401)
    expect((await request(app).post('/api/apple-health/ingest').send({})).status).toBe(401)
  })
})
