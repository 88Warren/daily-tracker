import React, { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import { Card } from './Card'
import { Modal } from './Modal'
import type { CardItem } from './CardGrid'
import { useUnits } from './UnitsContext'
import { ReminderFields } from './ReminderFields'
import type { ReminderValue } from './ReminderFields'
import { createFitnessGoal, deleteFitnessGoal, getFitnessGoals, updateFitnessGoal } from '../api/fitnessGoals'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import { distanceWord, fromKm, toKm, trim } from '../utils/units'
import type { DistanceUnit } from '../utils/units'
import type { FitnessActivity, FitnessGoal, FitnessGoalInput, FitnessMeasure, FitnessMeasureKind, GoalPeriod } from '../types'

const PERIODS: Array<{ value: GoalPeriod; label: string; per: string }> = [
  { value: 'day', label: 'Day', per: 'a day' },
  { value: 'week', label: 'Week', per: 'a week' },
  { value: 'month', label: 'Month', per: 'a month' },
  { value: 'year', label: 'Year', per: 'a year' },
]
const THIS: Record<GoalPeriod, string> = { day: 'today', week: 'this week', month: 'this month', year: 'this year' }
const perOf = (p: GoalPeriod) => PERIODS.find((x) => x.value === p)!.per

// ── Data ──────────────────────────────────────────────────────────────────────

export function useFitnessGoals() {
  const date = format(new Date(), 'yyyy-MM-dd')
  const [goals, setGoals] = useState<FitnessGoal[]>([])
  const load = useCallback(() => getFitnessGoals(date).then(setGoals).catch(() => {}), [date])
  useEffect(() => { load() }, [load])
  return { goals, reload: load }
}
export type FitnessGoalsState = ReturnType<typeof useFitnessGoals>

// ── Wording ───────────────────────────────────────────────────────────────────

/** "3 sessions a week" or "20 km a month" */
export function describeMeasure(m: Pick<FitnessMeasure, 'measure' | 'period' | 'target'>, unit: DistanceUnit): string {
  if (m.measure === 'sessions') return `${m.target} ${m.target === 1 ? 'session' : 'sessions'} ${perOf(m.period)}`
  return `${trim(fromKm(m.target, unit))} ${distanceWord(unit)} ${perOf(m.period)}`
}

// ── Cards ─────────────────────────────────────────────────────────────────────

function MeasureRow({ m, unit }: { m: FitnessMeasure; unit: DistanceUnit }) {
  const km = m.measure === 'distance'
  const current = km ? fromKm(m.current, unit) : m.current
  const target = km ? fromKm(m.target, unit) : m.target
  const noun = km ? distanceWord(unit) : m.target === 1 ? 'session' : 'sessions'
  const pct = Math.min(100, (m.current / m.target) * 100)
  return (
    <div style={{ padding: '0 0 12px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
        <span style={{ fontSize: 'var(--text-xl)', fontWeight: 700, lineHeight: 1 }}>{trim(current)}</span>
        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>/ {trim(target)} {noun}{m.met ? ' ✓' : ''}</span>
      </div>
      <div style={{ height: 6, borderRadius: 3, backgroundColor: 'var(--color-border)', overflow: 'hidden', marginTop: 6 }}>
        <div style={{ height: '100%', width: `${pct}%`, backgroundColor: 'var(--color-accent)', borderRadius: 3, transition: 'width var(--transition-fast)' }} />
      </div>
    </div>
  )
}

function FitnessCard({ goal, periods }: { goal: FitnessGoal; periods: GoalPeriod[] }) {
  const { distance } = useUnits()
  const shown = goal.measures.filter((m) => periods.includes(m.period))
  const periodNames = [...new Set(shown.map((m) => THIS[m.period]))].join(', ')
  return (
    <Card>
      <div style={{ padding: '10px 0 12px' }}>
        <div style={cardTitle}>{goal.label}</div>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{periodNames}</div>
      </div>
      {shown.map((m) => <MeasureRow key={m.id} m={m} unit={distance} />)}
      {goal.met && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>All targets met</div>}
    </Card>
  )
}

/** One card per goal that has a target for one of these periods. It shows only the targets for that page. */
function itemsFor(f: FitnessGoalsState, periods: GoalPeriod[]): CardItem[] {
  return f.goals
    .filter((g) => g.measures.some((m) => periods.includes(m.period)))
    .map((g) => ({ id: `fitness:${g.id}`, node: <FitnessCard goal={g} periods={periods} /> }))
}
export const fitnessDayItems = (f: FitnessGoalsState) => itemsFor(f, ['day'])
export const fitnessWeekItems = (f: FitnessGoalsState) => itemsFor(f, ['week'])
/** The month page also carries yearly targets, as it does for your other yearly goals, until the year page shows them. */
export const fitnessMonthItems = (f: FitnessGoalsState) => itemsFor(f, ['month', 'year'])

// ── Form (used to add a goal and to edit one) ─────────────────────────────────

interface Row { measure: FitnessMeasureKind; period: GoalPeriod; target: string }

export interface FitnessStart {
  label: string
  activities: FitnessActivity[]
  measures: Array<{ measure: FitnessMeasureKind; period: GoalPeriod; target: number }>
}

/** Suggestions in the add-goal list. Distances here are in km. */
export const FITNESS_SUGGESTIONS: Record<string, FitnessStart> = {
  run: { label: 'Run', activities: ['Run'], measures: [{ measure: 'sessions', period: 'week', target: 3 }, { measure: 'distance', period: 'month', target: 40 }] },
  walk: { label: 'Walk', activities: ['Walk'], measures: [{ measure: 'sessions', period: 'week', target: 3 }, { measure: 'distance', period: 'week', target: 20 }] },
  both: { label: 'Run or walk', activities: ['Run', 'Walk'], measures: [{ measure: 'sessions', period: 'week', target: 4 }, { measure: 'distance', period: 'month', target: 100 }] },
}

export function FitnessGoalForm({ start, submitLabel, onSubmit, onBack, backLabel = '‹ Back' }: {
  start: FitnessStart & { min_km?: number | null; min_minutes?: number | null; remind_time?: string | null; remind_days?: string | null }
  submitLabel: string
  onSubmit: (input: FitnessGoalInput) => Promise<void>
  onBack: () => void
  backLabel?: string
}) {
  const { distance } = useUnits()
  const word = distanceWord(distance)
  const shownDistance = (km: number) => trim(fromKm(km, distance), 2)
  const [label, setLabel] = useState(start.label)
  const [activities, setActivities] = useState<FitnessActivity[]>(start.activities)
  const [rows, setRows] = useState<Row[]>(
    start.measures.map((m) => ({ ...m, target: m.measure === 'distance' ? shownDistance(m.target) : String(m.target) })),
  )
  const [minDistance, setMinDistance] = useState(start.min_km ? shownDistance(start.min_km) : '')
  const [minMinutes, setMinMinutes] = useState(start.min_minutes ? String(start.min_minutes) : '')
  const [reminder, setReminder] = useState<ReminderValue>({ time: start.remind_time ?? null, days: start.remind_days ?? null })
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  const setRow = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const toggleActivity = (a: FitnessActivity) =>
    setActivities((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : (['Run', 'Walk'] as FitnessActivity[]).filter((x) => x === a || cur.includes(x))))

  const numbers = rows.map((r) => Number(r.target))
  const duplicate = new Set(rows.map((r) => `${r.measure}:${r.period}`)).size !== rows.length
  const optionalOk = (v: string) => v.trim() === '' || (Number.isFinite(Number(v)) && Number(v) >= 0)
  const rowOk = rows.every((r, i) => numbers[i] > 0 && (r.measure === 'distance' || Number.isInteger(numbers[i])))
  const valid = label.trim() !== '' && activities.length > 0 && rows.length > 0 && rowOk && !duplicate && optionalOk(minDistance) && optionalOk(minMinutes)

  async function submit() {
    if (!valid || saving) return
    setSaving(true); setFailed(false)
    try {
      await onSubmit({
        label: label.trim(),
        activities,
        min_km: minDistance.trim() === '' ? null : toKm(Number(minDistance), distance),
        min_minutes: minMinutes.trim() === '' ? null : Number(minMinutes),
        remind_time: reminder.time,
        remind_days: reminder.time ? reminder.days : null,
        measures: rows.map((r, i) => ({ measure: r.measure, period: r.period, target: r.measure === 'distance' ? toKm(numbers[i], distance) : numbers[i] })),
      })
    } catch {
      setFailed(true)
      setSaving(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', maxHeight: '70vh', overflowY: 'auto', paddingRight: 2 }}>
      <label style={fieldStyle}>
        <span style={fieldLabel}>Name</span>
        <input type="text" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} style={inputStyle} />
      </label>
      <div style={fieldStyle}>
        <span style={fieldLabel}>Counts</span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {(['Run', 'Walk'] as FitnessActivity[]).map((a) => (
            <button key={a} type="button" aria-pressed={activities.includes(a)} onClick={() => toggleActivity(a)} style={activities.includes(a) ? chipOn : chipOff}>{a}s</button>
          ))}
        </div>
        <span style={hint}>Typed in, Garmin and Apple Health entries all count.</span>
      </div>
      <div style={fieldStyle}>
        <span style={fieldLabel}>Targets</span>
        <span style={hint}>Each target has its own timescale. The goal is met when every target is met.</span>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button type="button" onClick={() => setRow(i, { measure: 'distance' })} style={r.measure === 'distance' ? chipOn : chipOff}>Distance</button>
              <button type="button" onClick={() => setRow(i, { measure: 'sessions' })} style={r.measure === 'sessions' ? chipOn : chipOff}>Sessions</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="number" min={0} inputMode="decimal" value={r.target} aria-label={`Target ${i + 1}`}
                onChange={(e) => setRow(i, { target: e.target.value })} style={{ ...inputStyle, width: 100 }}
              />
              <span style={{ fontSize: 'var(--text-sm)' }}>{r.measure === 'distance' ? word : 'sessions'}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
              {PERIODS.map((p) => (
                <button key={p.value} type="button" onClick={() => setRow(i, { period: p.value })} style={p.value === r.period ? chipOn : chipOff}>{p.label}</button>
              ))}
            </div>
            {rows.length > 1 && (
              <button type="button" onClick={() => setRows((cur) => cur.filter((_, j) => j !== i))} style={linkButton}>Remove this target</button>
            )}
          </div>
        ))}
        {duplicate && <span role="alert" style={{ ...hint, color: 'var(--color-warning)' }}>Use each measure only once for the same timescale.</span>}
        {rows.length < 8 && (
          <button type="button" onClick={() => setRows((cur) => [...cur, { measure: cur.some((c) => c.measure === 'distance') ? 'sessions' : 'distance', period: 'week', target: '' }])} style={btnGoldOutline}>
            Add another target
          </button>
        )}
      </div>
      <div style={fieldStyle}>
        <span style={fieldLabel}>What counts as a session (optional)</span>
        <span style={hint}>Leave both empty and any logged session counts, however short.</span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <input type="number" min={0} inputMode="decimal" value={minDistance} placeholder={`At least ${word}`} aria-label={`Minimum ${word}`} onChange={(e) => setMinDistance(e.target.value)} style={inputStyle} />
          <input type="number" min={0} inputMode="numeric" value={minMinutes} placeholder="At least min" aria-label="Minimum minutes" onChange={(e) => setMinMinutes(e.target.value)} style={inputStyle} />
        </div>
      </div>
      <ReminderFields period="day" value={reminder} onChange={setReminder} />
      <span style={hint}>The reminder stays quiet once every target is met or you have logged a run or walk that day.</span>
      {failed && <p role="alert" style={{ ...hint, color: 'var(--color-warning)' }}>Couldn't save the goal. Try again.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onBack} disabled={saving} style={btnGoldOutline}>{backLabel}</button>
        <button onClick={submit} disabled={!valid || saving} style={{ ...btnGold, opacity: valid && !saving ? 1 : 0.5, cursor: valid && !saving ? 'pointer' : 'not-allowed' }}>
          {saving ? 'Saving…' : submitLabel}
        </button>
      </div>
    </div>
  )
}

/** The add-goal step for a fitness suggestion. */
export function AddFitnessGoal({ start, onDone, onBack }: { start: FitnessStart; onDone: () => void; onBack: () => void }) {
  return (
    <FitnessGoalForm
      start={start} submitLabel="Add goal" onBack={onBack}
      onSubmit={async (input) => { await createFitnessGoal(input); onDone() }}
    />
  )
}

// ── Settings list ─────────────────────────────────────────────────────────────

/** Your run and walk goals, with edit and delete. `version` changes when a goal was added elsewhere. */
export function FitnessGoalsSettings({ version }: { version: number }) {
  const { distance } = useUnits()
  const [goals, setGoals] = useState<FitnessGoal[]>([])
  const [editing, setEditing] = useState<FitnessGoal | null>(null)
  const load = useCallback(() => getFitnessGoals().then(setGoals).catch(() => {}), [])
  useEffect(() => { load() }, [load, version])

  if (goals.length === 0 && !editing) return null

  async function remove(g: FitnessGoal) {
    if (!window.confirm(`Delete "${g.label}"? Your logged runs and walks are kept.`)) return
    await deleteFitnessGoal(g.id)
    await load()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
      <div style={{ ...fieldLabel, marginTop: 'var(--space-2)' }}>Run and walk goals</div>
      {goals.map((g) => (
        <div key={g.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{g.label}</div>
            <div style={hint}>{g.measures.map((m) => describeMeasure(m, distance)).join(' and ')}</div>
          </div>
          <button onClick={() => setEditing(g)} style={smallButton}>Edit</button>
          <button onClick={() => remove(g)} style={smallButton}>Delete</button>
        </div>
      ))}
      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Edit goal">
        {editing && (
          <FitnessGoalForm
            start={editing} submitLabel="Save" backLabel="Cancel" onBack={() => setEditing(null)}
            onSubmit={async (input) => { await updateFitnessGoal(editing.id, input); setEditing(null); await load() }}
          />
        )}
      </Modal>
    </div>
  )
}

const hint: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', margin: 0 }
const fieldStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 }
const fieldLabel: React.CSSProperties = { fontSize: 'var(--text-sm)', fontWeight: 600 }
const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)',
}
const chipBase: React.CSSProperties = {
  padding: '9px 4px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-sm)', fontFamily: 'var(--font-sans)', cursor: 'pointer', border: '1px solid var(--color-border)',
}
const chipOff: React.CSSProperties = { ...chipBase, backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)' }
const chipOn: React.CSSProperties = { ...chipBase, backgroundColor: 'var(--color-accent-light)', borderColor: 'var(--color-accent)', color: 'var(--color-accent-dark)', fontWeight: 600 }
const smallButton: React.CSSProperties = { ...chipOff, padding: '6px 12px' }
const linkButton: React.CSSProperties = { background: 'none', border: 0, padding: 0, color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', textDecoration: 'underline', cursor: 'pointer', textAlign: 'left', fontFamily: 'var(--font-sans)' }
