/**
 * Sign-in with Google or a passkey (fingerprint, face or device PIN). No passwords are stored.
 *
 *   GET  /api/auth/google?mode=login|register   → redirects to Google
 *   GET  /api/auth/google/callback               → finishes sign-in, sets the session cookie, redirects into the app
 *   GET  /api/auth/me                            → the signed-in user (401 if not signed in)
 *   POST /api/auth/logout
 *   POST /api/auth/passkey/login/options|verify  → sign in with a passkey (no session needed)
 *   POST /api/auth/passkey/register/options|verify → add a passkey to the signed-in account
 *   GET  /api/auth/passkeys, DELETE /api/auth/passkeys/:id
 *
 * The owner (OWNER_EMAIL) is served from the original tracker.db. Everyone else gets their own empty
 * database, opened for the length of each request with runWithDb().
 */
import { Router, Request, Response, NextFunction } from 'express'
import { google } from 'googleapis'
import crypto from 'crypto'
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server'
import { runWithDb, getRequestUserId } from '../db/database'
import {
  getAuthDb, createSession, userForSession, deleteSession, purgeExpiredSessions, ownerExists, AuthUser,
} from './store'
import {
  authEnabled, appOrigin, rpID, secureCookies, googleRedirectUri, isOwnerEmail, openRegistration,
  envAllowedEmails, devLoginEnabled,
} from './config'

const SESSION_COOKIE = 'tracker_session'
const STATE_COOKIE = 'tracker_oauth'
const PASSKEY_COOKIE = 'tracker_passkey'
const RP_NAME = 'Tracker'

// ── Cookies ──────────────────────────────────────────────────────────────────
function readCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

function setCookie(res: Response, name: string, value: string, maxAgeMs: number) {
  res.cookie(name, value, {
    httpOnly: true, sameSite: 'lax', secure: secureCookies(), path: '/', maxAge: maxAgeMs,
  })
}

const clearCookie = (res: Response, name: string) =>
  res.clearCookie(name, { httpOnly: true, sameSite: 'lax', secure: secureCookies(), path: '/' })

// ── Request gate ─────────────────────────────────────────────────────────────
declare module 'express-serve-static-core' {
  interface Locals { user?: AuthUser }
}

/**
 * Every /api route behind this needs a signed-in user. The owner gets the original database;
 * everyone else gets their own, for the length of the request.
 */
export function requireUser(req: Request, res: Response, next: NextFunction): void {
  if (!authEnabled()) { next(); return }
  const user = userForSession(readCookies(req)[SESSION_COOKIE])
  if (!user) { res.status(401).json({ error: 'Not signed in' }); return }
  res.locals.user = user
  if (user.isOwner) { next(); return }
  runWithDb(user.id, next)
}

/** For features that belong to the owner's account only (push reminders, Garmin). Mount after requireUser. */
export function ownerOnly(_req: Request, res: Response, next: NextFunction): void {
  if (getRequestUserId() !== null) { res.status(403).json({ error: 'Not available on this account' }); return }
  next()
}

// ── Google ───────────────────────────────────────────────────────────────────
export interface GoogleIdentity { sub: string; email: string; emailVerified: boolean; name: string }

let exchangeCode = async (code: string): Promise<GoogleIdentity> => {
  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, googleRedirectUri(),
  )
  const { tokens } = await client.getToken(code)
  if (!tokens.id_token) throw new Error('Google returned no id_token')
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID })
  const p = ticket.getPayload()
  if (!p?.sub || !p.email) throw new Error('Google profile has no email')
  return { sub: p.sub, email: p.email, emailVerified: !!p.email_verified, name: p.name ?? '' }
}

/** Lets tests stand in for Google. */
export function setGoogleExchange(fn: typeof exchangeCode) { exchangeCode = fn }

const normaliseEmail = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '')
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** The owner's own email may always register (the first time). Everyone else must be on a list, unless sign-up is open. */
function mayRegister(email: string): boolean {
  if (isOwnerEmail(email) && !ownerExists()) return true
  if (openRegistration()) return true
  if (envAllowedEmails().includes(email.toLowerCase())) return true
  return !!getAuthDb().prepare('SELECT 1 FROM allowed_emails WHERE email = ?').get(email)
}

/** Creates the account row. The first account to use OWNER_EMAIL becomes the owner and gets the original database. */
function createUser(email: string, sub: string | null, name: string): AuthUser {
  const db = getAuthDb()
  const isOwner = isOwnerEmail(email) && !ownerExists()
  const info = db.prepare('INSERT INTO users (email, google_sub, name, is_owner) VALUES (?, ?, ?, ?)')
    .run(email, sub, name, isOwner ? 1 : 0)
  return { id: Number(info.lastInsertRowid), email, name, isOwner }
}

const router = Router()

router.get('/google', (req: Request, res: Response) => {
  if (!authEnabled()) { res.status(404).json({ error: 'Sign-in is not enabled' }); return }
  const mode = req.query.mode === 'register' ? 'register' : req.query.mode === 'change-email' ? 'change-email' : 'login'
  if (mode === 'change-email' && !userForSession(readCookies(req)[SESSION_COOKIE])) {
    res.redirect(`${appOrigin()}/login`); return
  }
  const nonce = crypto.randomBytes(24).toString('base64url')
  setCookie(res, STATE_COOKIE, `${mode}.${nonce}`, 10 * 60 * 1000)
  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, googleRedirectUri(),
  )
  res.redirect(client.generateAuthUrl({
    scope: ['openid', 'email', 'profile'],
    state: nonce,
    prompt: 'select_account',
  }))
})

router.get('/google/callback', async (req: Request, res: Response) => {
  const stored = readCookies(req)[STATE_COOKIE] ?? ''
  clearCookie(res, STATE_COOKIE)
  const dot = stored.indexOf('.')
  const mode = (['register', 'change-email'].includes(stored.slice(0, dot)) ? stored.slice(0, dot) : 'login') as
    'login' | 'register' | 'change-email'
  const back = (error: string) =>
    res.redirect(`${appOrigin()}/${mode === 'change-email' ? 'profile' : mode}?error=${error}`)
  const nonce = stored.slice(dot + 1)
  const state = typeof req.query.state === 'string' ? req.query.state : ''
  const code = typeof req.query.code === 'string' ? req.query.code : ''
  if (dot < 1 || !nonce || state.length !== nonce.length
      || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(nonce))) {
    back('state'); return
  }
  if (!code) { back('cancelled'); return }

  let who: GoogleIdentity
  try {
    who = await exchangeCode(code)
  } catch (err) {
    console.error('Google sign-in failed:', err instanceof Error ? err.message : err)
    back('google'); return
  }
  if (!who.emailVerified) { back('unverified'); return }

  const db = getAuthDb()
  const byGoogle = () => (db.prepare('SELECT id, email, name, is_owner AS isOwner FROM users WHERE google_sub = ?').get(who.sub)
    ?? db.prepare('SELECT id, email, name, is_owner AS isOwner FROM users WHERE email = ?').get(who.email)) as
    (Omit<AuthUser, 'isOwner'> & { isOwner: number }) | undefined

  // Profile > Change email: the new Google account proves it owns the address, then replaces the old one
  if (mode === 'change-email') {
    const me = userForSession(readCookies(req)[SESSION_COOKIE])
    if (!me) { res.redirect(`${appOrigin()}/login`); return }
    const other = byGoogle()
    if (other && other.id !== me.id) { back('email_taken'); return }
    db.prepare('UPDATE users SET email = ?, google_sub = ? WHERE id = ?').run(who.email, who.sub, me.id)
    res.redirect(`${appOrigin()}/profile?saved=email`)
    return
  }

  const found = byGoogle()
  let user: AuthUser | undefined = found && { ...found, isOwner: !!found.isOwner }
  if (!user) {
    // The owner needs no separate registration step. Everyone else must register, and be allowed to.
    if (mode === 'login' && !(isOwnerEmail(who.email) && !ownerExists())) { back('no_account'); return }
    if (!mayRegister(who.email)) { back('not_allowed'); return }
    user = createUser(who.email, who.sub, who.name)
  }
  db.prepare('UPDATE users SET google_sub = ?, name = CASE WHEN name = \'\' THEN ? ELSE name END WHERE id = ?')
    .run(who.sub, who.name, user.id)

  const session = createSession(user.id)
  setCookie(res, SESSION_COOKIE, session.token, session.maxAgeMs)
  res.redirect(`${appOrigin()}/`)
})

// Tells the login page whether to show the local-development sign-in box
router.get('/config', (_req: Request, res: Response) => {
  res.json({ devLogin: devLoginEnabled() })
})

// Local development only (never in production): sign in as any email, creating the account if needed,
// so the login, register and blank-account screens can be tried without Google.
router.post('/dev-login', (req: Request, res: Response) => {
  if (!devLoginEnabled()) { res.status(404).json({ error: 'Not available' }); return }
  const email = normaliseEmail(req.body?.email)
  if (!EMAIL_RE.test(email) || email.length > 254) { res.status(400).json({ error: 'Enter a valid email address' }); return }
  const db = getAuthDb()
  const found = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined
  const id = found?.id ?? createUser(email, null, email.split('@')[0]).id
  const session = createSession(id)
  setCookie(res, SESSION_COOKIE, session.token, session.maxAgeMs)
  res.json({ ok: true })
})

// ── Session ──────────────────────────────────────────────────────────────────
router.get('/me', (req: Request, res: Response) => {
  if (!authEnabled()) {
    res.json({ authRequired: false, user: null })
    return
  }
  const user = userForSession(readCookies(req)[SESSION_COOKIE])
  if (!user) { res.status(401).json({ authRequired: true, error: 'Not signed in' }); return }
  const passkeys = (getAuthDb().prepare('SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?').get(user.id) as { n: number }).n
  res.json({ authRequired: true, user: { ...user, passkeys } })
})

router.post('/logout', (req: Request, res: Response) => {
  deleteSession(readCookies(req)[SESSION_COOKIE])
  clearCookie(res, SESSION_COOKIE)
  res.json({ ok: true })
})

// ── Passkeys ─────────────────────────────────────────────────────────────────
// Challenges are short-lived and live in memory (one server process). A restart only means retrying.
const CHALLENGE_MS = 5 * 60 * 1000
const challenges = new Map<string, { challenge: string; expires: number }>()

function putChallenge(key: string, challenge: string) {
  const now = Date.now()
  for (const [k, v] of challenges) if (v.expires < now) challenges.delete(k)
  challenges.set(key, { challenge, expires: now + CHALLENGE_MS })
}

/** A challenge can be used once. */
function takeChallenge(key: string): string | null {
  const c = challenges.get(key)
  challenges.delete(key)
  return c && c.expires >= Date.now() ? c.challenge : null
}

function sessionUser(req: Request, res: Response): AuthUser | null {
  if (!authEnabled()) { res.status(404).json({ error: 'Sign-in is not enabled' }); return null }
  const user = userForSession(readCookies(req)[SESSION_COOKIE])
  if (!user) { res.status(401).json({ error: 'Not signed in' }); return null }
  return user
}

interface PasskeyRow {
  id: string; user_id: number; public_key: Buffer; counter: number; transports: string | null; label: string
}

router.post('/passkey/register/options', async (req: Request, res: Response) => {
  const user = sessionUser(req, res)
  if (!user) return
  const existing = getAuthDb().prepare('SELECT id, transports FROM passkeys WHERE user_id = ?').all(user.id) as PasskeyRow[]
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rpID(),
    userName: user.email,
    userDisplayName: user.name || user.email,
    userID: new TextEncoder().encode(String(user.id)),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports ? JSON.parse(p.transports) : undefined })),
    // Resident key so the sign-in page can offer "use fingerprint" without asking for an email first
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  })
  putChallenge(`reg:${user.id}`, options.challenge)
  res.json(options)
})

router.post('/passkey/register/verify', async (req: Request, res: Response) => {
  const user = sessionUser(req, res)
  if (!user) return
  const expectedChallenge = takeChallenge(`reg:${user.id}`)
  if (!expectedChallenge) { res.status(400).json({ error: 'That request expired. Try again.' }); return }
  try {
    const result = await verifyRegistrationResponse({
      response: req.body?.response,
      expectedChallenge,
      expectedOrigin: appOrigin(),
      expectedRPID: rpID(),
      requireUserVerification: true,
    })
    if (!result.verified) { res.status(400).json({ error: 'Could not verify the passkey' }); return }
    const c = result.registrationInfo.credential
    const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 40) : ''
    getAuthDb().prepare(
      'INSERT INTO passkeys (id, user_id, public_key, counter, transports, label) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(c.id, user.id, Buffer.from(c.publicKey), c.counter, JSON.stringify(c.transports ?? []), label || 'This device')
    res.json({ ok: true })
  } catch (err) {
    console.error('Passkey registration failed:', err instanceof Error ? err.message : err)
    res.status(400).json({ error: 'Could not verify the passkey' })
  }
})

router.post('/passkey/login/options', async (_req: Request, res: Response) => {
  if (!authEnabled()) { res.status(404).json({ error: 'Sign-in is not enabled' }); return }
  const options = await generateAuthenticationOptions({ rpID: rpID(), userVerification: 'required' })
  const id = crypto.randomBytes(18).toString('base64url')
  putChallenge(`auth:${id}`, options.challenge)
  setCookie(res, PASSKEY_COOKIE, id, CHALLENGE_MS)
  res.json(options)
})

router.post('/passkey/login/verify', async (req: Request, res: Response) => {
  if (!authEnabled()) { res.status(404).json({ error: 'Sign-in is not enabled' }); return }
  const id = readCookies(req)[PASSKEY_COOKIE]
  clearCookie(res, PASSKEY_COOKIE)
  const expectedChallenge = id ? takeChallenge(`auth:${id}`) : null
  const response = req.body?.response
  if (!expectedChallenge || typeof response?.id !== 'string') {
    res.status(400).json({ error: 'That request expired. Try again.' }); return
  }
  const db = getAuthDb()
  const row = db.prepare('SELECT * FROM passkeys WHERE id = ?').get(response.id) as PasskeyRow | undefined
  if (!row) { res.status(401).json({ error: 'No account uses this passkey' }); return }
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: appOrigin(),
      expectedRPID: rpID(),
      requireUserVerification: true,
      credential: {
        id: row.id,
        publicKey: new Uint8Array(row.public_key),
        counter: row.counter,
        transports: row.transports ? JSON.parse(row.transports) : undefined,
      },
    })
    if (!result.verified) { res.status(401).json({ error: 'Could not verify the passkey' }); return }
    db.prepare('UPDATE passkeys SET counter = ? WHERE id = ?').run(result.authenticationInfo.newCounter, row.id)
    const session = createSession(row.user_id)
    setCookie(res, SESSION_COOKIE, session.token, session.maxAgeMs)
    res.json({ ok: true })
  } catch (err) {
    console.error('Passkey sign-in failed:', err instanceof Error ? err.message : err)
    res.status(401).json({ error: 'Could not verify the passkey' })
  }
})

router.get('/passkeys', (req: Request, res: Response) => {
  const user = sessionUser(req, res)
  if (!user) return
  const passkeys = getAuthDb()
    .prepare('SELECT id, label, created_at FROM passkeys WHERE user_id = ? ORDER BY created_at')
    .all(user.id)
  res.json({ passkeys })
})

router.delete('/passkeys/:id', (req: Request, res: Response) => {
  const user = sessionUser(req, res)
  if (!user) return
  const info = getAuthDb().prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').run(req.params.id, user.id)
  if (!info.changes) { res.status(404).json({ error: 'Passkey not found' }); return }
  res.json({ ok: true })
})

// ── Who may register (owner only) ────────────────────────────────────────────
function ownerSession(req: Request, res: Response): AuthUser | null {
  const user = sessionUser(req, res)
  if (user && !user.isOwner) { res.status(403).json({ error: 'Only the owner can do this' }); return null }
  return user
}

function allowedList() {
  const db = getAuthDb()
  const registered = new Set((db.prepare('SELECT email FROM users').all() as { email: string }[]).map((r) => r.email.toLowerCase()))
  const fromList = (db.prepare('SELECT email FROM allowed_emails ORDER BY added_at').all() as { email: string }[])
    .map((r) => ({ email: r.email.toLowerCase(), fromServerSettings: false }))
  const seen = new Set(fromList.map((r) => r.email))
  const fromEnv = envAllowedEmails().filter((e) => !seen.has(e)).map((email) => ({ email, fromServerSettings: true }))
  return {
    openRegistration: openRegistration(),
    emails: [...fromList, ...fromEnv].map((r) => ({ ...r, registered: registered.has(r.email) })),
  }
}

router.get('/allowed-emails', (req: Request, res: Response) => {
  if (!ownerSession(req, res)) return
  res.json(allowedList())
})

router.post('/allowed-emails', (req: Request, res: Response) => {
  if (!ownerSession(req, res)) return
  const email = normaliseEmail(req.body?.email)
  if (!EMAIL_RE.test(email) || email.length > 254) { res.status(400).json({ error: 'Enter a valid email address' }); return }
  getAuthDb().prepare('INSERT OR IGNORE INTO allowed_emails (email) VALUES (?)').run(email)
  res.status(201).json(allowedList())
})

// Removing an email stops it registering. It does not delete an account that already exists.
router.delete('/allowed-emails/:email', (req: Request, res: Response) => {
  if (!ownerSession(req, res)) return
  getAuthDb().prepare('DELETE FROM allowed_emails WHERE email = ?').run(normaliseEmail(req.params.email))
  res.json(allowedList())
})

export function startSessionCleanup() {
  purgeExpiredSessions()
  setInterval(purgeExpiredSessions, 6 * 60 * 60 * 1000).unref()
}

export default router
