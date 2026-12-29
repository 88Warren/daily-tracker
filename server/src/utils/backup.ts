import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { getDb, getDbDir, getRequestUserId, getUserDb } from '../db/database'
import { getAuthDb } from '../auth/store'

const BACKUP_FILE = 'tracker-backup.db'
const DAY_MS = 24 * 60 * 60 * 1000
const CHECK_EVERY_MS = 60 * 60 * 1000

export interface BackupInfo {
  exists: boolean
  /** ISO time the backup file was last written. */
  updated_at: string | null
  size_bytes: number
}

/** Where a user's backup goes: the owner's (null), or another user's own folder. */
const pathFor = (userId: number | null) => userId === null
  ? path.join(getDbDir(), 'backups', BACKUP_FILE)
  : path.join(getDbDir(), 'backups', 'users', String(userId), BACKUP_FILE)

/** The accounts database (emails, Google ids, passkeys, sessions). Only the scheduled backup writes it. */
export const authBackupPath = () => path.join(getDbDir(), 'backups', 'auth-backup.db')

/** The owner's backup, or the signed-in user's own one. A user can never touch another person's backup. */
export function backupPath(): string {
  return pathFor(getRequestUserId())
}

function infoAt(file: string): BackupInfo {
  try {
    const st = fs.statSync(file)
    return { exists: true, updated_at: st.mtime.toISOString(), size_bytes: st.size }
  } catch {
    return { exists: false, updated_at: null, size_bytes: 0 }
  }
}

export function getBackupInfo(): BackupInfo {
  return infoAt(backupPath())
}

const running = new Map<string, Promise<BackupInfo>>()

/**
 * Writes a consistent copy of the live database over the one backup file.
 * It is built in a temporary file and checked first, then moved into place, so a failed or
 * damaged backup never replaces the last good one. Safe to run while the app is in use.
 */
export function runBackup(): Promise<BackupInfo> {
  return backupInto(getDb(), backupPath())
}

function backupInto(source: Database.Database, dest: string): Promise<BackupInfo> {
  const inProgress = running.get(dest)
  if (inProgress) return inProgress
  const job = (async () => {
    const tmp = dest + '.tmp'
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.rmSync(tmp, { force: true })
    try {
      await source.backup(tmp)
      // The copy inherits WAL mode. Switch it to a plain single file so the backup never
      // depends on -wal/-shm side files, then check it.
      const copy = new Database(tmp)
      try {
        copy.pragma('journal_mode = DELETE')
        const result = copy.pragma('integrity_check', { simple: true })
        if (result !== 'ok') throw new Error(`Backup failed its integrity check: ${String(result)}`)
      } finally {
        copy.close()
      }
      fs.renameSync(tmp, dest)
    } catch (e) {
      for (const f of [tmp, tmp + '-wal', tmp + '-shm']) fs.rmSync(f, { force: true })
      throw e
    }
    return infoAt(dest)
  })().finally(() => { running.delete(dest) })
  running.set(dest, job)
  return job
}

/** The ids of every other user who has a database (users/<id>.db). */
function userIds(): number[] {
  try {
    return fs.readdirSync(path.join(getDbDir(), 'users'))
      .map((f) => /^(\d+)\.db$/.exec(f)?.[1])
      .filter((id): id is string => id !== undefined)
      .map(Number)
  } catch {
    return []
  }
}

const due = (file: string) => {
  const info = infoAt(file)
  return !info.exists || Date.now() - new Date(info.updated_at as string).getTime() >= DAY_MS
}

/**
 * Backs up every database that has gone a day without one: the owner's, each other user's, and the accounts
 * database. One at a time, so they never compete for the disk. A failure is logged and the rest still run.
 * Returns what was backed up, for the log and tests.
 */
export async function backupAllDue(): Promise<string[]> {
  const jobs: Array<{ name: string; dest: string; source: () => Database.Database }> = [
    { name: 'owner', dest: pathFor(null), source: () => getDb() },
    ...userIds().map((id) => ({ name: `user ${id}`, dest: pathFor(id), source: () => getUserDb(id) })),
    // Only when sign-in has made the accounts database (local development without sign-in has none)
    ...(fs.existsSync(path.join(getDbDir(), 'auth.db')) ? [{ name: 'accounts', dest: authBackupPath(), source: () => getAuthDb() }] : []),
  ]
  const done: string[] = []
  for (const job of jobs) {
    if (!due(job.dest)) continue
    try {
      const info = await backupInto(job.source(), job.dest)
      console.log(`Database backed up: ${job.name} (${info.size_bytes} bytes)`)
      done.push(job.name)
    } catch (e) {
      console.error(`Database backup failed for ${job.name}:`, e)
    }
  }
  return done
}

/** Backs up once a day: now for anything with no backup or one over a day old, then checks every hour. */
export function startBackupSchedule(): void {
  let busy = false
  const tick = () => {
    if (busy) return
    busy = true
    backupAllDue().catch((e) => console.error('Database backup failed:', e)).finally(() => { busy = false })
  }
  setTimeout(tick, 10_000).unref()
  setInterval(tick, CHECK_EVERY_MS).unref()
}
