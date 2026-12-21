import fs from 'fs'
import path from 'path'
import Database from 'better-sqlite3'
import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { backupPath } from '../utils/backup'

afterEach(() => {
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
