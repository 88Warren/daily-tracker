import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '../components/Card'
import { Modal } from '../components/Modal'
import { WrappedStory } from '../components/WrappedStory'
import {
  getYearSummary, getExternalReview, getReviewServices, saveExternalReview,
} from '../api/review'
import type { ExternalYear, ServiceDef, ServiceValues, YearSummary } from '../api/review'
import { buildSections } from '../utils/yearReview'
import { useUnits } from '../components/UnitsContext'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'

const layoutStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', maxWidth: 520, margin: '0 auto', padding: '16px 16px 24px',
  display: 'flex', flexDirection: 'column', gap: 'var(--space-4)',
}

/** Your year in review: worked out from what you logged, plus numbers typed in from other apps. */
export function YearReview() {
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(thisYear)
  const [summary, setSummary] = useState<YearSummary | null>(null)
  const [ext, setExt] = useState<ExternalYear | null>(null)
  const [extPrev, setExtPrev] = useState<ExternalYear | null>(null)
  const [services, setServices] = useState<ServiceDef[]>([])
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [story, setStory] = useState(false)
  const [editing, setEditing] = useState<ServiceDef | null>(null)

  async function load(y: number) {
    setLoading(true)
    setError(false)
    try {
      const [s, e] = await Promise.all([getYearSummary(y), getExternalReview(y)])
      setSummary(s)
      setExt(e.services)
      setExtPrev(e.previous)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load(year) }, [year])
  useEffect(() => { getReviewServices().then(setServices).catch(() => {}) }, [])

  const units = useUnits()
  const sections = buildSections(year, summary, ext, extPrev, units)
  const partial = year >= thisYear

  return (
    <main style={layoutStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.1 }}>Year in review</div>
          <Link to="/year" style={{ fontSize: 'var(--text-sm)', color: 'var(--color-accent-dark)', textDecoration: 'none' }}>← Year view</Link>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button onClick={() => setYear((y) => y - 1)} aria-label="Previous year" style={navBtn}>‹</button>
          <span style={{ fontWeight: 700, minWidth: 48, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{year}</span>
          <button onClick={() => setYear((y) => y + 1)} disabled={year >= thisYear} aria-label="Next year" style={{ ...navBtn, opacity: year >= thisYear ? 0.3 : 1 }}>›</button>
        </div>
      </div>

      {error ? (
        <p style={mutedStyle}>Server not reachable — start the server and refresh.</p>
      ) : loading ? (
        <div style={{ height: 160, backgroundColor: 'var(--color-surface)', borderRadius: 'var(--radius-xl)', border: '1px solid var(--color-border)', animation: 'pulse 1.5s ease-in-out infinite' }} />
      ) : (
        <>
          <button onClick={() => setStory(true)} disabled={sections.length === 0} style={{ ...btnGold, opacity: sections.length === 0 ? 0.5 : 1, cursor: sections.length === 0 ? 'not-allowed' : 'pointer' }}>
            Play {partial ? 'my year so far' : `my ${year}`}
          </button>
          {sections.length === 0 && <p style={mutedStyle}>Nothing logged for {year} yet. Add numbers from other apps below, or log something.</p>}

          {sections.map((sec) => (
            <Card key={sec.key}>
              <div style={{ padding: '10px 0 6px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                <h2 style={cardTitle}>{sec.title}</h2>
                <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-accent-dark)', fontWeight: 600 }}>
                  {sec.headline.value} <span style={{ fontWeight: 400, color: 'var(--color-text-muted)' }}>{sec.headline.label}</span>
                </span>
              </div>
              {sec.rows.map((r, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: '1px solid var(--color-border)', fontSize: 'var(--text-sm)' }}>
                  <span style={{ color: 'var(--color-text-secondary)' }}>{r.label}</span>
                  <span style={{ textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {r.value}
                    {r.note && <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>{r.note}</span>}
                  </span>
                </div>
              ))}
            </Card>
          ))}

          <Card>
            <div style={{ padding: '10px 0 4px' }}>
              <h2 style={cardTitle}>From other apps</h2>
              <p style={{ ...mutedStyle, margin: '4px 0 8px' }}>
                Type in the numbers from the app's own year-in-review for {year}. They appear above and in the story, and are compared with last year when you have both.
              </p>
            </div>
            {services.map((svc) => {
              const saved = ext?.[svc.key]
              return (
                <div key={svc.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 0', borderTop: '1px solid var(--color-border)' }}>
                  <div>
                    <div style={{ fontSize: 'var(--text-base)' }}>{svc.label}</div>
                    <div style={{ ...mutedStyle, margin: 0 }}>{saved ? 'Added' : 'Not added'}</div>
                  </div>
                  <button onClick={() => setEditing(svc)} style={chipBtn}>{saved ? 'Edit' : 'Add'}</button>
                </div>
              )
            })}
          </Card>
        </>
      )}

      {story && <WrappedStory year={year} sections={sections} partial={partial} onClose={() => setStory(false)} />}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing ? `${editing.label} ${year}` : ''}>
        {editing && (
          <ServiceForm
            def={editing}
            initial={ext?.[editing.key]?.values ?? {}}
            onCancel={() => setEditing(null)}
            onSave={async (values) => {
              await saveExternalReview(year, editing.key, values)
              setEditing(null)
              await load(year)
            }}
          />
        )}
      </Modal>
    </main>
  )
}

function ServiceForm({ def, initial, onSave, onCancel }: {
  def: ServiceDef
  initial: ServiceValues
  onSave: (values: ServiceValues) => Promise<void>
  onCancel: () => void
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(def.fields.map((f) => {
      const v = initial[f.key]
      return [f.key, Array.isArray(v) ? v.join('\n') : v === undefined ? '' : String(v)]
    })),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    setSaving(true)
    setError('')
    try {
      await onSave(draft)
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } }).response?.data?.error
      setError(msg ? `Could not save: ${msg}.` : 'Could not save. Check the server and try again.')
      setSaving(false)
    }
  }

  return (
    <>
      <p style={{ ...mutedStyle, margin: 0 }}>Leave a box empty to skip it. Clear everything and save to remove {def.label} for this year.</p>
      {def.fields.map((f) => (
        <label key={f.key} style={labelStyle}>
          {f.label}{f.unit ? ` (${f.unit})` : ''}
          {f.type === 'lines' ? (
            <textarea
              value={draft[f.key]}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
              rows={Math.min(f.max ?? 5, 6)}
              placeholder={f.hint}
              style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }}
            />
          ) : (
            <input
              type="text"
              inputMode={f.type === 'number' ? 'decimal' : undefined}
              value={draft[f.key]}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
              placeholder={f.hint}
              style={inputStyle}
            />
          )}
        </label>
      ))}
      {error && <p style={{ ...mutedStyle, margin: 0, color: 'var(--color-danger)' }}>{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} disabled={saving} style={btnGoldOutline}>Cancel</button>
        <button onClick={submit} disabled={saving} style={{ ...btnGold, opacity: saving ? 0.6 : 1 }}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </>
  )
}

const mutedStyle: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }
const labelStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', outline: 'none',
  boxSizing: 'border-box', fontFamily: 'var(--font-sans)',
}
const navBtn: React.CSSProperties = {
  border: 0, background: 'none', fontSize: 26, lineHeight: 1, padding: '0 8px', color: 'var(--color-accent-dark)', cursor: 'pointer', fontFamily: 'var(--font-sans)',
}
const chipBtn: React.CSSProperties = {
  border: '1px solid var(--color-accent)', borderRadius: 'var(--radius-full)', background: 'none', color: 'var(--color-accent-dark)',
  padding: '6px 16px', fontSize: 'var(--text-sm)', fontWeight: 500, cursor: 'pointer', fontFamily: 'var(--font-sans)',
}
