import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import request from 'supertest'
import app from '../index'
import { getDbDir, getUserDb } from './database'
import { getDb } from './database'

describe('database made before monthly goals existed', () => {
  it('is rebuilt to allow monthly goals and keeps every goal and log', () => {
    const dir = path.join(getDbDir(), 'users')
    fs.mkdirSync(dir, { recursive: true })
    const old = new Database(path.join(dir, '777.db'))
    old.pragma('foreign_keys = ON')
    old.exec(`
      CREATE TABLE custom_goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        period TEXT NOT NULL CHECK (period IN ('day','week','year')),
        label TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT '',
        target REAL NOT NULL DEFAULT 1,
        input_type TEXT NOT NULL DEFAULT 'counter' CHECK (input_type IN ('counter','toggle','value')),
        step REAL NOT NULL DEFAULT 1,
        direction TEXT NOT NULL DEFAULT 'above' CHECK (direction IN ('above','below')),
        display TEXT NOT NULL DEFAULT 'ring' CHECK (display IN ('ring','bar','number')),
        rollup INTEGER NOT NULL DEFAULT 1,
        fed_by_id INTEGER REFERENCES custom_goals(id) ON DELETE SET NULL,
        q1 REAL, q2 REAL, q3 REAL, q4 REAL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE custom_goal_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id INTEGER NOT NULL REFERENCES custom_goals(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        value REAL NOT NULL DEFAULT 0,
        UNIQUE(goal_id, date)
      );
      INSERT INTO custom_goals (period, label) VALUES ('day', 'Walk'), ('year', 'Big year');
      UPDATE custom_goals SET fed_by_id = 1 WHERE id = 2;
      INSERT INTO custom_goal_logs (goal_id, date, value) VALUES (1, '2026-01-01', 3), (1, '2026-01-02', 4);
    `)
    old.close()

    const db = getUserDb(777)
    expect(db.prepare('SELECT label, fed_by_id FROM custom_goals ORDER BY id').all()).toEqual([
      { label: 'Walk', fed_by_id: null },
      { label: 'Big year', fed_by_id: 1 },
    ])
    expect(db.prepare('SELECT COUNT(*) AS n FROM custom_goal_logs').get()).toEqual({ n: 2 })
    expect(() => db.prepare("INSERT INTO custom_goals (period, label) VALUES ('month', 'Read')").run()).not.toThrow()
    // deleting a goal still removes its logs, so the foreign keys are back in force
    db.prepare('DELETE FROM custom_goals WHERE id = 1').run()
    expect(db.prepare('SELECT COUNT(*) AS n FROM custom_goal_logs').get()).toEqual({ n: 0 })
  })
})

describe('database made after monthly goals but before quit, mood and weight goals', () => {
  it('is rebuilt once more to allow them, keeping its logs', () => {
    const dir = path.join(getDbDir(), 'users')
    fs.mkdirSync(dir, { recursive: true })
    const old = new Database(path.join(dir, '778.db'))
    old.exec(`
      CREATE TABLE custom_goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        period TEXT NOT NULL CHECK (period IN ('day','week','month','year')),
        label TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT '',
        target REAL NOT NULL DEFAULT 1,
        input_type TEXT NOT NULL DEFAULT 'counter' CHECK (input_type IN ('counter','toggle','value')),
        step REAL NOT NULL DEFAULT 1,
        direction TEXT NOT NULL DEFAULT 'above' CHECK (direction IN ('above','below')),
        display TEXT NOT NULL DEFAULT 'ring' CHECK (display IN ('ring','bar','number')),
        rollup INTEGER NOT NULL DEFAULT 1,
        fed_by_id INTEGER REFERENCES custom_goals(id) ON DELETE SET NULL,
        q1 REAL, q2 REAL, q3 REAL, q4 REAL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE custom_goal_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id INTEGER NOT NULL REFERENCES custom_goals(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        value REAL NOT NULL DEFAULT 0,
        UNIQUE(goal_id, date)
      );
      INSERT INTO custom_goals (period, label) VALUES ('month', 'Pages');
      INSERT INTO custom_goal_logs (goal_id, date, value) VALUES (1, '2026-01-01', 3);
    `)
    old.close()
    const db = getUserDb(778)
    expect(db.prepare('SELECT COUNT(*) AS n FROM custom_goal_logs').get()).toEqual({ n: 1 })
    for (const type of ['quit', 'mood', 'weight']) {
      expect(() => db.prepare("INSERT INTO custom_goals (period, label, input_type) VALUES ('day', ?, ?)").run(type, type)).not.toThrow()
    }
    expect(db.prepare('SELECT quit_since, remind_time FROM custom_goals WHERE id = 1').get()).toEqual({ quit_since: null, remind_time: null })
  })
})

describe('monthly goals', () => {
  afterEach(() => {
    getDb().prepare('DELETE FROM custom_goals').run()
  })

  it('add up what is logged in the current month', async () => {
    const made = await request(app).post('/api/custom-goals').send({ period: 'month', label: 'Pages', target: 300 })
    expect(made.status).toBe(201)
    const id = made.body.id
    await request(app).post(`/api/custom-goals/${id}/log`).send({ date: '2026-06-02', value: 40 })
    await request(app).post(`/api/custom-goals/${id}/log`).send({ date: '2026-06-20', value: 60 })
    await request(app).post(`/api/custom-goals/${id}/log`).send({ date: '2026-07-01', value: 5 })
    const june = await request(app).get('/api/custom-goals?date=2026-06-15')
    expect(june.body.goals[0]).toMatchObject({ period: 'month', current: 100 })
    const july = await request(app).get('/api/custom-goals?date=2026-07-15')
    expect(july.body.goals[0].current).toBe(5)
  })

  it('show in History for the month viewed', async () => {
    const id = (await request(app).post('/api/custom-goals').send({ period: 'month', label: 'Pages', target: 300 })).body.id
    await request(app).post(`/api/custom-goals/${id}/log`).send({ date: '2026-06-02', value: 40 })
    const res = await request(app).get('/api/custom-goals/history?start=2026-06-01&end=2026-06-30')
    expect(res.body.goals[0]).toMatchObject({ label: 'Pages', period: 'month', total: 40 })
  })
})
describe('database made before count and amount goals', () => {
  it('is rebuilt to allow them, keeping its goals and logs', () => {
    const dir = path.join(getDbDir(), 'users')
    fs.mkdirSync(dir, { recursive: true })
    const old = new Database(path.join(dir, '779.db'))
    old.exec(`
      CREATE TABLE custom_goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        period TEXT NOT NULL CHECK (period IN ('day','week','month','year')),
        label TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT '',
        target REAL NOT NULL DEFAULT 1,
        input_type TEXT NOT NULL DEFAULT 'counter' CHECK (input_type IN ('counter','toggle','value','quit','mood','weight')),
        step REAL NOT NULL DEFAULT 1,
        direction TEXT NOT NULL DEFAULT 'above' CHECK (direction IN ('above','below')),
        display TEXT NOT NULL DEFAULT 'ring' CHECK (display IN ('ring','bar','number')),
        rollup INTEGER NOT NULL DEFAULT 1,
        fed_by_id INTEGER REFERENCES custom_goals(id) ON DELETE SET NULL,
        q1 REAL, q2 REAL, q3 REAL, q4 REAL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        stopped_year INTEGER,
        quit_since TEXT, best_days INTEGER NOT NULL DEFAULT 0, start_value REAL, remind_time TEXT, remind_days TEXT
      );
      CREATE TABLE custom_goal_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        goal_id INTEGER NOT NULL REFERENCES custom_goals(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        value REAL NOT NULL DEFAULT 0,
        UNIQUE(goal_id, date)
      );
      INSERT INTO custom_goals (period, label, remind_time) VALUES ('week', 'Pages', '18:00');
      INSERT INTO custom_goal_logs (goal_id, date, value) VALUES (1, '2026-01-01', 3);
    `)
    old.close()
    const db = getUserDb(779)
    expect(db.prepare('SELECT label, remind_time, amount_target, amount_unit FROM custom_goals').all()).toEqual([
      { label: 'Pages', remind_time: '18:00', amount_target: null, amount_unit: '' },
    ])
    expect(db.prepare('SELECT COUNT(*) AS n FROM custom_goal_logs').get()).toEqual({ n: 1 })
    expect(() => db.prepare("INSERT INTO custom_goals (period, label, input_type, amount_target) VALUES ('week', 'Yoga', 'both', 90)").run()).not.toThrow()
    // a second start leaves it alone
    db.close()
    expect(() => getUserDb(779)).not.toThrow()
  })
})
