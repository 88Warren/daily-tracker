import fs from 'fs'
import path from 'path'
import Database from 'better-sqlite3'
import request from 'supertest'
import app from '../index'
import { getDb, getDbDir, getUserDb } from '../db/database'
import { getAuthDb } from '../auth/store'
import { backupPath, backupAllDue, authBackupPath } from '../utils/backup'

afterEach(() => {
  jest.restoreAllMocks()
  getDb().prepare("DELETE FROM drink_entries WHERE date LIKE '2033-%'").run()
})

describe('database backup', () => {
  it('writes one backup file with the live data, and replaces it on the next run', async () => {
    getDb().prepare("INSERT INTO drink_entries (date, name, units) VALUES ('2033-01-01', 'Test first', 1)").run()
    const first = await request(app).post('/api/backup')
    expect(first.status).toBe(200)
    expect(first.body.exists).toBe(true)

    const read = () => {
      const copy = new Database(backupPath(), { readonly: true })
      try { return copy.prepare("SELECT name FROM drink_entries WHERE date LIKE '2033-%' ORDER BY id").all() }
      finally { copy.close() }
    }
    expect(read()).toEqual([{ name: 'Test first' }])

    getDb().prepare("INSERT INTO drink_entries (date, name, units) VALUES ('2033-01-02', 'Test second', 1)").run()
    await request(app).post('/api/backup')
    expect(read()).toEqual([{ name: 'Test first' }, { name: 'Test second' }])

    // Still a single file in the folder: no extra copies, no temporary file left behind
    expect(fs.readdirSync(path.dirname(backupPath()))).toEqual(['tracker-backup.db'])
  })

  it('reports when the backup was last written', async () => {
    await request(app).post('/api/backup')
    const res = await request(app).get('/api/backup')
    expect(res.body.exists).toBe(true)
    expect(res.body.size_bytes).toBeGreaterThan(0)
    expect(new Date(res.body.updated_at).getTime()).toBeLessThanOrEqual(Date.now())
  })

  it('downloads a fresh backup as a database file', async () => {
    const res = await request(app).get('/api/backup/download').buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = []
      r.on('data', (c: Buffer) => chunks.push(c))
      r.on('end', () => cb(null, Buffer.concat(chunks)))
    })
    expect(res.status).toBe(200)
    expect(res.headers['content-disposition']).toMatch(/tracker-\d{4}-\d{2}-\d{2}\.db/)
    expect((res.body as Buffer).subarray(0, 15).toString()).toBe('SQLite format 3')
  })
})

describe('daily backup for every account', () => {
  const dir = () => getDbDir()
  const age = (file: string, days: number) => { const t = new Date(Date.now() - days * 86400000); fs.utimesSync(file, t, t) }

  it("backs up the owner, each user's own database and the accounts database, each to its own file", async () => {
    getUserDb(7001).prepare("INSERT INTO app_settings (key, value) VALUES ('theme', 'dark') ON CONFLICT(key) DO UPDATE SET value = 'dark'").run()
    getAuthDb()
    for (const f of [path.join(dir(), 'backups', 'tracker-backup.db'), path.join(dir(), 'backups', 'users', '7001', 'tracker-backup.db'), authBackupPath()]) fs.rmSync(f, { force: true })
    jest.spyOn(console, 'log').mockImplementation(() => {})
    const done = await backupAllDue()
    expect(done).toEqual(expect.arrayContaining(['owner', 'user 7001', 'accounts']))
    const userCopy = new Database(path.join(dir(), 'backups', 'users', '7001', 'tracker-backup.db'), { readonly: true })
    expect(userCopy.prepare("SELECT value FROM app_settings WHERE key = 'theme'").get()).toEqual({ value: 'dark' })
    userCopy.close()
    const authCopy = new Database(authBackupPath(), { readonly: true })
    expect(authCopy.prepare("SELECT name FROM sqlite_master WHERE name = 'users'").get()).toBeTruthy()
    authCopy.close()
  })

  it('skips backups less than a day old, and redoes one that is older', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {})
    getUserDb(7002)
    await backupAllDue()
    expect(await backupAllDue()).toEqual([])
    age(path.join(dir(), 'backups', 'users', '7002', 'tracker-backup.db'), 2)
    expect(await backupAllDue()).toEqual(['user 7002'])
  })

  it('keeps going when one backup fails', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {})
    const err = jest.spyOn(console, 'error').mockImplementation(() => {})
    getUserDb(7003)
    for (const f of [path.join(dir(), 'backups', 'tracker-backup.db'), path.join(dir(), 'backups', 'users', '7003', 'tracker-backup.db')]) fs.rmSync(f, { force: true })
    // Something in the way of the owner's backup file: a folder where the file should go
    fs.mkdirSync(path.join(dir(), 'backups', 'tracker-backup.db'), { recursive: true })
    age(path.join(dir(), 'backups', 'tracker-backup.db'), 2)
    const done = await backupAllDue()
    expect(done).not.toContain('owner')
    expect(done).toContain('user 7003')
    expect(err).toHaveBeenCalled()
    fs.rmSync(path.join(dir(), 'backups', 'tracker-backup.db'), { recursive: true, force: true })
  })
})
