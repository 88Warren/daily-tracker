import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card } from '../components/Card'
import { useAuth } from '../components/AuthContext'
import {
  addAllowedEmail, addPasskey, getAllowedEmails, listPasskeys, passkeysSupported, removeAllowedEmail, removePasskey,
} from '../api/auth'
import type { AllowedList, Passkey } from '../api/auth'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'

const layoutStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', maxWidth: 520, margin: '0 auto', padding: '8px 16px 32px',
  display: 'flex', flexDirection: 'column', gap: 'var(--space-5)',
}
// Same card padding and title spacing as Settings, with room between the title, text and buttons
const cardPad: React.CSSProperties = { padding: '16px 18px 20px' }
const title: React.CSSProperties = { ...cardTitle, margin: '0 0 var(--space-2)' }
const intro: React.CSSProperties = {
  color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)', lineHeight: 1.5, margin: '0 0 var(--space-4)',
}
const problemStyle: React.CSSProperties = { color: 'var(--color-danger)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)' }
const row: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
  padding: '12px 0', borderTop: '1px solid var(--color-border-soft)', fontSize: 'var(--text-sm)',
}
const list: React.CSSProperties = { margin: '0 0 var(--space-4)', borderBottom: '1px solid var(--color-border-soft)' }
const linkButton: React.CSSProperties = {
  border: 0, background: 'none', color: 'var(--color-danger)', cursor: 'pointer', padding: 0, flexShrink: 0,
  fontFamily: 'var(--font-sans)', fontSize: 'var(--text-sm)',
}
const inputStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, padding: '11px 12px', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)',
  backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)', fontSize: 'var(--text-base)',
}

const ERRORS: Record<string, string> = {
  email_taken: 'Another account already uses that Google address.',
  unverified: 'Google says that email address is not verified.',
  cancelled: 'Cancelled. Your email was not changed.',
  state: 'That request expired. Please try again.',
  google: 'Google sign-in failed. Please try again.',
}

const errorOf = (e: unknown, fallback: string) => {
  if ((e as { name?: string }).name === 'NotAllowedError') return 'Cancelled, or this device could not create a passkey.'
  return (e as { response?: { data?: { error?: string } } }).response?.data?.error ?? fallback
}

/** Your account: email, fingerprint sign-in and sign out. More can be added here later. */
export function Profile() {
  const { user, logout, refresh } = useAuth()
  const [params] = useSearchParams()
  const error = params.get('error')

  // Back from changing email: the session may now show a new address
  useEffect(() => { if (params.get('saved') === 'email') refresh() }, [params, refresh])

  if (!user) {
    return (
      <main style={layoutStyle}>
        <Card style={cardPad}><p style={intro}>Sign-in is switched off on this server, so there is no profile to show.</p></Card>
      </main>
    )
  }

  const initial = (user.name || user.email).trim().charAt(0).toUpperCase()

  return (
    <main style={layoutStyle}>
      {params.get('saved') === 'email' && (
        <p role="status" style={{ margin: 0, fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-success)' }}>Email updated.</p>
      )}
      {error && <p role="alert" style={{ ...problemStyle, margin: 0 }}>{ERRORS[error] ?? 'Something went wrong. Please try again.'}</p>}

      <Card style={{ ...cardPad, display: 'flex', alignItems: 'center', gap: 14 }}>
        <div
          aria-hidden
          style={{
            width: 48, height: 48, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
            backgroundColor: 'var(--color-accent-light)', color: 'var(--color-accent-dark)', fontSize: 'var(--text-xl)', fontWeight: 700,
          }}
        >
          {initial}
        </div>
        <div style={{ minWidth: 0 }}>
          {user.name && <div style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{user.name}</div>}
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', overflowWrap: 'anywhere' }}>{user.email}</div>
        </div>
      </Card>

      <Card style={cardPad}>
        <h2 style={title}>Email</h2>
        <p style={intro}>
          This is the Google account you sign in with. To change it, sign in with the new Google account to prove it is yours.
          Your data stays with your profile, and the old address stops signing in.
        </p>
        <a href="/api/auth/google?mode=change-email" style={{ ...btnGoldOutline, textDecoration: 'none', boxSizing: 'border-box' }}>
          Change email
        </a>
      </Card>

      {passkeysSupported() && <FingerprintCard />}
      {user.isOwner && <AllowedEmailsCard />}

      <button onClick={logout} style={{ ...btnGoldOutline, marginTop: 'var(--space-2)' }}>Sign out</button>
    </main>
  )
}

function FingerprintCard() {
  const [keys, setKeys] = useState<Passkey[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const load = useCallback(() => listPasskeys().then(setKeys).catch(() => {}), [])
  useEffect(() => { load() }, [load])

  async function add() {
    setBusy(true); setProblem('')
    try {
      const ua = navigator.userAgent
      await addPasskey(/iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android phone' : 'This device')
      await load()
    } catch (e) {
      setProblem(errorOf(e, 'Could not add a passkey.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card style={cardPad}>
      <h2 style={title}>Fingerprint sign-in</h2>
      <p style={intro}>Skip Google next time by using your fingerprint, face or device PIN. Add it on each device you use.</p>
      {keys.length > 0 && (
        <div style={list}>
          {keys.map((k) => (
            <div key={k.id} style={row}>
              <span>{k.label}</span>
              <button onClick={() => removePasskey(k.id).then(load).catch(() => {})} style={linkButton}>Remove</button>
            </div>
          ))}
        </div>
      )}
      {problem && <p role="alert" style={problemStyle}>{problem}</p>}
      <button onClick={add} disabled={busy} style={{ ...btnGold, opacity: busy ? 0.6 : 1 }}>
        {busy ? 'Waiting for your device…' : 'Add fingerprint sign-in'}
      </button>
    </Card>
  )
}

function AllowedEmailsCard() {
  const [data, setList] = useState<AllowedList | null>(null)
  const [email, setEmail] = useState('')
  const [problem, setProblem] = useState('')
  useEffect(() => { getAllowedEmails().then(setList).catch(() => setProblem('Could not load the list.')) }, [])

  async function add(e: FormEvent) {
    e.preventDefault()
    setProblem('')
    try {
      setList(await addAllowedEmail(email))
      setEmail('')
    } catch (err) {
      setProblem(errorOf(err, 'Could not add that email.'))
    }
  }

  async function remove(address: string) {
    setProblem('')
    try { setList(await removeAllowedEmail(address)) } catch (err) { setProblem(errorOf(err, 'Could not remove it.')) }
  }

  return (
    <Card style={cardPad}>
      <h2 style={title}>Who can register</h2>
      <p style={intro}>
        Only these Google addresses can create their own blank tracker.
        {data?.openRegistration && ' Registration is also open to anyone, set on the server.'}
        {' '}Removing an address stops it registering. It does not delete an account that already exists.
      </p>
      {data && (
        <div style={list}>
          {data.emails.length === 0 && <div style={{ ...row, color: 'var(--color-text-muted)' }}>No one yet.</div>}
          {data.emails.map((a) => (
            <div key={a.email} style={row}>
              <div style={{ minWidth: 0 }}>
                <div style={{ overflowWrap: 'anywhere' }}>{a.email}</div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>
                  {a.registered ? 'Registered' : 'Not registered yet'}{a.fromServerSettings ? ' · set in server settings' : ''}
                </div>
              </div>
              {!a.fromServerSettings && <button onClick={() => remove(a.email)} style={linkButton}>Remove</button>}
            </div>
          ))}
        </div>
      )}
      {problem && <p role="alert" style={problemStyle}>{problem}</p>}
      <form onSubmit={add} style={{ display: 'flex', gap: 10 }}>
        <input
          type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="friend@gmail.com"
          aria-label="Email address to allow" style={inputStyle}
        />
        <button type="submit" style={{ ...btnGold, width: 'auto', padding: '10px 20px' }}>Add</button>
      </form>
    </Card>
  )
}
