import Database from 'better-sqlite3'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { getDbDir } from '../db/database'

/**
 * Accounts live in their own database (auth.db), separate from every tracker database.
 * No passwords are stored anywhere: people sign in with Google or a passkey (fingerprint / face / device PIN).
 * A passkey row holds only a public key, which is useless without the person's device.
 */
let authDb: Database.Database | undefined

export function getAuthDb(): Database.Database {
  if (!authDb) {
    fs.mkdirSync(getDbDir(), { recursive: true })
    authDb = new Database(path.join(getDbDir(), 'auth.db'))
    authDb.pragma('journal_mode = WAL')
    authDb.pragma('foreign_keys = ON')
    authDb.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        email       TEXT NOT NULL UNIQUE COLLATE NOCASE,
        google_sub  TEXT UNIQUE,
        name        TEXT NOT NULL DEFAULT '',
        created_at  TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS allowed_emails (
        email       TEXT PRIMARY KEY COLLATE NOCASE,
        added_at    TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS passkeys (
        id          TEXT PRIMARY KEY,            -- credential id, base64url
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        public_key  BLOB NOT NULL,
        counter     INTEGER NOT NULL DEFAULT 0,
        transports  TEXT,                        -- JSON array
        label       TEXT NOT NULL DEFAULT '',
        created_at  TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash  TEXT PRIMARY KEY,            -- sha256 of the cookie value, so a leaked auth.db cannot be used to sign in
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at  INTEGER NOT NULL,            -- unix ms
        created_at  TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    // The owner is a flag on the account, not a fixed email, so the owner can change email and keep their data
    try { authDb.exec('ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0') } catch { /* already exists */ }
  }
  return authDb
}

export interface AuthUser {
  id: number
  email: string
  name: string
  isOwner: boolean
}

export const ownerExists = () =>
  !!getAuthDb().prepare('SELECT 1 FROM users WHERE is_owner = 1 LIMIT 1').get()

const SESSION_MS = 30 * 24 * 60 * 60 * 1000
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex')

export function createSession(userId: number): { token: string; maxAgeMs: number } {
  const token = crypto.randomBytes(32).toString('base64url')
  getAuthDb()
    .prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha256(token), userId, Date.now() + SESSION_MS)
  return { token, maxAgeMs: SESSION_MS }
}

export function userForSession(token: string | undefined): AuthUser | null {
  if (!token) return null
  const db = getAuthDb()
  const row = db.prepare(`
    SELECT u.id, u.email, u.name, u.is_owner AS isOwner, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(sha256(token)) as (Omit<AuthUser, 'isOwner'> & { isOwner: number; expires_at: number }) | undefined
  if (!row) return null
  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
    return null
  }
  return { id: row.id, email: row.email, name: row.name, isOwner: !!row.isOwner }
}

export function deleteSession(token: string | undefined): void {
  if (token) getAuthDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
}

export function purgeExpiredSessions(): void {
  getAuthDb().prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())
}

/** Ids of every account except the owner, whose data is in tracker.db. Used to run reminders for each of them. */
export function nonOwnerUserIds(): number[] {
  return (getAuthDb().prepare('SELECT id FROM users WHERE is_owner = 0 ORDER BY id').all() as Array<{ id: number }>).map((r) => r.id)
}
