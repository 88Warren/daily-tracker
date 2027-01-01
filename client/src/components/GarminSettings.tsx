import React, { useEffect, useState } from 'react'
import { Card } from './Card'
import { getGarminStatus, saveGarminKey, syncGarmin, disconnectGarmin } from '../api/garmin'
import type { GarminStatus, GarminSyncResult } from '../api/garmin'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'

const EXPIRY_OPTIONS = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 180, label: '180 days' },
  { days: 365, label: 'a year' },
]
const RANGE_OPTIONS = [
  { days: 7, label: 'last 7 days' },
  { days: 30, label: 'last 30 days' },
  { days: 90, label: 'last 90 days' },
  { days: 365, label: 'last year' },
]

const errorOf = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? fallback

const when = (iso: string) =>
  new Date(iso.replace(' ', 'T') + 'Z').toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function summarise(r: GarminSyncResult): string {
  const days = `${r.steps} ${r.steps === 1 ? 'day' : 'days'} of steps and ${r.sleep} ${r.sleep === 1 ? 'night' : 'nights'} of sleep`
  const extra = ` ${r.dryRun ? 'Found' : 'Saved'} ${days}.` + (r.wellness_error ? ` Could not get ${r.wellness_error}.` : '')
  const classes = r.sessions.found > 0 ? ` ${r.dryRun ? 'Found' : 'Saved'} ${r.sessions.found} ${r.sessions.found === 1 ? 'class or other workout' : 'classes and other workouts'} (${r.sessions.added} new).` : ''
  if (r.found === 0) return `No runs or walks on Garmin from ${r.start} to ${r.end}.${classes}${extra}`
  const parts = [
    `${r.added} new`,
    `${r.linked} already in the app`,
    ...(r.skipped ? [`${r.skipped} already synced or deleted`] : []),
  ]
  return `${r.dryRun ? 'Found' : 'Done:'} ${r.found} ${r.found === 1 ? 'run or walk' : 'runs and walks'} from ${r.start} to ${r.end}: ${parts.join(', ')}.${classes}${extra}`
}
/** Brings runs and walks from your Garmin watch into the app, using Garmin's free key for your own data. */
export function GarminSettings() {
  const [status, setStatus] = useState<GarminStatus | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [key, setKey] = useState('')
  const [expiry, setExpiry] = useState(365)
  const [replacing, setReplacing] = useState(false)
  const [range, setRange] = useState(30)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState('')

  useEffect(() => { getGarminStatus().then(setStatus).catch(() => setLoadError(true)) }, [])

  async function connect() {
    setBusy(true); setProblem(''); setMessage('')
    try {
      setStatus(await saveGarminKey(key, expiry))
      setKey('')
      setReplacing(false)
      setMessage('Connected. Preview what would be imported, then import it.')
    } catch (e) {
      setProblem(errorOf(e, 'Could not save the key. Check the server and try again.'))
    } finally {
      setBusy(false)
    }
  }

  async function run(days: number, dryRun: boolean) {
    setBusy(true); setProblem(''); setMessage('')
    try {
      const r = await syncGarmin(days, dryRun)
      setStatus(r.status)
      setMessage(summarise(r.result))
    } catch (e) {
      setProblem(errorOf(e, 'The sync did not work. Check the server and try again.'))
      getGarminStatus().then(setStatus).catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    if (!window.confirm('Disconnect Garmin? Activities already imported stay in the app.')) return
    setBusy(true); setProblem(''); setMessage('')
    try {
      setStatus(await disconnectGarmin())
    } catch {
      setProblem('Could not disconnect. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const connected = status?.connected === true
  const invalid = status?.last_status === 'key_invalid'
  const expiring = connected && status?.days_until_expiry !== null && (status?.days_until_expiry ?? 99) <= 14
  const showKeyForm = !connected || replacing || invalid

  return (
    <Card>
      <h2 style={titleStyle}>Garmin</h2>
      <p style={mutedStyle}>
        Brings your runs and walks, HIIT, classes and any other workout (not weights), daily steps and sleep from your Garmin watch into the app, so you don't log them by hand. Steps and sleep show on Today. It checks every hour. It uses Garmin's
        free key for your own data (<a href="https://developer.garmin.com/gc-developer-program/personal/personal-api" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-accent-dark)' }}>how to make one</a>).
      </p>

      {loadError ? (
        <p style={mutedStyle}>Server not reachable — start the server and refresh.</p>
      ) : !status ? (
        <div style={{ height: 60, animation: 'pulse 1.5s ease-in-out infinite' }} />
      ) : (
        <>
          {connected && (
            <div style={{ fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)' }}>
              <div>
                <b>Connected.</b>{' '}
                {status.last_sync_at ? `Last sync ${when(status.last_sync_at)}.` : 'Not synced yet.'}
              </div>
              {status.last_message && (
                <div style={{ color: invalid || status.last_status === 'error' ? 'var(--color-danger)' : 'var(--color-text-muted)' }}>{status.last_message}</div>
              )}
              {status.key_expires_on && (
                <div style={{ color: expiring ? 'var(--color-danger)' : 'var(--color-text-muted)' }}>
                  Key expires {status.key_expires_on}
                  {status.days_until_expiry !== null && status.days_until_expiry >= 0 ? ` (${status.days_until_expiry} days)` : ' (expired)'}.
                  {expiring && ' Make a new one in Garmin Connect before then.'}
                </div>
              )}
            </div>
          )}

          {connected && !invalid && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 8, margin: '0 0 var(--space-3)' }}>
              <label style={{ ...mutedStyle, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                Look at the
                <select value={range} onChange={(e) => setRange(Number(e.target.value))} style={selectStyle} aria-label="How far back">
                  {RANGE_OPTIONS.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
                </select>
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button onClick={() => run(range, true)} disabled={busy} style={{ ...btnGoldOutline, opacity: busy ? 0.6 : 1 }}>Preview</button>
                <button onClick={() => run(range, false)} disabled={busy} style={{ ...btnGold, opacity: busy ? 0.6 : 1 }}>Import now</button>
              </div>
            </div>
          )}

          {message && <p style={{ ...mutedStyle, color: 'var(--color-accent-dark)' }}>{message}</p>}
          {problem && <p style={{ ...mutedStyle, color: 'var(--color-danger)' }}>{problem}</p>}

          {showKeyForm ? (
            <div>
              <ol style={{ ...mutedStyle, paddingLeft: 18, margin: '0 0 var(--space-3)' }}>
                <li>In Garmin Connect on the web, open the Personal API Key page and create a key.</li>
                <li>Choose how long it lasts, then copy it. Garmin shows it only once.</li>
                <li>Tell the app how long you chose, and paste the key below.</li>
              </ol>
              <label style={{ ...mutedStyle, margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
                The key lasts
                <select value={expiry} onChange={(e) => setExpiry(Number(e.target.value))} style={selectStyle} aria-label="How long the key lasts">
                  {EXPIRY_OPTIONS.map((o) => <option key={o.days} value={o.days}>{o.label}</option>)}
                </select>
              </label>
              <input
                type="password"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                placeholder="Paste the Garmin key"
                autoComplete="off"
                aria-label="Garmin key"
                style={inputStyle}
              />
              <div style={{ display: 'grid', gridTemplateColumns: replacing && !invalid ? '1fr 1fr' : '1fr', gap: 10, marginTop: 10 }}>
                {replacing && !invalid && <button onClick={() => { setReplacing(false); setKey('') }} disabled={busy} style={btnGoldOutline}>Cancel</button>}
                <button onClick={connect} disabled={busy || !key.trim()} style={{ ...btnGold, opacity: busy || !key.trim() ? 0.5 : 1 }}>
                  {busy ? 'Checking…' : connected ? 'Save new key' : 'Connect'}
                </button>
              </div>
              <p style={{ ...mutedStyle, margin: '8px 0 0' }}>
                The key is checked with Garmin, then kept on your server. It gives read-only access to your Garmin data, so it is also in the database backup you download.
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button onClick={() => setReplacing(true)} style={linkStyle}>Use a new key</button>
              <button onClick={disconnect} disabled={busy} style={linkStyle}>Disconnect</button>
            </div>
          )}
        </>
      )}
    </Card>
  )
}

const titleStyle: React.CSSProperties = { ...cardTitle, margin: '10px 0 4px' }
const mutedStyle: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)' }
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', outline: 'none',
  boxSizing: 'border-box', fontFamily: 'var(--font-sans)',
}
const selectStyle: React.CSSProperties = { ...inputStyle, width: 'auto', padding: '6px 10px', fontSize: 'var(--text-sm)' }
const linkStyle: React.CSSProperties = {
  border: 0, background: 'none', color: 'var(--color-accent-dark)', fontSize: 'var(--text-sm)', fontWeight: 500, cursor: 'pointer', padding: 0, fontFamily: 'var(--font-sans)',
}
