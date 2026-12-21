import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'

afterEach(() => {
  const db = getDb()
  db.prepare("DELETE FROM custom_exercises WHERE name LIKE 'Test %' OR name LIKE 'Renamed %'").run()
  db.prepare("DELETE FROM workout_sets WHERE date LIKE '2031-%'").run()
  db.prepare("DELETE FROM workout_programmes WHERE name LIKE 'Test %'").run()
  db.prepare("DELETE FROM hidden_exercises WHERE name LIKE 'Test %'").run()
  db.prepare("DELETE FROM exercise_body_parts WHERE name LIKE 'Test %' OR name LIKE 'Renamed %'").run()
})

describe('custom exercises', () => {
  it('creates, lists, rejects duplicates (any case) and deletes', async () => {
    const created = await request(app).post('/api/exercises').send({ name: '  Test  Cable Fly ', sets: 4, reps: 12, kg: 15 })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ name: 'Test Cable Fly', sets: 4, reps: 12, kg: 15 })

    expect((await request(app).post('/api/exercises').send({ name: 'test cable fly' })).status).toBe(409)

    const list = await request(app).get('/api/exercises')
    expect(list.body.exercises.some((e: { name: string }) => e.name === 'Test Cable Fly')).toBe(true)

    expect((await request(app).delete(`/api/exercises/${created.body.id}`)).status).toBe(200)
    expect((await request(app).delete(`/api/exercises/${created.body.id}`)).status).toBe(404)
  })

  it('requires a name and defaults sets/reps', async () => {
    expect((await request(app).post('/api/exercises').send({ name: ' ' })).status).toBe(400)
    const res = await request(app).post('/api/exercises').send({ name: 'Test Plain' })
    expect(res.body).toMatchObject({ sets: 3, reps: 10, kg: null })
  })
})

describe('exercise units', () => {
  it('stores seconds as a unit and defaults to reps', async () => {
    const res = await request(app).post('/api/exercises').send({ name: 'Test Hang', reps: 30, unit: 'seconds' })
    expect(res.body).toMatchObject({ reps: 30, unit: 'seconds' })
    const plain = await request(app).post('/api/exercises').send({ name: 'Test Plain2' })
    expect(plain.body.unit).toBe('reps')
  })
})

describe('PUT /api/exercises/edit', () => {
  it('renames an exercise everywhere and can switch it to seconds', async () => {
    const db = getDb()
    db.prepare("INSERT INTO workout_sets (date, exercise, reps) VALUES ('2031-05-01', 'Test SS Hang', 30)").run()
    db.prepare("INSERT INTO workout_sets (date, exercise, reps, superset_with) VALUES ('2031-05-02', 'Test Row', 10, 'Test SS Hang')").run()
    const days = JSON.stringify([{ name: 'Day 1', exercises: ['Test SS Hang', 'Test Row'] }])
    db.prepare("INSERT INTO workout_programmes (name, days) VALUES ('Test prog', ?)").run(days)

    // A built-in or history-only name has no custom row yet: editing creates one
    const res = await request(app).put('/api/exercises/edit')
      .send({ name: 'Test SS Hang', new_name: 'Test Dead Hang', reps: 45, unit: 'seconds', builtin: true })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ name: 'Test Dead Hang', reps: 45, unit: 'seconds' })

    expect(db.prepare("SELECT exercise FROM workout_sets WHERE date = '2031-05-01'").get()).toEqual({ exercise: 'Test Dead Hang' })
    expect(db.prepare("SELECT superset_with FROM workout_sets WHERE date = '2031-05-02'").get()).toEqual({ superset_with: 'Test Dead Hang' })
    const prog = db.prepare("SELECT days FROM workout_programmes WHERE name = 'Test prog'").get() as { days: string }
    expect(JSON.parse(prog.days)[0].exercises).toEqual(['Test Dead Hang', 'Test Row'])

    const list = await request(app).get('/api/exercises')
    expect(list.body.hidden).toContain('Test SS Hang')
    expect(list.body.exercises.some((e: { name: string }) => e.name === 'Test Dead Hang')).toBe(true)
  })

  it('edits a custom exercise in place without hiding anything', async () => {
    const created = await request(app).post('/api/exercises').send({ name: 'Test Curl', reps: 10 })
    const res = await request(app).put('/api/exercises/edit').send({ name: 'Test Curl', new_name: 'Renamed Curl', unit: 'seconds' })
    expect(res.body).toMatchObject({ id: created.body.id, name: 'Renamed Curl', reps: 10, unit: 'seconds' })
    const list = await request(app).get('/api/exercises')
    expect(list.body.hidden).not.toContain('Test Curl')
  })

  it('refuses a name already used, in any case', async () => {
    await request(app).post('/api/exercises').send({ name: 'Test One' })
    await request(app).post('/api/exercises').send({ name: 'Test Two' })
    expect((await request(app).put('/api/exercises/edit').send({ name: 'Test One', new_name: 'test two' })).status).toBe(409)
    getDb().prepare("INSERT INTO workout_sets (date, exercise, reps) VALUES ('2031-05-03', 'Test Logged', 5)").run()
    expect((await request(app).put('/api/exercises/edit').send({ name: 'Test One', new_name: 'Test Logged' })).status).toBe(409)
  })

  it('allows changing only the case of a name', async () => {
    await request(app).post('/api/exercises').send({ name: 'Test case' })
    const res = await request(app).put('/api/exercises/edit').send({ name: 'Test case', new_name: 'Test Case' })
    expect(res.status).toBe(200)
    expect(res.body.name).toBe('Test Case')
  })
})

describe('GET /api/exercises/used', () => {
  it('lists logged, superset and programme exercise names with their latest set', async () => {
    const db = getDb()
    db.prepare("INSERT INTO workout_sets (date, exercise, kg, reps) VALUES ('2031-06-01', 'Test Logged A', 20, 8), ('2031-06-02', 'Test Logged A', 25, 6)").run()
    db.prepare("INSERT INTO workout_sets (date, exercise, reps, superset_with) VALUES ('2031-06-03', 'Test Logged B', 10, 'Test Partner')").run()
    db.prepare("INSERT INTO workout_programmes (name, days) VALUES ('Test prog', ?)").run(JSON.stringify([{ name: 'D', exercises: ['Test Slotted', '', 'Test Logged A'] }]))
    const res = await request(app).get('/api/exercises/used')
    const byName = Object.fromEntries(res.body.exercises.map((e: { name: string }) => [e.name, e]))
    expect(byName['Test Logged A']).toMatchObject({ count: 2, last_date: '2031-06-02', last_kg: 25, last_reps: 6 })
    expect(byName['Test Partner']).toBeDefined()
    expect(byName['Test Slotted']).toBeDefined()
    expect(byName['']).toBeUndefined()
  })
})

describe('exercise body parts', () => {
  it('saves chosen muscle groups, drops unknown ones, and keeps them through a rename', async () => {
    await request(app).put('/api/exercises/edit').send({ name: 'Test Pull', body_parts: ['Biceps', 'Back', 'Nonsense'] })
    let list = await request(app).get('/api/exercises')
    expect(list.body.body_parts['Test Pull']).toEqual(['Back', 'Biceps'])

    // Renaming without sending muscle groups carries them over
    await request(app).put('/api/exercises/edit').send({ name: 'Test Pull', new_name: 'Renamed Pull' })
    list = await request(app).get('/api/exercises')
    expect(list.body.body_parts['Test Pull']).toBeUndefined()
    expect(list.body.body_parts['Renamed Pull']).toEqual(['Back', 'Biceps'])

    // An empty list is saved as "none", different from never having chosen
    await request(app).put('/api/exercises/edit').send({ name: 'Renamed Pull', body_parts: [] })
    list = await request(app).get('/api/exercises')
    expect(list.body.body_parts['Renamed Pull']).toEqual([])
  })
})
