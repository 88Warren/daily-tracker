import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { parseDrinkaware, parseHelloHabit, parseBooks, parseBooksCsv, parseParkrun } from '../utils/importParsers'
import { parseWorkoutTable } from '../utils/importWorkouts'

const HELLO = `Date,Protein 140g,Walking (miles),Lift Weights,Calories 2400,Run (miles),Fasting 16:8
08/12/2031,1,,,1,,
07/12/2031,1,2,1,1,3,
06/12/2031,,,,,,`

const DRINK = `AggregateId,UserId,Version,Units,Drinks,SummaryDate,DrinkFreeDay
a,u,1,0,0,12/10/31 0:00,TRUE
b,u,1,1.625,1,12/8/31 0:00,FALSE
c,u,1,0,0,12/7/31 0:00,TRUE`

const BOOKS = `Audiobooks 2031
1. Jan: Sapiens: A brief history of Humankind by Yuval Noah Harari
2. Sept: Mythos by Stephen Fry
3. Oct:
Books 2032
1. July: Some Book by Someone`

afterEach(() => {
  const db = getDb()
  db.prepare("DELETE FROM activity_entries WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM drink_entries WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM habit_logs WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM books WHERE finished_at LIKE '2031-%' OR finished_at LIKE '2032-%'").run()
})

describe('parsers', () => {
  it('Hello Habit: day-first dates, miles to km, lift flag', () => {
    const { data, warnings } = parseHelloHabit(HELLO)
    expect(warnings).toEqual([])
    expect(data.activities).toEqual([
      { date: '2031-12-07', type: 'Walk', km: 3.219 },
      { date: '2031-12-07', type: 'Run', km: 4.828 },
    ])
    expect(data.weightsDays).toEqual(['2031-12-07'])
  })

  it('Hello Habit: day-first dates with two-digit years are read too', () => {
    const { data } = parseHelloHabit('Date,Walking (miles)\n08/12/31,2\n9.12.2031,1')
    expect(data.activities.map((a) => a.date)).toEqual(['2031-12-08', '2031-12-09'])
  })

  it('Drinkaware: month-first 2-digit-year dates', () => {
    const { data } = parseDrinkaware(DRINK)
    expect(data.units).toEqual([{ date: '2031-12-08', units: 1.625 }])
    expect(data.drinkFreeDays).toEqual(['2031-12-10', '2031-12-07'])
  })

  it('Books with only a year heading (no months) are dated 1 January of that year', () => {
    const { records, warnings } = parseBooks(
      '2019\nChimp Paradox by Steve Peters\n16th Seduction by James Patterson\n2. Some Title',
    )
    expect(warnings).toEqual([])
    expect(records.map((b) => [b.title, b.author, b.format, b.finished_at])).toEqual([
      ['Chimp Paradox', 'Steve Peters', 'Book', '2019-01-01'],
      ['16th Seduction', 'James Patterson', 'Book', '2019-01-01'],
      ['Some Title', null, 'Book', '2019-01-01'],
    ])
  })

  it('Books: headings give format and year, last " by " splits the author, blanks are skipped', () => {
    const { records, warnings } = parseBooks(BOOKS)
    expect(records.map((b) => [b.title, b.author, b.format, b.finished_at])).toEqual([
      ['Sapiens: A brief history of Humankind', 'Yuval Noah Harari', 'Audiobook', '2031-01-01'],
      ['Mythos', 'Stephen Fry', 'Audiobook', '2031-09-01'],
      ['Some Book', 'Someone', 'Book', '2032-07-01'],
    ])
    expect(warnings.some((w) => w.includes('No title'))).toBe(true)
  })
})

describe('POST /api/import', () => {
  it('dry run writes nothing; import writes; re-import does not duplicate', async () => {
    const db = getDb()
    const count = () => (db.prepare("SELECT COUNT(*) AS n FROM activity_entries WHERE date LIKE '2031-%'").get() as { n: number }).n

    const dry = await request(app).post('/api/import/hellohabit').send({ text: HELLO, dryRun: true })
    expect(dry.body.counts).toEqual({ walks: 1, runs: 1, weights_sessions: 1 })
    expect(count()).toBe(0)

    await request(app).post('/api/import/hellohabit').send({ text: HELLO })
    await request(app).post('/api/import/hellohabit').send({ text: HELLO })
    expect(count()).toBe(2)
    const habit = db.prepare("SELECT value FROM habit_logs WHERE date = '2031-12-07' AND habit_key = 'weights_session'").get() as { value: number }
    expect(habit.value).toBe(1)
  })

  it('drinkaware: units and drink-free days, idempotent', async () => {
    const db = getDb()
    await request(app).post('/api/import/drinkaware').send({ text: DRINK })
    await request(app).post('/api/import/drinkaware').send({ text: DRINK })
    const drinks = db.prepare("SELECT units FROM drink_entries WHERE date LIKE '2031-%'").all() as Array<{ units: number }>
    expect(drinks).toEqual([{ units: 1.625 }])
    const free = db.prepare("SELECT COUNT(*) AS n FROM habit_logs WHERE habit_key = 'drink_free' AND value = 1 AND date LIKE '2031-%'").get() as { n: number }
    expect(free.n).toBe(2)
  })

  it('books: skips ones already in the app', async () => {
    await request(app).post('/api/import/books').send({ text: BOOKS })
    const again = await request(app).post('/api/import/books').send({ text: BOOKS, dryRun: true })
    expect(again.body.counts).toEqual({ books: 0, audiobooks: 0, already_in_app: 3 })
  })

  it('rejects unknown sources and empty text', async () => {
    expect((await request(app).post('/api/import/nope').send({ text: 'x' })).status).toBe(404)
    expect((await request(app).post('/api/import/books').send({ text: ' ' })).status).toBe(400)
  })
})

describe('parkrun parser', () => {
  it('reads Excel serial and text dates, converts the time fraction, splits Trelai from tourist', () => {
    const { results, warnings } = parseParkrun([
      ['Event', 'Date', 'Run number', 'Pos', 'Time', 'Age Grade', 'PB?'],
      ['Cosmeston Lakes', '44136', '6', '96', '1.08125', '0.57'],
      ['Trelai Park', '28/11/2026', '270', '26', '1.2562500000000001', '0.50'],
      ['Trelai Park', 'oops', '1', '1', '1', '1'],
      ['Cosmeston Lakes', '01/01/2021', '7', '1', '1.05', '0.5'],
      ['Trelai Park', '05/12/2026', '271', '9', '1.2', '0.5'],
    ])
    expect(warnings).toEqual(['1 row(s) skipped: unreadable date', '1 repeat visit(s) to non-Trelai events not logged'])
    expect(results).toEqual([
      { date: '2020-11-01', event: 'Cosmeston Lakes', run: '6', time: '25:57', key: 'tourist_parkrun' },
      { date: '2026-11-28', event: 'Trelai Park', run: '270', time: '30:09', key: 'trelai_parkrun' },
      { date: '2026-12-05', event: 'Trelai Park', run: '271', time: '28:48', key: 'trelai_parkrun' },
    ])
  })
})

describe('books CSV', () => {
  const csv = '\uFEFFYear,Month,Title,Author\n2019,Jul,Chimp Paradox,Steve Peters\n2020,Apr,Great Gatsby,F. Scott Fizgerald\n' +
    '2022,Oct,"Beginning node.js, express MongoDB development",Lim Greg\n2023,Sept,Odd month,Someone\n2023,Xyz,Bad month,Someone\n' +
    '2023,Jan,Same,A\n2023,Feb,same,A\n'

  it('reads Year,Month,Title,Author rows with the format taken from the file, flagging bad months and repeats', () => {
    const { records, warnings } = parseBooksCsv(csv, 'Audiobook')
    expect(records.slice(0, 4).map((b) => [b.title, b.author, b.format, b.finished_at])).toEqual([
      ['Chimp Paradox', 'Steve Peters', 'Audiobook', '2019-07-01'],
      ['Great Gatsby', 'F. Scott Fizgerald', 'Audiobook', '2020-04-01'],
      ['Beginning node.js, express MongoDB development', 'Lim Greg', 'Audiobook', '2022-10-01'],
      ['Odd month', 'Someone', 'Audiobook', '2023-09-01'],
    ])
    expect(warnings.some((w) => w.includes('unknown month "Xyz"'))).toBe(true)
    expect(warnings.some((w) => w.includes('listed more than once'))).toBe(true)
  })

  it('is picked up by the importer from the header row and the format field', async () => {
    const res = await request(app).post('/api/import/books').send({ text: csv, format: 'Book', dryRun: true })
    expect(res.body.counts.books).toBe(6)
    expect(res.body.counts.audiobooks).toBe(0)
  })
})

describe('workout table parser', () => {
  const T = (...cells: string[]) => cells.join('\t')
  const table = [
    T('', 'Exercise A', 'Exercise B', 'Reps', 'Starting weight', '17.08', '24.08', '31.08', '7.09'),
    T('Leg Day 1', 'Front Squat', 'Sissy Squat', '4 x 8/10', 'A - 40 B - NK', '30 35 40 42.5', 'B 20 x 3', '', '-'),
    T('', 'Leg Extension', '', '4 x 12/15', 'Double 39 single 18', 'D and S done', '39', '', '3941.3'),
    T('', '', '', '', '', '', '18', '', '1819.3'),
    T('', 'BW Dips', '', '4 x failure', '8/10 reps', '6654', '', '', ''),
    T('', '', '', '', '', 'Remaining reps ass 9kg', '', '', ''),
    T('', 'Romanian DL', '', '4 x 8', 'BB 80', '22.5', '', '', ''),
  ].join('\n')

  it('reads per-set weights, A/B variants, x repeats, single weight for all sets, done, and reps runs', () => {
    const { sets, warnings } = parseWorkoutTable(table, 2026)
    const of = (date: string, ex: string, single = false) =>
      sets.filter((s) => s.date === date && s.exercise === ex && s.single_leg === single)

    expect(of('2026-08-17', 'Front Squat').map((s) => s.kg)).toEqual([30, 35, 40, 42.5])
    expect(of('2026-08-17', 'Front Squat').every((s) => s.reps === 8)).toBe(true)
    expect(of('2026-08-24', 'Sissy Squat').map((s) => s.kg)).toEqual([20, 20, 20])
    // D and S done uses the starting double/single weights; single leg is flagged
    expect(of('2026-08-17', 'Leg Extension').map((s) => s.kg)).toEqual([39, 39, 39, 39])
    expect(of('2026-08-17', 'Leg Extension', true).map((s) => s.kg)).toEqual([18, 18, 18, 18])
    // second row under a double/single exercise is the single-leg set
    expect(of('2026-08-24', 'Leg Extension', true).map((s) => s.kg)).toEqual([18, 18, 18, 18])
    // failure exercise: digits are reps per set, note rows under it are ignored
    expect(of('2026-08-17', 'BW Dips').map((s) => [s.kg, s.reps])).toEqual([[null, 6], [null, 6], [null, 5], [null, 4]])
    // one weight = all target sets
    expect(of('2026-08-17', 'Romanian DL').map((s) => s.kg)).toEqual([22.5, 22.5, 22.5, 22.5])
    // numbers run together are reported, not guessed
    expect(warnings.filter((w) => w.includes('run together'))).toHaveLength(2)
  })

  it('needs the header row and dates', () => {
    expect(parseWorkoutTable('nope', 2026).warnings[0]).toMatch(/Exercise A/)
  })
})
