import React, { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Card } from '../components/Card'
import { useAuth } from '../components/AuthContext'
import { devLogin, getAuthConfig, passkeysSupported, signInWithPasskey } from '../api/auth'
import { btnGold, btnGoldOutline } from '../styles/buttons'

const MESSAGES: Record<string, string> = {
  no_account: 'There is no account for that Google address yet. Register first.',
  not_allowed: 'That Google address is not on the list of people who can register.',
  unverified: 'Google says that email address is not verified.',
  cancelled: 'Sign-in was cancelled.',
  state: 'That sign-in link expired. Please try again.',
  google: 'Google sign-in failed. Please try again.',
  email_taken: 'Another account already uses that Google address.',
}

const pageStyle: React.CSSProperties = {
  minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  backgroundColor: 'var(--color-bg)', boxSizing: 'border-box',
}

/** One screen for both /login and /register: same Google button, different wording and mode. */
export function SignIn({ mode }: { mode: 'login' | 'register' }) {
  const [params] = useSearchParams()
  const { refresh } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [devBox, setDevBox] = useState(false)
  const [devEmail, setDevEmail] = useState('')
  useEffect(() => { getAuthConfig().then((c) => setDevBox(c.devLogin)).catch(() => {}) }, [])
  const error = params.get('error')
  const message = problem || (error ? MESSAGES[error] ?? 'Something went wrong. Please try again.' : '')
  const isLogin = mode === 'login'

  async function signInAsDev(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setProblem('')
    try {
      await devLogin(devEmail)
      await refresh()
      navigate('/', { replace: true })
    } catch (err) {
      setProblem((err as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }

  async function usePasskey() {
    setBusy(true); setProblem('')
    try {
      await signInWithPasskey()
      await refresh()
      navigate('/', { replace: true })
    } catch (e) {
      const name = (e as { name?: string }).name
      setProblem(
        name === 'NotAllowedError'
          ? 'Fingerprint sign-in was cancelled, or no passkey was found on this device.'
          : (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Could not sign in with a passkey.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main style={pageStyle}>
      <div style={{ width: '100%', maxWidth: 380 }}>
        <h1 style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, margin: '0 0 4px', textAlign: 'center' }}>Tracker</h1>
        <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-5)', textAlign: 'center' }}>
          {isLogin ? 'Sign in to your tracker.' : 'Create your own tracker, starting from a blank page.'}
        </p>
        <Card style={{ padding: 20 }}>
          {message && (
            <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-4)' }}>
              {message}
            </p>
          )}
          <a
            href={`/api/auth/google?mode=${mode}`}
            style={{ ...btnGold, textDecoration: 'none', boxSizing: 'border-box' }}
          >
            {isLogin ? 'Sign in with Google' : 'Register with Google'}
          </a>
          {isLogin && passkeysSupported() && (
            <button
              onClick={usePasskey}
              disabled={busy}
              style={{ ...btnGoldOutline, marginTop: 'var(--space-3)', opacity: busy ? 0.6 : 1 }}
            >
              {busy ? 'Waiting for your device…' : 'Sign in with fingerprint'}
            </button>
          )}
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', margin: 'var(--space-4) 0 0' }}>
            {isLogin
              ? 'No passwords. Fingerprint sign-in works once you have added it in Settings on this device.'
              : 'No password to remember. After registering you can add fingerprint sign-in in Settings.'}
          </p>
        </Card>
        {devBox && (
          <Card style={{ padding: 16, marginTop: 'var(--space-4)', borderStyle: 'dashed' }}>
            <form onSubmit={signInAsDev}>
              <label style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 6 }}>
                Local testing only: sign in as any email
              </label>
              <input
                type="email" required value={devEmail} onChange={(e) => setDevEmail(e.target.value)}
                placeholder="test@example.com" autoComplete="off"
                style={{ width: '100%', boxSizing: 'border-box', padding: 10, marginBottom: 'var(--space-3)', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)', fontFamily: 'var(--font-sans)', fontSize: 'var(--text-base)' }}
              />
              <button type="submit" disabled={busy} style={{ ...btnGoldOutline, opacity: busy ? 0.6 : 1 }}>Sign in (test)</button>
            </form>
          </Card>
        )}
        <p style={{ textAlign: 'center', fontSize: 'var(--text-sm)', marginTop: 'var(--space-4)' }}>
          {isLogin ? 'New here? ' : 'Already registered? '}
          <Link to={isLogin ? '/register' : '/login'} style={{ color: 'var(--color-accent-dark)', fontWeight: 600 }}>
            {isLogin ? 'Register' : 'Sign in'}
          </Link>
        </p>
      </div>
    </main>
  )
}
