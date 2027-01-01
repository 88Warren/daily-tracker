import React, { useEffect, useState } from 'react'
import { Card } from './Card'
import { getAppleHealthStatus, createAppleHealthToken, disconnectAppleHealth } from '../api/appleHealth'
import type { AppleHealthStatus } from '../api/appleHealth'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'

const when = (iso: string) =>
  new Date(iso.replace(' ', 'T') + 'Z').toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Brings runs, walks and other workouts (classes, HIIT, yoga, cycling) from Apple Health in. The Health Auto Export app on the iPhone sends them, because the web app cannot read Apple Health. */
export function AppleHealthSettings() {
  const [status, setStatus] = useState<AppleHealthStatus | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [copied, setCopied] = useState('')
  const url = `${window.location.origin}/api/apple-health/ingest`

  useEffect(() => { getAppleHealthStatus().then(setStatus).catch(() => setLoadError(true)) }, [])

  async function makeToken() {
    if (status?.connected && !window.confirm('Make a new token? The one in Health Auto Export will stop working until you paste the new one in.')) return
    setBusy(true); setProblem('')
    try {
      const r = await createAppleHealthToken()
      setToken(r.token)
      setStatus(r.status)
    } catch {
      setProblem('Could not make a token. Check the server and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    if (!window.confirm('Disconnect Apple Health? Workouts already received stay in the app.')) return
    setBusy(true); setProblem('')
    try {
      setStatus(await disconnectAppleHealth())
      setToken('')
    } catch {
      setProblem('Could not disconnect. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
      setTimeout(() => setCopied(''), 2000)
    } catch {
      setProblem('Could not copy. Select the text and copy it by hand.')
    }
  }

  const connected = status?.connected === true
  return (
    <Card>
      <h2 style={titleStyle}>Apple Health</h2>
      <p style={mutedStyle}>
        Brings runs and walks, plus classes, HIIT, yoga, cycling and other workouts with their length and heart rate, from Apple Health (your Apple Watch or iPhone) into the app. Strength training is left out, because you log weights in the Workout page. Apple Health can't be read from a web app, so the
        Health Auto Export app on your iPhone reads it and sends the workouts here.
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
                <b>Token made.</b>{' '}
                {status.last_sync_at ? `Last received ${when(status.last_sync_at)}.` : 'Nothing received yet.'}
              </div>
              {status.last_message && (
                <div style={{ color: status.last_status === 'error' ? 'var(--color-danger)' : 'var(--color-text-muted)' }}>{status.last_message}</div>
              )}
            </div>
          )}
          {token && (
            <div style={{ margin: '0 0 var(--space-3)' }}>
              <p style={{ ...mutedStyle, color: 'var(--color-accent-dark)', margin: '0 0 6px' }}>Copy the token now. It is shown only once.</p>
              <code style={codeStyle}>{token}</code>
              <button onClick={() => copy('token', token)} style={{ ...linkStyle, marginTop: 6 }}>{copied === 'token' ? 'Copied' : 'Copy token'}</button>
            </div>
          )}
          {problem && <p style={{ ...mutedStyle, color: 'var(--color-danger)' }}>{problem}</p>}
          <ol style={{ ...mutedStyle, paddingLeft: 18, margin: '0 0 var(--space-3)' }}>
            <li>Install <b>Health Auto Export</b> from the App Store and allow it to read Health. Its automations may need a paid upgrade.</li>
            <li>Make a token below and copy it.</li>
            <li>In the app open Export → Automated → New Automation. Choose <b>REST API</b> and <b>JSON</b>, and set the Data Type to <b>Workouts</b> with Export Version 2.</li>
            <li>
              Set the URL to <code>{url}</code>{' '}
              <button onClick={() => copy('url', url)} style={linkStyle}>{copied === 'url' ? 'Copied' : 'Copy'}</button>
            </li>
            <li>Under HTTP Headers add the key <code>Authorization</code> with the value <code>Bearer</code>, a space, then the token.</li>
            <li>Turn off Include Route Data and Include Workout Metrics (the requests get too big otherwise), save, and tap Run Now.</li>
          </ol>
          <p style={mutedStyle}>
            The phone sends data only when it is unlocked and Health Auto Export is allowed to refresh in the background, so runs can arrive
            late. To fetch older runs, use Manual Upload in the app.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: connected ? '1fr 1fr' : '1fr', gap: 10 }}>
            <button onClick={makeToken} disabled={busy} style={{ ...(connected ? btnGoldOutline : btnGold), opacity: busy ? 0.6 : 1 }}>
              {connected ? 'Make a new token' : 'Make a token'}
            </button>
            {connected && <button onClick={disconnect} disabled={busy} style={{ ...btnGoldOutline, opacity: busy ? 0.6 : 1 }}>Disconnect</button>}
          </div>
        </>
      )}
    </Card>
  )
}

const titleStyle: React.CSSProperties = { ...cardTitle, margin: '10px 0 4px' }
const mutedStyle: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)' }
const codeStyle: React.CSSProperties = {
  display: 'block', padding: '8px 10px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)',
  backgroundColor: 'var(--color-bg)', fontSize: 'var(--text-sm)', wordBreak: 'break-all', userSelect: 'all',
}
const linkStyle: React.CSSProperties = {
  border: 0, background: 'none', color: 'var(--color-accent-dark)', fontSize: 'var(--text-sm)', fontWeight: 500, cursor: 'pointer', padding: 0, fontFamily: 'var(--font-sans)',
}
