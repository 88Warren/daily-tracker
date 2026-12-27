import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { getDb, getDbDir, getRequestUserId } from '../db/database'

const BACKUP_FILE = 'tracker-backup.db'
const DAY_MS = 24 * 60 * 60 * 1000
const CHECK_EVERY_MS = 60 * 60 * 1000

export interface BackupInfo {
  exists: boolean
  /** ISO time the backup file was last written. */
  updated_at: string | null
  size_bytes: number
}

/** The owner's backup, or the signed-in user's own one. A user can never touch another person's backup. */
export function backupPath(): string {
  const userId = getRequestUserId()
  return userId === null
    ? path.join(getDbDir(), 'backups', BACKUP_FILE)
    : path.join(getDbDir(), 'backups', 'users', String(userId), BACKUP_FILE)
}

export function getBackupInfo(): BackupInfo {
  try {
    const st = fs.statSync(backupPath())
    return { exists: true, updated_at: st.mtime.toISOString(), size_bytes: st.size }
  } catch {
    return { exists: false, updated_at: null, size_bytes: 0 }
  }
}

const running = new Map<string, Promise<BackupInfo>>()

/**
 * Writes a consistent copy of the live database over the one backup file.
 * It is built in a temporary file and checked first, then moved into place, so a failed or
 * damaged backup never replaces the last good one. Safe to run while the app is in use.
 */
export function runBackup(): Promise<BackupInfo> {
  const dest = backupPath()
  const inProgress = running.get(dest)
  if (inProgress) return inProgress
  const job = (async () => {
    const tmp = dest + '.tmp'
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.rmSync(tmp, { force: true })
    try {
      await getDb().backup(tmp)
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
    return getBackupInfo()
  })().finally(() => { running.delete(dest) })
  running.set(dest, job)
  return job
}

/** Backs up once a day: now if there is no backup or it is over a day old, then checks every hour. */
export function startBackupSchedule(): void {
  const due = () => {
    const info = getBackupInfo()
    return !info.exists || Date.now() - new Date(info.updated_at as string).getTime() >= DAY_MS
  }
  const tick = () => {
    if (!due()) return
    runBackup()
      .then((info) => console.log(`Database backed up (${info.size_bytes} bytes)`))
      .catch((e) => console.error('Database backup failed:', e))
  }
  setTimeout(tick, 10_000).unref()
  setInterval(tick, CHECK_EVERY_MS).unref()
}
