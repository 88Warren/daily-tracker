import { useEffect, useState } from 'react'
import { Card } from './Card'
import { disableBuiltInGoal, enableBuiltInGoal, getBuiltInGoals } from '../api/builtinGoals'
import type { BuiltInFeature } from '../api/builtinGoals'
import { ReminderFields } from './ReminderFields'
import type { ReminderValue } from './ReminderFields'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import { useUnits } from './UnitsContext'
import { fromMiles, toMiles, isMilesUnit, distanceLabel } from '../utils/units'
import type { DistanceUnit } from '../utils/units'

const num = (v: number) => String(Math.round(v * 10) / 10)

// Run and walk targets are kept in miles: shown and typed in the chosen distance unit
const shown = (unit: string, n: number, d: DistanceUnit) => (isMilesUnit(unit) ? Math.round(fromMiles(n, d) * 10) / 10 : n)
const labelOf = (unit: string, label: string, d: DistanceUnit) => (isMilesUnit(unit) ? distanceLabel(label, d) : label)
const unitOf = (unit: string, d: DistanceUnit) => (isMilesUnit(unit) && d === 'km' ? 'km' : unit)

function summary(f: BuiltInFeature, d: DistanceUnit): string {
  const set = f.targets.filter((t) => t.value !== null)
  const parts = set.map((t) => `${labelOf(t.unit, t.label, d)}: ${num(shown(t.unit, t.value as number, d))}`)
  if (f.reminder.time) parts.push(`reminder ${f.reminder.time}`)
  return parts.length ? parts.join(' · ') : 'No goal set'
}

/**
 * The built-in trackers (runs, walks, books, alcohol, water, calories...) this account has switched on, with
 * their targets. Each can be edited or removed. They are added from "Add goal".
 */
export function BuiltInTrackersSettings({ version, onChanged }: { version: number; onChanged: () => Promise<void> | void }) {
  const [features, setFeatures] = useState<BuiltInFeature[] | null>(null)
  useEffect(() => { getBuiltInGoals().then(setFeatures).catch(() => setFeatures([])) }, [version])

  const on = (features ?? []).filter((f) => f.enabled)
  if (on.length === 0) return null

  return (
    <Card>
      <h2 style={{ ...cardTitle, margin: '10px 0 var(--space-2)' }}>Your trackers</h2>
      <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)', lineHeight: 1.5 }}>
        Trackers with their own cards. Tap one to change its goal or remove it. What you have logged is kept.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        {on.map((f) => <Row key={f.key} feature={f} onChanged={async () => { await onChanged() }} />)}
      </div>
    </Card>
  )
}

function Row({ feature, onChanged }: { feature: BuiltInFeature; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [reminder, setReminder] = useState<ReminderValue>({ time: null, days: null })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { distance } = useUnits()

  function toggle() {
    if (!open) {
      setValues(Object.fromEntries(feature.targets.map((t) => [t.id, t.value === null ? '' : String(shown(t.unit, t.value, distance))])))
      setReminder(feature.reminder)
    }
    setOpen((o) => !o)
  }

  async function save() {
    setBusy(true); setError('')
    try {
      const body: Record<string, number | null> = {}
      for (const t of feature.targets) {
        const raw = (values[t.id] ?? '').trim()
        body[t.id] = raw === '' ? null : isMilesUnit(t.unit) ? toMiles(Number(raw), distance) : Number(raw)
      }
      await enableBuiltInGoal(feature.key, body, reminder.time ? { time: reminder.time, days: reminder.days } : { time: null })
      await onChanged()
      setOpen(false)
    } catch (e) {
      setError((e as { response?: { data?: { error?: string } } }).response?.data?.error ?? 'Could not save. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!window.confirm(`Remove ${feature.label}? Its cards are hidden and its goals cleared. What you have logged is kept.`)) return
    setBusy(true); setError('')
    try {
      await disableBuiltInGoal(feature.key)
      await onChanged()
    } catch {
      setError('Could not remove it. Try again.')
      setBusy(false)
    }
  }

  return (
    <div style={{ border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', overflow: 'hidden' }}>
      <button
        type="button" onClick={toggle} aria-expanded={open}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%', padding: '12px 14px', border: 0, background: 'none', textAlign: 'left', cursor: 'pointer', fontFamily: 'var(--font-sans)', color: 'var(--color-text-primary)' }}
      >
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 'var(--text-base)', fontWeight: 600 }}>{feature.label}</span>
          <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{summary(feature, distance)}</span>
        </span>
        <span aria-hidden style={{ color: 'var(--color-text-muted)', flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform var(--transition-fast)' }}>▾</span>
      </button>
      {open && (
        <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {feature.targets.map((t) => (
            <label key={t.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>{labelOf(t.unit, t.label, distance)}{t.optional ? ' (optional)' : ''}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="number" min={0} inputMode="decimal" value={values[t.id] ?? ''} placeholder={t.optional ? 'No goal' : ''}
                  onChange={(e) => setValues((v) => ({ ...v, [t.id]: e.target.value }))}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)' }}
                />
                <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', flexShrink: 0 }}>{unitOf(t.unit, distance)}</span>
              </span>
            </label>
          ))}
          <ReminderFields period="day" value={reminder} onChange={setReminder} />
          {error && <p role="alert" style={{ margin: 0, color: 'var(--color-danger)', fontSize: 'var(--text-sm)' }}>{error}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button onClick={remove} disabled={busy} style={btnGoldOutline}>Remove</button>
            <button onClick={save} disabled={busy} style={{ ...btnGold, opacity: busy ? 0.6 : 1 }}>Save</button>
          </div>
        </div>
      )}
    </div>
  )
}
