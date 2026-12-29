import React, { useState } from 'react'
import type { GoalChoice, GoalExtras } from '../types'

export const NO_EXTRAS: GoalExtras = { note: false, choices: [] }

/** "Home, Spa, Lake" to a list of options */
const parseOptions = (raw: string) => raw.split(',').map((o) => o.trim()).filter(Boolean)

/** Whether extras can be saved: every choice has a name and at least two different options. */
export function extrasValid(e: GoalExtras): boolean {
  return e.choices.every((c) => {
    const options = c.options.map((o) => o.toLowerCase())
    return c.label.trim() !== '' && options.length >= 2 && options.length <= 12 && new Set(options).size === options.length
  })
}

/** Details to ask for with each session of a count and amount goal. All optional. */
export function ExtrasFields({ value, onChange }: { value: GoalExtras; onChange: (next: GoalExtras) => void }) {
  // Options are typed as one line; keep what was typed while the list is rebuilt
  const [raw, setRaw] = useState<string[]>(value.choices.map((c) => c.options.join(', ')))
  const [version, setVersion] = useState(0)

  function setChoice(i: number, patch: Partial<GoalChoice>, rawOptions?: string) {
    if (rawOptions !== undefined) setRaw((r) => r.map((x, j) => (j === i ? rawOptions : x)))
    onChange({ ...value, choices: value.choices.map((c, j) => (j === i ? { ...c, ...patch } : c)) })
  }
  function addChoice() {
    setRaw((r) => [...r, ''])
    onChange({ ...value, choices: [...value.choices, { label: '', options: [] }] })
  }
  function removeChoice(i: number) {
    setRaw((r) => r.filter((_, j) => j !== i))
    setVersion((v) => v + 1)
    onChange({ ...value, choices: value.choices.filter((_, j) => j !== i) })
  }

  return (
    <div style={box}>
      <span style={label}>Details with each session (optional)</span>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-sm)', cursor: 'pointer' }}>
        <input type="checkbox" checked={value.note} onChange={(e) => onChange({ ...value, note: e.target.checked })} style={{ width: 18, height: 18, accentColor: 'var(--color-accent)' }} />
        Add a note to each session
      </label>
      {value.choices.map((c, i) => (
        <div key={`${version}-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)' }}>
          <input
            type="text" value={c.label} maxLength={30} placeholder="Name, e.g. Location" aria-label={`Choice ${i + 1} name`}
            onChange={(e) => setChoice(i, { label: e.target.value })} style={input}
          />
          <input
            type="text" value={raw[i] ?? ''} placeholder="Options, separated by commas" aria-label={`Choice ${i + 1} options`}
            onChange={(e) => setChoice(i, { options: parseOptions(e.target.value) }, e.target.value)} style={input}
          />
          <span style={hint}>Pick one when you log a session. Needs at least two different options.</span>
          <button type="button" onClick={() => removeChoice(i)} style={linkButton}>Remove this choice</button>
        </div>
      ))}
      {value.choices.length < 2 && (
        <button type="button" onClick={addChoice} style={addButton}>Add a choice (drop-down)</button>
      )}
    </div>
  )
}

const box: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8 }
const label: React.CSSProperties = { fontSize: 'var(--text-sm)', fontWeight: 600 }
const hint: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)' }
const input: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)',
}
const linkButton: React.CSSProperties = { background: 'none', border: 0, padding: 0, color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', textDecoration: 'underline', cursor: 'pointer', textAlign: 'left', fontFamily: 'var(--font-sans)' }
const addButton: React.CSSProperties = {
  padding: '9px 12px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-sm)', fontFamily: 'var(--font-sans)', cursor: 'pointer',
  border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)',
}
