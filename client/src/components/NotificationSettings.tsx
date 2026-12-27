import React, { useEffect, useState } from 'react'
import { Card } from './Card'
import {
  getNotificationStatus, saveReminders, subscribeDevice, unsubscribeDevice, sendTestNotification,
} from '../api/notifications'
import type { NotificationStatus, Reminder } from '../api/notifications'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'

const browserTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/London'

const supported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** The public key arrives as URL-safe base64; the browser wants raw bytes. */
function keyToBytes(key: string): Uint8Array<ArrayBuffer> {
  const padded = (key + '='.repeat((4 - (key.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration('/')
  return reg ? reg.pushManager.getSubscription() : null
}

/** Reminders to log things, sent to this phone as push notifications. */
export function NotificationSettings() {
  const [status, setStatus] = useState<NotificationStatus | null>(null)
  const [draft, setDraft] = useState<Reminder[]>([])
  const [thisDevice, setThisDevice] = useState<PushSubscription | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    getNotificationStatus()
      .then((s) => { setStatus(s); setDraft(s.reminders) })
      .catch(() => setLoadError(true))
    if (supported()) currentSubscription().then(setThisDevice).catch(() => {})
  }, [])

  async function turnOn() {
    if (!status?.public_key) return
    setBusy(true)
    setMessage('')
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setMessage('The phone did not allow notifications. Allow them for this app in the phone settings, then try again.')
        return
      }
      await navigator.serviceWorker.register('/sw.js')
      const reg = await navigator.serviceWorker.ready
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(status.public_key) }))
      setStatus(await subscribeDevice(sub.toJSON(), browserTimezone()))
      setThisDevice(sub)
      setMessage('Notifications are on for this device.')
    } catch {
      setMessage('Could not turn notifications on. Check the connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function turnOff() {
    if (!thisDevice) return
    setBusy(true)
    setMessage('')
    try {
      const endpoint = thisDevice.endpoint
      await thisDevice.unsubscribe()
      setStatus(await unsubscribeDevice(endpoint))
      setThisDevice(null)
      setMessage('Notifications are off for this device.')
    } catch {
      setMessage('Could not turn notifications off. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function sendTest() {
    if (!thisDevice) return
    setBusy(true)
    setMessage('')
    try {
      await sendTestNotification(thisDevice.endpoint)
      setMessage('Test sent. It should arrive in a moment.')
    } catch {
      setMessage('The test did not go through. Turn notifications off and on again on this device.')
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setMessage('')
    try {
      const next = await saveReminders(draft.map(({ kind, enabled, time }) => ({ kind, enabled, time })), browserTimezone())
      setStatus(next)
      setDraft(next.reminders)
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2000)
    } catch {
      setMessage('Could not save the reminders. Check the server and try again.')
    } finally {
      setBusy(false)
    }
  }

  const changed = status ? JSON.stringify(draft) !== JSON.stringify(status.reminders) : false
  // The built-in reminders (press-ups, food, water...) belong to the original account
  const hasBuiltIn = !status || status.reminders.length > 0

  return (
    <Card>
      <h2 style={titleStyle}>Notifications</h2>
      <p style={mutedStyle}>
        {hasBuiltIn
          ? 'A reminder arrives on your phone at the time you set, only if you have not already logged that thing. Each is sent at most once a day.'
          : 'Turn notifications on here, then add a reminder to any goal (when you add it, or by editing it in Settings). It arrives at the time you choose, and is skipped once the goal is done.'}
      </p>

      {loadError ? (
        <p style={mutedStyle}>Server not reachable — start the server and refresh.</p>
      ) : !status ? (
        <div style={{ height: 80, animation: 'pulse 1.5s ease-in-out infinite' }} />
      ) : !status.configured ? (
        <p style={mutedStyle}>
          Notifications are not set up on the server yet. It needs VAPID keys: run <code>npm run vapid-keys --workspace=server</code>,
          then set <code>VAPID_PUBLIC_KEY</code> and <code>VAPID_PRIVATE_KEY</code> in the server's environment and restart it.
        </p>
      ) : !supported() ? (
        <p style={mutedStyle}>This browser cannot receive notifications. On a phone, open the app from the home screen icon in Chrome.</p>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: thisDevice ? '1fr 1fr' : '1fr', gap: 10, margin: '0 0 var(--space-3)' }}>
            {thisDevice ? (
              <>
                <button onClick={sendTest} disabled={busy} style={{ ...btnGoldOutline, opacity: busy ? 0.6 : 1 }}>Send a test</button>
                <button onClick={turnOff} disabled={busy} style={{ ...btnGoldOutline, opacity: busy ? 0.6 : 1 }}>Turn off here</button>
              </>
            ) : (
              <button onClick={turnOn} disabled={busy} style={{ ...btnGold, opacity: busy ? 0.6 : 1 }}>
                Turn on notifications on this device
              </button>
            )}
          </div>
          {message && <p style={{ ...mutedStyle, color: 'var(--color-accent-dark)' }}>{message}</p>}

          {hasBuiltIn && (
          <>
          <div>
            {draft.map((r) => (
              <div key={r.kind} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid var(--color-border)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, fontSize: 'var(--text-base)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    onChange={(e) => setDraft((d) => d.map((x) => (x.kind === r.kind ? { ...x, enabled: e.target.checked } : x)))}
                  />
                  {r.label}
                </label>
                <input
                  type="time"
                  value={r.time}
                  disabled={!r.enabled}
                  onChange={(e) => e.target.value && setDraft((d) => d.map((x) => (x.kind === r.kind ? { ...x, time: e.target.value } : x)))}
                  aria-label={`${r.label} reminder time`}
                  style={{ ...timeInputStyle, opacity: r.enabled ? 1 : 0.5 }}
                />
              </div>
            ))}
          </div>
          <p style={{ ...mutedStyle, margin: '8px 0 var(--space-3)' }}>
            Times are in {browserTimezone()}. Press-ups reminders stop once you reach your target; the others stop as soon as anything is logged.
          </p>
          <button onClick={save} disabled={busy || !changed} style={{ ...btnGold, opacity: busy || !changed ? 0.5 : 1, cursor: busy || !changed ? 'not-allowed' : 'pointer' }}>
            {saved ? 'Saved ✓' : 'Save reminders'}
          </button>
          </>
          )}
        </>
      )}
    </Card>
  )
}

const titleStyle: React.CSSProperties = { ...cardTitle, margin: '10px 0 4px' }
const mutedStyle: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)' }
const timeInputStyle: React.CSSProperties = {
  padding: '8px 10px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-base)',
  backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)',
}
