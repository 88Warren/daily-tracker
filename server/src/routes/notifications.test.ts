import request from 'supertest'
import webpush from 'web-push'
import app from '../index'
import { getDb } from '../db/database'

jest.mock('web-push', () => ({
  __esModule: true,
  default: { setVapidDetails: jest.fn(), sendNotification: jest.fn() },
}))

const send = webpush.sendNotification as jest.Mock
const sub = { endpoint: 'https://push.example.com/test-device', keys: { p256dh: 'p', auth: 'a' } }

beforeEach(() => {
  process.env.VAPID_PUBLIC_KEY = 'test-public'
  process.env.VAPID_PRIVATE_KEY = 'test-private'
  send.mockReset()
})

afterEach(() => {
  const db = getDb()
  db.prepare('DELETE FROM push_subscriptions').run()
  db.prepare('DELETE FROM reminder_prefs').run()
  db.prepare("DELETE FROM app_settings WHERE key = 'timezone'").run()
})

afterAll(() => {
  delete process.env.VAPID_PUBLIC_KEY
  delete process.env.VAPID_PRIVATE_KEY
})

describe('notification settings', () => {
  it('lists the five reminders with their default times, and shares only the public key', async () => {
    const res = await request(app).get('/api/notifications')
    expect(res.body.configured).toBe(true)
    expect(res.body.public_key).toBe('test-public')
    expect(JSON.stringify(res.body)).not.toContain('test-private')
    expect(res.body.reminders.map((r: { kind: string; time: string; enabled: boolean }) => [r.kind, r.time, r.enabled])).toEqual([
      ['pressups', '10:30', true], ['exercise', '12:30', true], ['food', '17:30', true], ['water', '18:45', true], ['alcohol', '21:00', true],
    ])
  })

  it('saves times, switches and the time zone, and rejects bad values', async () => {
    const ok = await request(app).put('/api/notifications').send({
      timezone: 'Europe/London',
      reminders: [{ kind: 'food', enabled: false, time: '16:15' }],
    })
    expect(ok.status).toBe(200)
    expect(ok.body.reminders.find((r: { kind: string }) => r.kind === 'food')).toMatchObject({ enabled: false, time: '16:15' })
    expect(ok.body.timezone).toBe('Europe/London')

    for (const reminders of [
      [{ kind: 'food', enabled: true, time: '25:00' }],
      [{ kind: 'food', enabled: true, time: '9:00' }],
      [{ kind: 'sleep', enabled: true, time: '09:00' }],
      [{ kind: 'food', enabled: 'yes', time: '09:00' }],
    ]) {
      expect((await request(app).put('/api/notifications').send({ reminders })).status).toBe(400)
    }
    expect((await request(app).put('/api/notifications').send({ timezone: 'Mars/Base' })).status).toBe(400)
  })
})

describe('devices', () => {
  it('saves a subscription once, and removes it', async () => {
    expect((await request(app).post('/api/notifications/subscribe').send({ subscription: sub, timezone: 'Europe/London' })).status).toBe(201)
    const again = await request(app).post('/api/notifications/subscribe').send({ subscription: sub })
    expect(again.body.devices).toBe(1)
    const gone = await request(app).post('/api/notifications/unsubscribe').send({ endpoint: sub.endpoint })
    expect(gone.body.devices).toBe(0)
  })

  it('rejects a subscription that is not https or has no keys', async () => {
    expect((await request(app).post('/api/notifications/subscribe').send({ subscription: { ...sub, endpoint: 'http://push.example.com/x' } })).status).toBe(400)
    expect((await request(app).post('/api/notifications/subscribe').send({ subscription: { endpoint: sub.endpoint } })).status).toBe(400)
    expect((await request(app).post('/api/notifications/subscribe').send({})).status).toBe(400)
  })

  it('sends a test, and forgets a device the phone has removed', async () => {
    await request(app).post('/api/notifications/subscribe').send({ subscription: sub })
    send.mockResolvedValueOnce({})
    const ok = await request(app).post('/api/notifications/test').send({ endpoint: sub.endpoint })
    expect(ok.status).toBe(200)
    expect(JSON.parse(send.mock.calls[0][1])).toMatchObject({ title: 'Tracker', body: 'Notifications are working.' })

    send.mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410 }))
    const gone = await request(app).post('/api/notifications/test').send({ endpoint: sub.endpoint })
    expect(gone.status).toBe(502)
    expect((await request(app).get('/api/notifications')).body.devices).toBe(0)
  })

  it('says so when the server has no VAPID keys', async () => {
    delete process.env.VAPID_PUBLIC_KEY
    delete process.env.VAPID_PRIVATE_KEY
    expect((await request(app).get('/api/notifications')).body.configured).toBe(false)
    expect((await request(app).post('/api/notifications/test').send({})).status).toBe(409)
  })
})
