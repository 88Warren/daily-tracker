import React, { useCallback, useEffect, useState } from 'react'
import { format, parseISO, subDays } from 'date-fns'
import { Card } from './Card'
import { Modal } from './Modal'
import { createSession, deleteSession, getSessionNames, getSessionsForDay, getSessionsInRange, updateSession } from '../api/workoutSessions'
import { getWorkoutDays } from '../api/workouts'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { SessionKind, SessionPart, WorkoutDay, WorkoutSession, WorkoutSessionInput, WorkoutWeek } from '../types'

const KINDS: Array<{ value: SessionKind; label: string; hint: string }> = [
  { value: 'circuit', label: 'Circuit', hint: 'e.g. Tuesday circuit' },
  { value: 'class', label: 'Class', hint: 'e.g. Spin with Sam' },
  { value: 'hiit', label: 'HIIT', hint: 'e.g. 20 minute HIIT' },
  { value: 'hyrox', label: 'Hyrox', hint: 'e.g. Hyrox class' },
  { value: 'home', label: 'Home / DVD', hint: 'Which one? e.g. Insanity: Cardio Challenge' },
  { value: 'yoga', label: 'Yoga', hint: 'e.g. Vinyasa flow' },
  { value: 'pilates', label: 'Pilates', hint: 'e.g. Reformer class' },
  { value: 'swim', label: 'Swim', hint: 'e.g. 30 lengths' },
  { value: 'cycle', label: 'Cycle', hint: 'e.g. Spin bike' },
  { value: 'other', label: 'Other', hint: 'What did you do?' },
]
const kindLabel = (k: SessionKind) => KINDS.find((x) => x.value === k)?.label ?? k
const FEELINGS = [
  { value: 1, label: 'Rough' }, { value: 2, label: 'Tough' }, { value: 3, label: 'OK' }, { value: 4, label: 'Good' }, { value: 5, label: 'Great' },
]
const feelingLabel = (n: number) => FEELINGS.find((f) => f.value === n)?.label ?? ''

/** "4:32" is 272 seconds and a plain "5" is 5 minutes. Blank is no time. NaN is something that is not a time. */
export function parseTime(text: string): number | null {
  const t = text.trim()
  if (t === '') return null
  const mmss = /^(\d{1,3}):([0-5]?\d)$/.exec(t)
  if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2])
  if (/^\d{1,3}$/.test(t)) return Number(t) * 60
  return NaN
}
export const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

interface PartForm { label: string; time: string; detail: string }
interface Form {
  kind: SessionKind; name: string; date: string; minutes: string; avgHr: string; maxHr: string
  feeling: number | null; note: string; parts: PartForm[]
}
const today = () => format(new Date(), 'yyyy-MM-dd')
const blankForm = (): Form => ({ kind: 'circuit', name: '', date: today(), minutes: '', avgHr: '', maxHr: '', feeling: null, note: '', parts: [] })
const formFrom = (s: WorkoutSession): Form => ({
  kind: s.kind, name: s.name, date: s.date, minutes: s.minutes != null ? String(s.minutes) : '', avgHr: s.avg_hr != null ? String(s.avg_hr) : '',
  maxHr: s.max_hr != null ? String(s.max_hr) : '', feeling: s.feeling, note: s.note ?? '',
  parts: s.parts.map((p) => ({ label: p.label, time: p.seconds != null ? formatTime(p.seconds) : '', detail: p.detail })),
})

/** The form as what the server takes, or what is wrong with it */
function toInput(f: Form): { input: WorkoutSessionInput } | { problem: string } {
  const minutes = f.minutes.trim() === '' ? null : Number(f.minutes)
  if (minutes !== null && !(minutes > 0)) return { problem: 'Minutes must be a number above 0.' }
  const hr = (text: string) => (text.trim() === '' ? null : Number(text))
  const avg = hr(f.avgHr); const max = hr(f.maxHr)
  for (const v of [avg, max]) if (v !== null && !(Number.isInteger(v) && v >= 30 && v <= 240)) return { problem: 'Heart rate should be a whole number, like 142.' }
  if (avg !== null && max !== null && avg > max) return { problem: 'Average heart rate cannot be above the max.' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date) || f.date > today()) return { problem: 'Pick today or an earlier date.' }
  const parts: SessionPart[] = []
  for (const p of f.parts) {
    if (!p.label.trim() && !p.time.trim() && !p.detail.trim()) continue // an empty row is just left out
    if (!p.label.trim()) return { problem: 'Give each round or station a name.' }
    const seconds = parseTime(p.time)
    if (Number.isNaN(seconds)) return { problem: `"${p.time}" is not a time. Use minutes and seconds, like 4:32.` }
    parts.push({ label: p.label.trim(), seconds, detail: p.detail.trim() })
  }
  return { input: { date: f.date, kind: f.kind, name: f.name.trim(), minutes, avg_hr: avg, max_hr: max, feeling: f.feeling, note: f.note.trim() || null, parts } }
}

export function WorkoutSessions() {
  const [sessions, setSessions] = useState<WorkoutSession[]>([])
  // Days a weights session was done this week, and what was logged on the ones saved in the builder
  const [weightsDays, setWeightsDays] = useState<string[]>([])
  const [savedDays, setSavedDays] = useState<Record<string, WorkoutDay>>({})
  const [week, setWeek] = useState<WorkoutWeek | null>(null)
  const [failed, setFailed] = useState(false)
  // null is closed, a session is being edited, and { session: null } is a new one
  const [editing, setEditing] = useState<{ session: WorkoutSession | null } | null>(null)
  // 0 is this week, 1 last week, and so on
  const [weeksBack, setWeeksBack] = useState(0)

  const load = useCallback(async () => {
    try {
      const day = await getSessionsForDay(format(subDays(new Date(), weeksBack * 7), 'yyyy-MM-dd'))
      setWeek(day.week)
      const range = await getSessionsInRange(day.week.start, day.week.end)
      setSessions(range.sessions)
      setWeightsDays(range.weightsDays)
      getWorkoutDays(day.week.start, day.week.end).then((r) => setSavedDays(Object.fromEntries(r.days.map((d) => [d.date, d])))).catch(() => setSavedDays({}))
      setFailed(false)
    } catch { setFailed(true) }
  }, [weeksBack])
  useEffect(() => { load() }, [load])

  async function remove(s: WorkoutSession) {
    if (!window.confirm(`Delete ${s.name || kindLabel(s.kind)} on ${format(parseISO(s.date), 'd MMM')}?`)) return
    try { await deleteSession(s.id); await load() } catch { window.alert("Couldn't delete the session. Try again.") }
  }

  return (
    <Card>
      <div style={{ padding: '10px 0 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <div style={cardTitle}>Workouts</div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>
            {week ? `${week.total} ${week.total === 1 ? 'workout' : 'workouts'} ${weeksBack === 0 ? 'this week' : weeksBack === 1 ? 'last week' : ''}${week.weights && week.sessions ? ` (${week.weights} weights, ${week.sessions} other)` : ''}` : ' '}
          </div>
        </div>
        <button onClick={() => setEditing({ session: null })} style={{ ...btnGold, width: 'auto', padding: '10px 14px', flexShrink: 0 }}>Log a session</button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '4px 0 8px' }}>
        <button type="button" onClick={() => setWeeksBack((n) => n + 1)} aria-label="Previous week" style={weekButton}>‹</button>
        <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
          {week ? `${format(parseISO(week.start), 'd MMM')} to ${format(parseISO(week.end), 'd MMM')}${weeksBack === 0 ? ' (this week)' : ''}` : ' '}
        </span>
        <button type="button" onClick={() => setWeeksBack((n) => Math.max(0, n - 1))} disabled={weeksBack === 0} aria-label="Next week" style={{ ...weekButton, opacity: weeksBack === 0 ? 0.3 : 1, cursor: weeksBack === 0 ? 'default' : 'pointer' }}>›</button>
      </div>
      {failed && <p style={{ ...muted, color: 'var(--color-warning)' }}>Couldn't load your sessions.</p>}
      {!failed && sessions.length === 0 && weightsDays.length === 0 && (
        <p style={muted}>{weeksBack === 0 ? 'Nothing logged this week yet. Log a class, a circuit, Hyrox or a DVD at home, and it counts as a workout. Weights sessions count too.' : 'Nothing logged this week.'}</p>
      )}
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {[
          ...weightsDays.map((date) => ({ date, node: <WeightsDayRow key={`w-${date}`} date={date} day={savedDays[date]} /> })),
          ...sessions.map((s) => ({ date: s.date, node: <SessionRow key={s.id} s={s} onEdit={() => setEditing({ session: s })} onDelete={() => remove(s)} /> })),
        ].sort((a, b) => b.date.localeCompare(a.date)).map((x) => x.node)}
      </div>
      {editing && <SessionEditor session={editing.session} onClose={() => setEditing(null)} onSaved={load} />}
    </Card>
  )
}
/** The pop-up to log a session, or to change one that is already saved (including one synced from Apple Health or Garmin). */
export function SessionEditor({ session, onClose, onSaved }: { session: WorkoutSession | null; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [names, setNames] = useState<Array<{ kind: SessionKind; name: string }>>([])
  useEffect(() => { getSessionNames().then(setNames).catch(() => {}) }, [])
  return (
    <Modal open onClose={onClose} title={session ? 'Edit session' : 'Log a session'}>
      <SessionForm
        initial={session ? formFrom(session) : blankForm()} names={names} editing={session !== null}
        onCancel={onClose}
        onSave={async (input) => {
          if (session) await updateSession(session.id, input)
          else await createSession(input)
          onClose()
          await onSaved()
        }}
      />
    </Modal>
  )
}

/** One session with its details. Without onEdit and onDelete it is read-only, as on the History page. */
export function SessionRow({ s, onEdit, onDelete }: { s: WorkoutSession; onEdit?: () => void; onDelete?: () => void }) {
  const isToday = s.date === today()
  const stats = [
    s.minutes != null ? `${s.minutes} min` : null,
    s.avg_hr != null ? `avg ${s.avg_hr} bpm` : null,
    s.max_hr != null ? `max ${s.max_hr} bpm` : null,
    s.feeling != null ? `felt ${feelingLabel(s.feeling).toLowerCase()}` : null,
  ].filter(Boolean).join(' · ')
  return (
    <div style={{ borderTop: '1px solid var(--color-border)', padding: '10px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{s.name || kindLabel(s.kind)}</span>
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>{isToday ? 'Today' : format(parseISO(s.date), s.date.slice(0, 4) === today().slice(0, 4) ? 'EEE d MMM' : 'EEE d MMM yyyy')}</span>
      </div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>
        {[s.name ? kindLabel(s.kind) : null, stats, s.source === 'apple_health' ? 'from Apple Health' : s.source === 'garmin' ? 'from Garmin' : null].filter(Boolean).join(' · ')}
      </div>
      {s.parts.length > 0 && (
        <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2, fontSize: 'var(--text-sm)', fontVariantNumeric: 'tabular-nums' }}>
          {s.parts.map((p, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>{p.label}{p.detail ? <span style={{ color: 'var(--color-text-muted)' }}> · {p.detail}</span> : null}</span>
              <span style={{ fontWeight: 600 }}>{p.seconds != null ? formatTime(p.seconds) : ''}</span>
            </div>
          ))}
        </div>
      )}
      {s.note && <div style={{ marginTop: 6, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', whiteSpace: 'pre-wrap' }}>{s.note}</div>}
      {(onEdit || onDelete) && (
        <div style={{ display: 'flex', gap: 14, marginTop: 6 }}>
          {onEdit && <button type="button" onClick={onEdit} style={linkButton}>Edit</button>}
          {onDelete && <button type="button" onClick={onDelete} style={{ ...linkButton, color: 'var(--color-warning)' }}>Delete</button>}
        </div>
      )}
    </div>
  )
}

/** A day a weights session was done. Its sets stay in the workout builder; this is the line in the list. */
export function WeightsDayRow({ date, day }: { date: string; day?: WorkoutDay }) {
  const sets = day?.sets ?? []
  const exercises = new Set(sets.map((x) => x.exercise)).size
  const detail = sets.length > 0 ? `${exercises} ${exercises === 1 ? 'exercise' : 'exercises'} · ${sets.length} ${sets.length === 1 ? 'set' : 'sets'}` : ''
  return (
    <div style={{ borderTop: '1px solid var(--color-border)', padding: '10px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <span style={{ fontWeight: 600 }}>Weights session</span>
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
          {date === today() ? 'Today' : format(parseISO(date), date.slice(0, 4) === today().slice(0, 4) ? 'EEE d MMM' : 'EEE d MMM yyyy')}
        </span>
      </div>
      {detail && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{detail}</div>}
    </div>
  )
}

/**
 * Every workout in a period, for the History and year pages: weights days and sessions counted and listed
 * together, newest first. renderWeightsDay can show a weights day in more detail than the plain line.
 */
export function WorkoutHistory({ sessions, weightsDays, renderWeightsDay, onEditSession, onDeleteSession }: {
  sessions: WorkoutSession[]
  weightsDays: string[]
  renderWeightsDay?: (date: string) => React.ReactNode
  /** When given, each session has Edit and Delete */
  onEditSession?: (s: WorkoutSession) => void
  onDeleteSession?: (s: WorkoutSession) => void
}) {
  const total = sessions.length + weightsDays.length
  const minutes = sessions.reduce((n, s) => n + (s.minutes ?? 0), 0)
  const counts = new Map<string, number>()
  if (weightsDays.length) counts.set('Weights', weightsDays.length)
  sessions.forEach((s) => counts.set(kindLabel(s.kind), (counts.get(kindLabel(s.kind)) ?? 0) + 1))
  const hours = Math.floor(minutes / 60)
  const time = minutes > 0 ? `${hours > 0 ? `${hours} h ` : ''}${Math.round(minutes % 60)} min of classes and home workouts` : ''
  const breakdown = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([label, n]) => `${label} ${n}`).join(', ')
  const items = [
    ...weightsDays.map((date) => ({ date, node: <React.Fragment key={`w-${date}`}>{renderWeightsDay ? renderWeightsDay(date) : <WeightsDayRow date={date} />}</React.Fragment> })),
    ...sessions.map((s) => ({ date: s.date, node: <SessionRow key={`s-${s.id}`} s={s} onEdit={onEditSession && (() => onEditSession(s))} onDelete={onDeleteSession && (() => onDeleteSession(s))} /> })),
  ].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <>
      <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: '0 0 8px' }}>
        {total} {total === 1 ? 'workout' : 'workouts'}
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{[breakdown, time].filter(Boolean).join(' · ')}</div>
      </div>
      <div style={{ maxHeight: 360, overflowY: 'auto' }}>{items.map((x) => x.node)}</div>
    </>
  )
}

function SessionForm({ initial, names, editing, onSave, onCancel }: {
  initial: Form
  names: Array<{ kind: SessionKind; name: string }>
  editing: boolean
  onSave: (input: WorkoutSessionInput) => Promise<void>
  onCancel: () => void
}) {
  const [f, setF] = useState<Form>(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (patch: Partial<Form>) => setF((prev) => ({ ...prev, ...patch }))
  const setPart = (i: number, patch: Partial<PartForm>) => set({ parts: f.parts.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  const hint = KINDS.find((k) => k.value === f.kind)?.hint ?? ''
  const suggestions = names.filter((n) => n.kind === f.kind).map((n) => n.name)

  async function save() {
    const r = toInput(f)
    if ('problem' in r) { setError(r.problem); return }
    setSaving(true); setError('')
    try { await onSave(r.input) } catch { setError("Couldn't save the session. Try again."); setSaving(false) }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={fieldStyle}>
        <span style={fieldLabel}>What was it?</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {KINDS.map((k) => (
            <button key={k.value} type="button" onClick={() => set({ kind: k.value })} style={f.kind === k.value ? chipOn : chipOff}>{k.label}</button>
          ))}
        </div>
      </div>
      <label style={fieldStyle}>
        <span style={fieldLabel}>{f.kind === 'home' ? 'Which one?' : 'Name'}</span>
        <input type="text" list="session-names" value={f.name} maxLength={80} placeholder={hint} onChange={(e) => set({ name: e.target.value })} style={inputStyle} />
        <datalist id="session-names">{suggestions.map((n) => <option key={n} value={n} />)}</datalist>
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <label style={fieldStyle}>
          <span style={fieldLabel}>Date</span>
          <input type="date" value={f.date} max={today()} onChange={(e) => set({ date: e.target.value })} style={inputStyle} />
        </label>
        <label style={fieldStyle}>
          <span style={fieldLabel}>Minutes</span>
          <input type="number" inputMode="decimal" min={1} value={f.minutes} placeholder="e.g. 45" onChange={(e) => set({ minutes: e.target.value })} style={inputStyle} />
        </label>
        <label style={fieldStyle}>
          <span style={fieldLabel}>Average heart rate</span>
          <input type="number" inputMode="numeric" value={f.avgHr} placeholder="bpm" onChange={(e) => set({ avgHr: e.target.value })} style={inputStyle} />
        </label>
        <label style={fieldStyle}>
          <span style={fieldLabel}>Max heart rate</span>
          <input type="number" inputMode="numeric" value={f.maxHr} placeholder="bpm" onChange={(e) => set({ maxHr: e.target.value })} style={inputStyle} />
        </label>
      </div>
      <div style={fieldStyle}>
        <span style={fieldLabel}>How did it feel?</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
          {FEELINGS.map((x) => (
            <button key={x.value} type="button" aria-pressed={f.feeling === x.value} onClick={() => set({ feeling: f.feeling === x.value ? null : x.value })} style={f.feeling === x.value ? chipOn : chipOff}>{x.label}</button>
          ))}
        </div>
      </div>
      <div style={fieldStyle}>
        <span style={fieldLabel}>Rounds or stations (optional)</span>
        {f.parts.length === 0 && <span style={muted}>For a circuit or Hyrox, add each round or station with its time.</span>}
        {f.parts.map((p, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 84px 32px', gap: 6, alignItems: 'center' }}>
            <input type="text" value={p.label} maxLength={60} placeholder="Round or station" aria-label={`Row ${i + 1} name`} onChange={(e) => setPart(i, { label: e.target.value })} style={inputStyle} />
            <input type="text" inputMode="numeric" value={p.time} placeholder="m:ss" aria-label={`Row ${i + 1} time`} onChange={(e) => setPart(i, { time: e.target.value })} style={inputStyle} />
            <button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => set({ parts: f.parts.filter((_, j) => j !== i) })} style={{ ...linkButton, fontSize: 'var(--text-lg)', textDecoration: 'none' }}>×</button>
            <input type="text" value={p.detail} maxLength={80} placeholder="What you did, e.g. 20 burpees (optional)" aria-label={`Row ${i + 1} detail`} onChange={(e) => setPart(i, { detail: e.target.value })} style={{ ...inputStyle, gridColumn: '1 / 3' }} />
          </div>
        ))}
        <button type="button" onClick={() => set({ parts: [...f.parts, { label: f.kind === 'circuit' || f.kind === 'hiit' ? `Round ${f.parts.length + 1}` : '', time: '', detail: '' }] })} style={{ ...btnGoldOutline, padding: '8px 12px' }}>
          Add a round or station
        </button>
      </div>
      <label style={fieldStyle}>
        <span style={fieldLabel}>Notes (optional)</span>
        <textarea value={f.note} maxLength={1000} rows={3} onChange={(e) => set({ note: e.target.value })} style={{ ...inputStyle, resize: 'vertical' }} />
      </label>
      {error && <p role="alert" style={{ ...muted, color: 'var(--color-warning)' }}>{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button type="button" onClick={onCancel} disabled={saving} style={btnGoldOutline}>Cancel</button>
        <button type="button" onClick={save} disabled={saving} style={{ ...btnGold, opacity: saving ? 0.6 : 1 }}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save session'}</button>
      </div>
    </div>
  )
}

const muted: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0 }
const fieldStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 }
const fieldLabel: React.CSSProperties = { fontSize: 'var(--text-sm)', fontWeight: 600 }
const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)',
}
const chipBase: React.CSSProperties = {
  padding: '8px 10px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-sm)', fontFamily: 'var(--font-sans)', cursor: 'pointer', border: '1px solid var(--color-border)',
}
const chipOff: React.CSSProperties = { ...chipBase, backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)' }
const chipOn: React.CSSProperties = { ...chipBase, backgroundColor: 'var(--color-accent-light)', borderColor: 'var(--color-accent)', color: 'var(--color-accent-dark)', fontWeight: 600 }
const weekButton: React.CSSProperties = {
  width: 36, height: 36, borderRadius: 'var(--radius-full)', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)',
  color: 'var(--color-text-primary)', fontSize: 'var(--text-lg)', lineHeight: 1, cursor: 'pointer', fontFamily: 'var(--font-sans)',
}
const linkButton: React.CSSProperties = {
  background: 'none', border: 0, padding: 0, fontFamily: 'var(--font-sans)', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', textDecoration: 'underline', cursor: 'pointer',
}
