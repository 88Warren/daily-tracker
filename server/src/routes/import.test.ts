import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { buildExportFiles } from './export'
import {
  parseDate, parseDuration, formatDuration, parseRunningWalking, parseBooks, parseBodyMetrics, parseParkruns, parseWorkoutSets, ColumnError,
} from '../utils/csvImport'

// All test rows use 2031 dates (and "ZZ Test" book titles) so cleanup cannot touch anything else
function cleanup() {
  const db = getDb()
  db.prepare("DELETE FROM activity_entries WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM drink_entries WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM habit_logs WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM body_metrics WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM goal_entries WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM workout_sets WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM workout_days WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM books WHERE title LIKE 'ZZ Test%'").run()
}
afterEach(cleanup)

const post = (kind: string, text: string, dryRun = false) => request(app).post(`/api/import/${kind}`).send({ text, dryRun })

describe('csv parsers', () => {
  it('reads ISO and day-first dates and rejects impossible ones', () => {
    expect(parseDate('2031-06-29')).toBe('2031-06-29')
    expect(parseDate('29/06/2031')).toBe('2031-06-29')
    expect(parseDate('29/06/31')).toBe('2031-06-29')
    expect(parseDate('29.6.2031')).toBe('2031-06-29')
    expect(parseDate('31/02/2031')).toBeNull()
    expect(parseDate('June 29')).toBeNull()
  })

  it('reads a file saved by a US-format spreadsheet (12/31/25) as month first, for the whole file', () => {
    const { records, warnings } = parseRunningWalking('date,type,miles\n12/31/25,Walk,2\n1/9/26,Run,3')
    expect(records.map((r) => r.date)).toEqual(['2025-12-31', '2026-01-09'])
    expect(warnings).toEqual(['Dates were read as month first (MM/DD/YYYY), the way a US-format spreadsheet saves them.'])
  })

  it('reads a UK file (31/12/25) as day first, and says so when every date could be either', () => {
    expect(parseRunningWalking('date,type,miles\n31/12/25,Walk,2\n9/1/26,Run,3').records.map((r) => r.date)).toEqual(['2025-12-31', '2026-01-09'])
    const { records, warnings } = parseRunningWalking('date,type,miles\n01/02/2026,Walk,2')
    expect(records[0].date).toBe('2026-02-01')
    expect(warnings[0]).toMatch(/^Dates like 01\/02\/2026 could be day or month first; they were read as day first/)
    expect(parseRunningWalking('date,type,miles\n2026-01-02,Walk,2').warnings).toEqual([])
  })

  it('refuses a file that mixes day-first and month-first dates', () => {
    expect(() => parseRunningWalking('date,type,miles\n31/12/25,Walk,2\n12/31/25,Walk,2')).toThrow(/mixes day-first .* and month-first/)
  })

  it('matches headers loosely, in any order, and ignores extra columns', () => {
    const { records, warnings } = parseBodyMetrics('\uFEFFBF %,Date,Weight (kg),Notes\n13.9,29/06/2031,62.1kg,x\n,30/06/2031,62,')
    expect(warnings).toEqual([])
    expect(records).toEqual([
      { date: '2031-06-29', weight_kg: 62.1, body_fat_pct: 13.9 },
      { date: '2031-06-30', weight_kg: 62, body_fat_pct: null },
    ])
  })

  it('running and walking: km or miles, with an optional run time', () => {
    const { records, warnings } = parseRunningWalking('date,type,km,time\n2031-01-01,Run,5.08,25:36\n2031-01-02,Walk,3.6,\n2031-01-03,Run,10.2,1:00:57\n2031-01-04,Run,5,26.5')
    expect(records).toEqual([
      { date: '2031-01-01', type: 'Run', km: 5.08, minutes: 25.6 },
      { date: '2031-01-02', type: 'Walk', km: 3.6, minutes: 0 },
      { date: '2031-01-03', type: 'Run', km: 10.2, minutes: 60.95 },
    ])
    expect(warnings).toEqual(['1 row(s) skipped, time must look like 25:57 or 1:02:30 (row 5)'])
  })

  it('does not guess the unit of a plain "Distance" column', () => {
    expect(() => parseRunningWalking('Activity Date,Activity Type,Distance\n2031-01-01,Run,5')).toThrow('This file needs the columns date, type, miles or km, time (optional). Missing: miles or km. Found: Activity Date, Activity Type, Distance.')
  })

  it('durations read and write as m:ss or h:mm:ss', () => {
    expect([parseDuration(''), parseDuration('25:57'), parseDuration('1:02:30'), parseDuration('68:05'), parseDuration('1:75:00'), parseDuration('25')]).toEqual([0, 25.95, 62.5, 68.0833, null, null])
    expect([formatDuration(25.95), formatDuration(62.5), formatDuration(27.7167), formatDuration(5)]).toEqual(['25:57', '1:02:30', '27:43', '5:00'])
  })

  it('reports skipped rows with their row numbers', () => {
    const { records, warnings } = parseRunningWalking('date,type,miles\n2031-01-01,Run,3.1\nbad,Run,2\n2031-01-02,Walk,\n2031-01-03,walking,2')
    expect(records).toEqual([
      { date: '2031-01-01', type: 'Run', km: 4.989, minutes: 0 },
      { date: '2031-01-03', type: 'Walk', km: 3.219, minutes: 0 },
    ])
    expect(warnings).toEqual([
      '1 row(s) skipped, unreadable date (use YYYY-MM-DD or DD/MM/YYYY) (row 3)',
      '1 row(s) skipped, miles is not a number above 0 (row 4)',
    ])
  })

  it('names the missing columns when the file is for a different habit', () => {
    expect(() => parseWorkoutSets('date,type,miles\n2031-01-01,Run,3')).toThrow(ColumnError)
    expect(() => parseWorkoutSets('date,type,miles\n2031-01-01,Run,3')).toThrow('This file needs the columns date, exercise, kg (optional), reps. Missing: exercise, reps. Found: date, type, miles.')
  })

  it('books: format defaults to Book, no finish date means still reading, formula guard is undone', () => {
    const { records } = parseBooks("title,author,finish date,format\nZZ Test One,A,2031-02-01,Audiobook\nZZ Test Two,,,\n'=ZZ Test Three,B,01/03/2031,book")
    expect(records).toEqual([
      { title: 'ZZ Test One', author: 'A', finished_at: '2031-02-01', format: 'Audiobook' },
      { title: 'ZZ Test Two', author: null, finished_at: null, format: 'Book' },
      { title: '=ZZ Test Three', author: 'B', finished_at: '2031-03-01', format: 'Book' },
    ])
  })

  it('parkruns: type is Trelai or Tourist, run numbers are dropped from the event', () => {
    const { records, warnings } = parseParkruns('date,type,event,time\n2031-01-04,Trelai,Trelai Park,24:10\n2031-01-11,tourist,Newport #465,\n2031-01-18,home,X,')
    expect(records).toEqual([
      { date: '2031-01-04', kind: 'trelai', event: 'Trelai Park', time: '24:10' },
      { date: '2031-01-11', kind: 'tourist', event: 'Newport', time: null },
    ])
    expect(warnings).toEqual(['1 row(s) skipped, type must be Trelai or Tourist (row 4)'])
  })
})

describe('POST /api/import/:kind', () => {
  it('dry run writes nothing; import writes; importing again adds nothing', async () => {
    const csv = 'date,type,miles\n2031-01-01,Run,3.1\n2031-01-01,Walk,2\n2031-01-02,Walk,2'
    const dry = await post('running_walking', csv, true)
    expect(dry.status).toBe(200)
    expect(dry.body).toMatchObject({ counts: { runs: 1, walks: 2, already_in_app: 0 }, first: '2031-01-01', last: '2031-01-02', saved: false })
    const n = () => (getDb().prepare("SELECT COUNT(*) AS n FROM activity_entries WHERE date LIKE '2031-%'").get() as { n: number }).n
    expect(n()).toBe(0)
    expect((await post('running_walking', csv)).body.saved).toBe(true)
    expect(n()).toBe(3)
    const again = await post('running_walking', csv)
    expect(again.body).toMatchObject({ counts: { runs: 0, walks: 0, already_in_app: 3 }, saved: false })
    expect(n()).toBe(3)
  })

  it('running and walking with replace: swaps the app rows on each date and type in the file, nothing else', async () => {
    getDb().prepare(`
      INSERT INTO activity_entries (date, type, km, minutes) VALUES
        ('2031-01-01', 'Walk', 3.219, 0), ('2031-01-01', 'Run', 4.828, 0), ('2031-01-02', 'Walk', 1.609, 0)
    `).run()
    const csv = 'date,type,km,time\n2031-01-01,Walk,2.1,\n2031-01-01,Walk,1.5,\n2031-01-03,Run,5.05,25:30'
    const send = (dryRun: boolean) => request(app).post('/api/import/running_walking').send({ text: csv, dryRun, replace: true })
    const dry = await send(true)
    expect(dry.body).toMatchObject({ counts: { runs: 1, walks: 2, other_activities: 0, replaced_in_app: 1 }, saved: false })
    const rows = () => getDb().prepare("SELECT date, type, km, minutes FROM activity_entries WHERE date LIKE '2031-%' ORDER BY date, type, km").all()
    expect(rows()).toHaveLength(3)
    expect((await send(false)).body.saved).toBe(true)
    const after = [
      { date: '2031-01-01', type: 'Run', km: 4.828, minutes: 0 },
      { date: '2031-01-01', type: 'Walk', km: 1.5, minutes: 0 },
      { date: '2031-01-01', type: 'Walk', km: 2.1, minutes: 0 },
      { date: '2031-01-02', type: 'Walk', km: 1.609, minutes: 0 },
      { date: '2031-01-03', type: 'Run', km: 5.05, minutes: 25.5 },
    ]
    expect(rows()).toEqual(after)
    // Importing the same file again leaves the same rows
    expect((await send(false)).body.counts.replaced_in_app).toBe(3)
    expect(rows()).toEqual(after)
  })

  it('workout sets: identical sets in a day are kept as separate sets, blank kg is bodyweight', async () => {
    getDb().prepare("INSERT INTO workout_sets (date, exercise, kg, reps) VALUES ('2031-02-01', 'Squat', 60, 8)").run()
    const res = await post('workout_sets', 'date,exercise,kg,reps\n2031-02-01,Squat,60,8\n2031-02-01,squat,60,8\n2031-02-01,BW Dips,,10')
    expect(res.body.counts).toMatchObject({ sets: 2, already_in_app: 1 })
    const rows = getDb().prepare("SELECT exercise, kg, reps FROM workout_sets WHERE date = '2031-02-01' ORDER BY id").all()
    expect(rows).toEqual([
      { exercise: 'Squat', kg: 60, reps: 8 },
      { exercise: 'squat', kg: 60, reps: 8 },
      { exercise: 'BW Dips', kg: null, reps: 10 },
    ])
  })

  it('workout sets: saved days are not changed', async () => {
    getDb().prepare("INSERT INTO workout_days (date, confirmed_at) VALUES ('2031-02-02', datetime('now'))").run()
    const res = await post('workout_sets', 'date,exercise,kg,reps\n2031-02-02,Squat,60,8\n2031-02-03,Squat,60,8')
    expect(res.body.counts.sets).toBe(1)
    expect(res.body.warnings).toEqual(['Skipped saved days: 2031-02-02'])
  })

  it('body metrics: adds new dates, updates changed ones, and a blank cell keeps the app value', async () => {
    getDb().prepare("INSERT INTO body_metrics (date, weight_kg, body_fat_pct) VALUES ('2031-03-01', 70, 20), ('2031-03-02', 71, 21)").run()
    const res = await post('body_metrics', 'date,weight_kg,body_fat_pct\n2031-03-01,70,20\n2031-03-02,,19.5\n2031-03-03,69,')
    expect(res.body.counts).toEqual({ body_metrics: 1, updated: 1, already_in_app: 1 })
    const rows = getDb().prepare("SELECT date, weight_kg, body_fat_pct FROM body_metrics WHERE date LIKE '2031-03-%' ORDER BY date").all()
    expect(rows).toEqual([
      { date: '2031-03-01', weight_kg: 70, body_fat_pct: 20 },
      { date: '2031-03-02', weight_kg: 71, body_fat_pct: 19.5 },
      { date: '2031-03-03', weight_kg: 69, body_fat_pct: null },
    ])
  })

  it('drinks and drink-free days cannot clash', async () => {
    await post('drink_free_days', 'date\n2031-04-01\n2031-04-02')
    const drinks = await post('drinks', 'date,units\n2031-04-01,2.5')
    expect(drinks.body.counts).toMatchObject({ drinks: 1, total_units: 2.5 })
    const free = getDb().prepare("SELECT date FROM habit_logs WHERE habit_key = 'drink_free' AND value = 1 AND date LIKE '2031-04-%'").all()
    expect(free).toEqual([{ date: '2031-04-02' }])
    const again = await post('drink_free_days', 'date\n2031-04-01\n2031-04-02\n2031-04-03')
    expect(again.body.counts).toEqual({ drink_free_days: 1, already_in_app: 1 })
    expect(again.body.warnings[0]).toMatch(/^1 day\(s\) skipped, drinks are logged on them \(2031-04-01\)/)
  })

  it('parkruns: a tourist event counts once', async () => {
    getDb().prepare("INSERT INTO goal_entries (date, year, goal_key, value, note) VALUES ('2031-05-01', 2031, 'tourist_parkrun', 1, 'parkrun | Newport | 26:10')").run()
    const res = await post('parkruns', 'date,type,event,time\n2031-05-01,Tourist,Newport,26:10\n2031-05-08,Tourist,Newport,25:00\n2031-05-15,Tourist,Barry Island,\n2031-05-22,Trelai,Trelai Park,24:00')
    expect(res.body.counts).toEqual({ trelai_parkruns: 1, tourist_parkruns: 1, already_in_app: 1 })
    expect(res.body.warnings).toEqual(['1 repeat tourist visit(s) skipped, each event counts once (Newport on 2031-05-08)'])
  })

  it('books: skips titles already in the app with the same format', async () => {
    getDb().prepare("INSERT INTO books (title, format, status) VALUES ('ZZ Test Kept', 'Book', 'Finished')").run()
    const res = await post('books', 'title,author,finish_date,format\nzz test kept,A,2031-01-01,Book\nZZ Test Kept,A,2031-01-01,Audiobook\nZZ Test New,B,,')
    expect(res.body.counts).toEqual({ books: 1, audiobooks: 1, already_in_app: 1 })
    const row = getDb().prepare("SELECT status, finished_at FROM books WHERE title = 'ZZ Test New'").get()
    expect(row).toEqual({ status: 'Reading', finished_at: null })
  })

  it('rejects unknown kinds, empty text and files with the wrong columns', async () => {
    expect((await post('hellohabit', 'x')).status).toBe(404)
    expect((await post('drinks', '  ')).status).toBe(400)
    const wrong = await post('body_metrics', 'date,type,miles\n2031-01-01,Run,3')
    expect(wrong.status).toBe(400)
    expect(wrong.body.error).toBe('This file needs the columns date, weight_kg or body_fat_pct. Missing: weight_kg or body_fat_pct. Found: date, type, miles.')
    const mixed = await post('drinks', 'date,units\n31/12/2031,1\n12/30/2031,2')
    expect(mixed.status).toBe(400)
    expect(mixed.body.error).toMatch(/mixes day-first/)
  })
})

describe('export and import round trip', () => {
  it('every standard file from the export imports back to the same data', async () => {
    const db = getDb()
    // The app stores km to 3 decimal places; those survive the miles round trip exactly
    db.prepare("INSERT INTO activity_entries (date, type, km, minutes) VALUES ('2031-06-01', 'Run', 8.047, 27.7167), ('2031-06-02', 'Walk', 3.219, 0)").run()
    db.prepare("INSERT INTO drink_entries (date, name, ml, abv, units) VALUES ('2031-06-03', 'Wine', 0, 0, 2.5)").run()
    db.prepare("INSERT INTO habit_logs (date, habit_key, value) VALUES ('2031-06-04', 'drink_free', 1), ('2031-06-05', 'weights_session', 1)").run()
    db.prepare("INSERT INTO body_metrics (date, weight_kg, body_fat_pct) VALUES ('2031-06-06', 62.1, 13.9), ('2031-06-07', 63, NULL)").run()
    db.prepare("INSERT INTO goal_entries (date, year, goal_key, value, note) VALUES ('2031-06-07', 2031, 'tourist_parkrun', 1, 'import:parkrun | Barry Island | 24:53'), ('2031-06-14', 2031, 'trelai_parkrun', 1, 'parkrun | Trelai Park')").run()
    db.prepare("INSERT INTO workout_sets (date, exercise, kg, reps) VALUES ('2031-06-05', 'Squat', 60, 8), ('2031-06-05', 'Squat', 60, 8), ('2031-06-05', 'BW Dips', NULL, 12)").run()
    db.prepare("INSERT INTO books (title, author, format, status, finished_at) VALUES ('ZZ Test Audio, Vol 1', 'Someone', 'Audiobook', 'Finished', '2031-06-20')").run()

    const snapshot = () => ({
      activities: db.prepare("SELECT date, type, km, minutes FROM activity_entries WHERE date LIKE '2031-%' ORDER BY date, type").all(),
      drinks: db.prepare("SELECT date, units FROM drink_entries WHERE date LIKE '2031-%' ORDER BY date").all(),
      habits: db.prepare("SELECT date, habit_key, value FROM habit_logs WHERE date LIKE '2031-%' ORDER BY date, habit_key").all(),
      metrics: db.prepare("SELECT date, weight_kg, body_fat_pct FROM body_metrics WHERE date LIKE '2031-%' ORDER BY date").all(),
      parkruns: db.prepare("SELECT date, goal_key, replace(note, 'import:', '') AS note FROM goal_entries WHERE date LIKE '2031-%' ORDER BY date").all(),
      sets: db.prepare("SELECT date, exercise, kg, reps FROM workout_sets WHERE date LIKE '2031-%' ORDER BY date, exercise").all(),
      books: db.prepare("SELECT title, author, format, status, finished_at FROM books WHERE title LIKE 'ZZ Test%'").all(),
    })
    const before = snapshot()
    const files = Object.fromEntries(buildExportFiles().map((f) => [f.name, f.data]))
    cleanup()

    const pairs: Array<[string, string]> = [
      ['running_walking', 'running_walking.csv'],
      ['drinks', 'alcohol_drinks.csv'],
      ['drink_free_days', 'alcohol_drink_free_days.csv'],
      ['weights_sessions', 'weights_sessions.csv'],
      ['body_metrics', 'body_metrics.csv'],
      ['parkruns', 'parkruns.csv'],
      ['workout_sets', 'workout_sets.csv'],
      ['books', 'books.csv'],
    ]
    for (const [kind, name] of pairs) {
      const res = await post(kind, String(files[name]))
      expect([kind, res.status, res.body.warnings]).toEqual([kind, 200, []])
    }
    expect(snapshot()).toEqual(before)
  })
})
