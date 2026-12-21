import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

const Y = 2037

function clean() {
  const db = getDb()
  for (const t of ['activity_entries', 'workout_sets', 'habit_logs', 'drink_entries', 'food_entries', 'body_metrics', 'goal_entries']) {
    db.prepare(`DELETE FROM ${t} WHERE date LIKE '203_-%'`).run()
  }
  db.prepare("DELETE FROM books WHERE title LIKE 'ZZ Test%'").run()
  db.prepare('DELETE FROM year_reviews WHERE year BETWEEN 2036 AND 2038').run()
}
beforeEach(clean)
afterAll(clean)

describe('GET /api/review/summary', () => {
  it('works out your year from what you logged, and compares with the year before', async () => {
    const db = getDb()
    db.prepare(`INSERT INTO activity_entries (date, type, km, minutes) VALUES
      ('${Y}-02-01', 'Run', 8.04672, 40), ('${Y}-02-03', 'Run', 5.0, 25), ('${Y}-03-05', 'Walk', 16.09344, 200),
      ('${Y - 1}-05-01', 'Run', 3.218688, 20)`).run()
    db.prepare(`INSERT INTO workout_sets (date, exercise, kg, reps) VALUES
      ('${Y}-02-02', 'Squat', 60, 8), ('${Y}-02-02', 'Squat', 70, 5), ('${Y}-02-02', 'BW Dips', NULL, 12), ('${Y}-04-01', 'Squat', 65, 6)`).run()
    db.prepare(`INSERT INTO habit_logs (date, habit_key, value) VALUES
      ('${Y}-02-02', 'weights_session', 1), ('${Y}-04-01', 'weights_session', 1),
      ('${Y}-01-10', 'pressups', 50), ('${Y}-01-11', 'pressups', 30),
      ('${Y}-01-10', 'water_ml', 2500), ('${Y}-01-11', 'water_ml', 1500),
      ('${Y}-06-01', 'drink_free', 1), ('${Y}-06-02', 'drink_free', 1), ('${Y}-06-03', 'drink_free', 1), ('${Y}-06-10', 'drink_free', 1),
      ('${Y}-07-04', 'alcohol_units', 3)`).run()
    db.prepare(`INSERT INTO drink_entries (date, name, units) VALUES ('${Y}-03-01', 'Wine', 2), ('${Y}-03-02', 'Wine', 2.5), ('${Y}-05-01', 'Beer', 3)`).run()
    db.prepare(`INSERT INTO food_entries (date, name, kcal, protein_g) VALUES
      ('${Y}-01-01', 'Toast', 200, 8), ('${Y}-01-01', 'Eggs', 300, 20), ('${Y}-01-02', 'Toast', 400, 12)`).run()
    db.prepare(`INSERT INTO books (title, author, format, status, finished_at) VALUES
      ('ZZ Test One', 'A', 'Book', 'Finished', '${Y}-03-01'), ('ZZ Test Two', 'B', 'Audiobook', 'Finished', '${Y}-04-01'), ('ZZ Test Old', 'C', 'Book', 'Finished', '${Y - 1}-04-01')`).run()
    db.prepare(`INSERT INTO goal_entries (date, year, goal_key, value, note) VALUES
      ('${Y}-03-07', ${Y}, 'trelai_parkrun', 1, 'parkrun | Trelai Park | 26:30'),
      ('${Y}-03-14', ${Y}, 'tourist_parkrun', 1, 'parkrun | Barry Island | 24:53')`).run()
    db.prepare(`INSERT INTO body_metrics (date, weight_kg, body_fat_pct) VALUES ('${Y}-01-05', 70, 20), ('${Y}-12-01', 66.5, 17.5)`).run()

    const res = await request(app).get(`/api/review/summary?year=${Y}`)
    expect(res.status).toBe(200)
    const b = res.body

    expect(b.movement).toMatchObject({ runs: 2, walks: 1, miles_run: 8.1, miles_walked: 10, miles_total: 18.1, active_days: 5, longest_run_miles: 5 })
    expect(b.movement.best_month).toEqual({ month: `${Y}-03`, miles: 10 })
    expect(b.movement.fastest_5k).toEqual({ date: `${Y}-02-03`, seconds: 1500 })

    expect(b.weights).toMatchObject({ sessions: 2, sets: 4, volume_kg: 60 * 8 + 70 * 5 + 65 * 6 })
    expect(b.weights.top_exercises[0]).toEqual({ exercise: 'Squat', sets: 3 })
    expect(b.weights.heaviest).toMatchObject({ exercise: 'Squat', kg: 70, reps: 5 })

    expect(b.habits).toMatchObject({ pressups_total: 80, pressups_days: 2, water_litres: 4, water_days: 2 })
    expect(b.alcohol).toMatchObject({ units: 10.5, drinks: 3, drink_free_days: 4, longest_drink_free_streak: 3 })
    expect(b.alcohol.units_by_month[2]).toBe(4.5)
    expect(b.alcohol.units_by_month[6]).toBe(3)

    expect(b.food).toMatchObject({ days_logged: 2, avg_kcal: 450, avg_protein: 20 })
    expect(b.food.top_foods[0]).toEqual({ name: 'Toast', times: 2 })

    expect(b.books.finished).toBe(2)
    expect(b.books.audiobooks).toBe(1)
    expect(b.parkruns).toMatchObject({ trelai: 1, tourist: 1, events: ['Barry Island'] })
    expect(b.parkruns.fastest).toMatchObject({ time: '24:53', event: 'Barry Island' })
    expect(b.body).toEqual({ weight_start: 70, weight_end: 66.5, body_fat_start: 20, body_fat_end: 17.5 })

    expect(b.previous).toMatchObject({ year: Y - 1, miles_total: 2, books: 1, active_days: 1 })
  })

  it('has no comparison when the year before is empty, and rejects a bad year', async () => {
    const res = await request(app).get(`/api/review/summary?year=${Y}`)
    expect(res.body.previous).toBeNull()
    expect(res.body.movement.active_days).toBe(0)
    expect((await request(app).get('/api/review/summary?year=abc')).status).toBe(400)
  })
})

describe('other services', () => {
  it('lists the services and their fields', async () => {
    const res = await request(app).get('/api/review/services')
    expect(res.body.services.map((s: { key: string }) => s.key)).toEqual(['spotify', 'strava', 'duolingo', 'other'])
  })

  it('saves typed-in numbers per year, cleaning them, and removes them when emptied', async () => {
    const save = await request(app).put(`/api/review/external/spotify?year=${Y}`).send({
      values: { minutes_listened: '40,246', top_genre: '  Alternative  Hip Hop ', top_artists: 'Macklemore\nEminem\n\n', top_songs: ['I Had Some Help'], nonsense: 1 },
    })
    expect(save.status).toBe(200)
    expect(save.body.values).toEqual({ minutes_listened: 40246, top_genre: 'Alternative Hip Hop', top_artists: ['Macklemore', 'Eminem'], top_songs: ['I Had Some Help'] })

    await request(app).put(`/api/review/external/duolingo?year=${Y - 1}`).send({ values: { longest_streak: 400 } })
    const got = await request(app).get(`/api/review/external?year=${Y}`)
    expect(got.body.services.spotify.values.minutes_listened).toBe(40246)
    expect(got.body.services.strava).toBeNull()
    expect(got.body.previous.duolingo.values.longest_streak).toBe(400)

    const cleared = await request(app).put(`/api/review/external/spotify?year=${Y}`).send({ values: {} })
    expect(cleared.status).toBe(200)
    expect((await request(app).get(`/api/review/external?year=${Y}`)).body.services.spotify).toBeNull()
  })

  it('rejects bad input', async () => {
    const put = (service: string, year: number | string, values: unknown) => request(app).put(`/api/review/external/${service}?year=${year}`).send({ values })
    expect((await put('tiktok', Y, {})).status).toBe(400)
    expect((await put('spotify', 'x', {})).status).toBe(400)
    expect((await put('spotify', Y, { minutes_listened: 'lots' })).status).toBe(400)
    expect((await put('spotify', Y, { minutes_listened: -5 })).status).toBe(400)
    expect((await put('spotify', Y, { top_artists: ['a', 'b', 'c', 'd', 'e', 'f'] })).status).toBe(400)
    expect((await request(app).put(`/api/review/external/spotify?year=${Y}`).send({ values: 'no' })).status).toBe(400)
  })
})
