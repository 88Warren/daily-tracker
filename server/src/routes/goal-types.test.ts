import request from 'supertest'
import app from '../index'
import { getDb } from '../db/database'
import { goalIsDueOn, runReminders } from '../utils/reminders'
import type { PushPayload } from '../utils/reminders'

const make = (body: Record<string, unknown>) => request(app).post('/api/custom-goals').send(body)
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM custom_goals').run()
  db.prepare("DELETE FROM body_metrics WHERE date LIKE '2036-%'").run()
  db.prepare("DELETE FROM reminder_log WHERE date LIKE '2036-%'").run()
})

describe('quit goals', () => {
  it('count the days since you stopped and keep the longest run when reset', async () => {
    const made = await make({ input_type: 'quit', label: 'Quit smoking', target: 30, quit_since: '2026-01-01' })
    expect(made.status).toBe(201)
    expect(made.body).toMatchObject({ period: 'day', rollup: 0 })
    const list = await request(app).get('/api/custom-goals?date=2026-01-11')
    expect(list.body.goals[0]).toMatchObject({ quit_days: 10, best_days: 10, current: 10 })
    const reset = await request(app).post(`/api/custom-goals/${made.body.id}/reset`)
    expect(reset.status).toBe(200)
    expect(reset.body.quit_since).toBe(today())
    expect(reset.body.best_days).toBeGreaterThanOrEqual(10)
  })

  it('start today when no date is given, and cannot be logged like a counter', async () => {
    const made = await make({ input_type: 'quit', label: 'Quit sugar', target: 14 })
    expect(made.body.quit_since).toBe(today())
    const log = await request(app).post(`/api/custom-goals/${made.body.id}/log`).send({ value: 1 })
    expect(log.status).toBe(400)
  })

  it('only quit goals can be reset', async () => {
    const made = await make({ period: 'day', label: 'Pages', target: 5 })
    expect((await request(app).post(`/api/custom-goals/${made.body.id}/reset`)).status).toBe(400)
  })
})

describe('mood goals', () => {
  it('take a whole number from 1 to 5, and 0 to clear', async () => {
    const made = await make({ input_type: 'mood', label: 'Mood' })
    expect(made.status).toBe(201)
    const id = made.body.id
    expect((await request(app).post(`/api/custom-goals/${id}/log`).send({ value: 4 })).status).toBe(200)
    expect((await request(app).post(`/api/custom-goals/${id}/log`).send({ value: 6 })).status).toBe(400)
    expect((await request(app).post(`/api/custom-goals/${id}/log`).send({ value: 2.5 })).status).toBe(400)
    const list = await request(app).get('/api/custom-goals')
    expect(list.body.goals[0].today_value).toBe(4)
    expect((await request(app).post(`/api/custom-goals/${id}/log`).send({ value: 0 })).status).toBe(200)
  })
})

describe('body weight goals', () => {
  it('start from the latest weight and follow the body metrics', async () => {
    await request(app).post('/api/metrics').send({ date: '2036-01-01', weight_kg: 90 })
    const made = await make({ input_type: 'weight', label: 'Lose weight', target: 80, direction: 'below' })
    expect(made.status).toBe(201)
    expect(made.body.start_value).toBe(90)
    await request(app).post('/api/metrics').send({ date: '2036-02-01', weight_kg: 86 })
    const list = await request(app).get('/api/custom-goals?date=2036-02-02')
    expect(list.body.goals[0]).toMatchObject({ latest_weight: 86, current: 86, start_value: 90 })
    expect((await request(app).post(`/api/custom-goals/${made.body.id}/log`).send({ value: 80 })).status).toBe(400)
  })

  it('are left out of the History goal cards, with quit goals', async () => {
    await make({ input_type: 'weight', label: 'Weight', target: 80 })
    await make({ input_type: 'quit', label: 'Quit', target: 10 })
    await make({ input_type: 'mood', label: 'Mood' })
    const res = await request(app).get('/api/custom-goals/history?start=2026-01-01&end=2026-12-31')
    expect(res.body.goals.map((g: { label: string }) => g.label)).toEqual(['Mood'])
  })
})

describe('goals to stay under', () => {
  it('keep their direction', async () => {
    const made = await make({ period: 'day', label: 'Coffee', target: 2, direction: 'below' })
    expect(made.body.direction).toBe('below')
  })
})

describe('goal rules', () => {
  it('let counter, yes/no and amount goals swap, but not become quit, mood or weight goals', async () => {
    const made = await make({ period: 'day', label: 'Pages', target: 5 })
    expect((await request(app).put(`/api/custom-goals/${made.body.id}`).send({ input_type: 'toggle' })).status).toBe(200)
    expect((await request(app).put(`/api/custom-goals/${made.body.id}`).send({ input_type: 'quit' })).status).toBe(400)
    const quit = await make({ input_type: 'quit', label: 'Quit', target: 5 })
    expect((await request(app).put(`/api/custom-goals/${quit.body.id}`).send({ input_type: 'counter' })).status).toBe(400)
  })

  it('check reminders against the period', async () => {
    expect((await make({ period: 'day', label: 'A', target: 1, remind_time: '18:30', remind_days: '1,3,5' })).status).toBe(201)
    expect((await make({ period: 'day', label: 'B', target: 1, remind_time: '18:30', remind_days: '9' })).status).toBe(400)
    expect((await make({ period: 'month', label: 'C', target: 1, remind_time: '09:00', remind_days: '15' })).status).toBe(201)
    expect((await make({ period: 'month', label: 'D', target: 1, remind_time: '09:00', remind_days: '31' })).status).toBe(400)
    expect((await make({ period: 'day', label: 'E', target: 1, remind_time: '25:00' })).status).toBe(400)
    expect((await make({ period: 'day', label: 'F', target: 1, remind_days: '1' })).status).toBe(400)
  })
})

describe('goal reminders', () => {
  const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00Z`) // January: London time equals UTC
  function recorder() {
    const sent: PushPayload[] = []
    return { sent, send: async (p: PushPayload) => { sent.push(p); return 1 } }
  }

  it('know which days they fall on', () => {
    // 2036-01-14 is a Monday, 2036-01-15 a Tuesday
    expect(goalIsDueOn({ period: 'day', remind_days: null }, '2036-01-14')).toBe(true)
    expect(goalIsDueOn({ period: 'day', remind_days: '1,3' }, '2036-01-14')).toBe(true)
    expect(goalIsDueOn({ period: 'day', remind_days: '1,3' }, '2036-01-15')).toBe(false)
    expect(goalIsDueOn({ period: 'week', remind_days: null }, '2036-01-13')).toBe(true) // a Sunday
    expect(goalIsDueOn({ period: 'month', remind_days: '15' }, '2036-01-15')).toBe(true)
    expect(goalIsDueOn({ period: 'month', remind_days: '15' }, '2036-01-16')).toBe(false)
  })

  it('are sent once at their time, unless the goal is already met', async () => {
    const id = (await make({ period: 'day', label: 'Stretch', target: 1, input_type: 'toggle', remind_time: '18:30' })).body.id
    const r = recorder()
    expect(await runReminders(at('2036-01-15', '18:00'), r.send, { builtins: false })).toBeNull()
    expect(await runReminders(at('2036-01-15', '18:31'), r.send, { builtins: false })).toBe(`goal:${id}`)
    expect(r.sent[0]).toMatchObject({ title: 'Stretch', url: '/' })
    expect(await runReminders(at('2036-01-15', '18:32'), r.send, { builtins: false })).toBeNull() // already sent today
    expect(r.sent).toHaveLength(1)

    // Met goals are skipped
    await request(app).post(`/api/custom-goals/${id}/log`).send({ date: '2036-01-16', value: 1 })
    expect(await runReminders(at('2036-01-16', '18:31'), r.send, { builtins: false })).toBeNull()
  })

  it('leave out the built-in reminders for a new account', async () => {
    const r = recorder()
    expect(await runReminders(at('2036-01-15', '17:31'), r.send, { builtins: false })).toBeNull() // food is due at 17:30 for the original account
    expect(r.sent).toHaveLength(0)
  })

  it('remind about a mood only until it is logged', async () => {
    const id = (await make({ input_type: 'mood', label: 'Mood', remind_time: '20:00' })).body.id
    await request(app).post(`/api/custom-goals/${id}/log`).send({ date: '2036-01-17', value: 4 })
    const r = recorder()
    expect(await runReminders(at('2036-01-17', '20:01'), r.send, { builtins: false })).toBeNull()
    expect(await runReminders(at('2036-01-18', '20:01'), r.send, { builtins: false })).toBe(`goal:${id}`)
  })
})

describe('breaking a goal down into shorter ones', () => {
  it('fills a weekly goal in from a daily goal', async () => {
    const daily = (await make({ period: 'day', label: 'Run (daily)', target: 2, rollup: false })).body
    const weekly = await make({ period: 'week', label: 'Run', target: 10, fed_by_id: daily.id })
    expect(weekly.status).toBe(201)
    await request(app).post(`/api/custom-goals/${daily.id}/log`).send({ date: '2026-06-15', value: 3 }) // Monday
    await request(app).post(`/api/custom-goals/${daily.id}/log`).send({ date: '2026-06-17', value: 4 })
    await request(app).post(`/api/custom-goals/${daily.id}/log`).send({ date: '2026-06-22', value: 9 }) // next week
    const list = await request(app).get('/api/custom-goals?date=2026-06-18')
    const w = list.body.goals.find((g: { id: number }) => g.id === weekly.body.id)
    expect(w).toMatchObject({ current: 7, fed_by_label: 'Run (daily)' })
  })

  it('chains a monthly goal through a weekly goal to a daily goal', async () => {
    const daily = (await make({ period: 'day', label: 'D', target: 1, rollup: false })).body
    const weekly = (await make({ period: 'week', label: 'W', target: 5, fed_by_id: daily.id })).body
    const monthly = (await make({ period: 'month', label: 'M', target: 20, fed_by_id: weekly.id })).body
    await request(app).post(`/api/custom-goals/${daily.id}/log`).send({ date: '2026-06-02', value: 2 })
    await request(app).post(`/api/custom-goals/${daily.id}/log`).send({ date: '2026-06-20', value: 5 })
    const list = await request(app).get('/api/custom-goals?date=2026-06-25')
    expect(list.body.goals.find((g: { id: number }) => g.id === monthly.id).current).toBe(7)
  })

  it('refuses a feeder with the same or a longer period, or one that is not an amount goal', async () => {
    const weekly = (await make({ period: 'week', label: 'W', target: 5 })).body
    const mood = (await make({ input_type: 'mood', label: 'Mood' })).body
    expect((await make({ period: 'week', label: 'X', target: 1, fed_by_id: weekly.id })).status).toBe(400)
    expect((await make({ period: 'month', label: 'Y', target: 1, fed_by_id: mood.id })).status).toBe(400)
    expect((await make({ period: 'month', label: 'Z', target: 1, fed_by_id: weekly.id })).status).toBe(201)
  })

  it('leaves a goal that is filled in by another out of History, since its data shows on the shorter goal', async () => {
    const daily = (await make({ period: 'day', label: 'D', target: 1, rollup: false })).body
    await make({ period: 'week', label: 'W', target: 5, fed_by_id: daily.id })
    const res = await request(app).get('/api/custom-goals/history?start=2026-01-01&end=2026-12-31')
    expect(res.body.goals.map((g: { label: string }) => g.label)).toEqual(['D'])
  })
})
