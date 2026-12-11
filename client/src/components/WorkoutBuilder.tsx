import React, { useEffect, useRef, useState } from 'react'
import { format } from 'date-fns'
import { Card } from './Card'
import {
  getWorkouts,
  getWorkoutHistory,
  addWorkoutSet,
  deleteWorkoutSet,
} from '../api/workouts'
import { upsertLog } from '../api/logs'
import type { WorkoutSet } from '../types'

// ── Programme data ────────────────────────────────────────────────────────────

interface ExerciseDef {
  name: string
  alt: string       // alternate / superset name (empty if none)
  sets: number
  reps: number
  kg: number | null
  kgAlt: number | null
  note: string      // e.g. '50 reps'
}

interface DayDef {
  label: string
  exercises: ExerciseDef[]
}

const PROGRAMME: DayDef[] = [
  {
    label: 'Day 1',
    exercises: [
      { name: 'Front Squat',                alt: '',                          sets: 3, reps: 8,  kg: 47.5, kgAlt: null, note: '' },
      { name: 'Romanian DL',               alt: '',                          sets: 3, reps: 10, kg: 26,   kgAlt: null, note: '' },
      { name: 'Walking Lunges',             alt: 'Lunge Pulses',              sets: 3, reps: 8,  kg: 24,   kgAlt: 45,   note: '' },
      { name: 'Wide Grip Lat Pulldown',     alt: 'Close Grip Lat Pulldown',   sets: 3, reps: 10, kg: 52,   kgAlt: 52,   note: '' },
      { name: 'Rear Delt Machine Flies',    alt: '',                          sets: 3, reps: 10, kg: 25,   kgAlt: null, note: '' },
      { name: 'Cable Lat Raises H5',        alt: '',                          sets: 3, reps: 10, kg: 2.3,  kgAlt: null, note: '' },
      { name: 'BW Dips',                    alt: '',                          sets: 1, reps: 50, kg: null, kgAlt: null, note: '50 reps' },
      { name: 'Weighted Decline Sit Ups',   alt: '',                          sets: 3, reps: 20, kg: 9,    kgAlt: null, note: '' },
    ],
  },
  {
    label: 'Day 2',
    exercises: [
      { name: 'Hack Squat',                 alt: 'Heel Elevated Squats',      sets: 3, reps: 10, kg: 15,   kgAlt: 52.5, note: '' },
      { name: 'Back Extensions',            alt: '',                          sets: 3, reps: 10, kg: 20,   kgAlt: null, note: '' },
      { name: 'Leg Press Quad Focused',     alt: 'SS Calf Raises',            sets: 3, reps: 10, kg: 120,  kgAlt: null, note: '' },
      { name: 'Straight Arm Pulldown',      alt: '',                          sets: 3, reps: 10, kg: 36,   kgAlt: null, note: '' },
      { name: 'Face Pulls',                 alt: '',                          sets: 3, reps: 12, kg: 36,   kgAlt: null, note: '' },
      { name: 'Seated DB Lat Raises',       alt: 'Chest Supported Lat Raises',sets: 3, reps: 10, kg: 8,    kgAlt: null, note: '' },
      { name: 'Decline DB Curls',           alt: 'SS Hammer Curls',           sets: 3, reps: 10, kg: 10,   kgAlt: 10,   note: '' },
    ],
  },
  {
    label: 'Day 3',
    exercises: [
      { name: 'Pendulum Squats',            alt: 'Goblet Squat (Pause)',       sets: 3, reps: 10, kg: 20,   kgAlt: 26,   note: '' },
      { name: 'BB Hip Thrust',              alt: 'Machine Hip Thrusts',        sets: 3, reps: 8,  kg: 85,   kgAlt: 60,   note: '' },
      { name: 'Leg Extension',              alt: '',                           sets: 4, reps: 10, kg: 45,   kgAlt: null, note: '' },
      { name: 'Pull Ups',                   alt: '',                           sets: 1, reps: 50, kg: 4.5,  kgAlt: null, note: '50 reps' },
      { name: 'Incline DB Chest Press',     alt: '',                           sets: 3, reps: 10, kg: 16,   kgAlt: null, note: '' },
      { name: 'Seated DB Press',            alt: 'Seated BB Press',            sets: 3, reps: 10, kg: 16,   kgAlt: null, note: '' },
      { name: 'V Bar Pushdowns',            alt: 'Rope Pushdowns',             sets: 3, reps: 12, kg: 41,   kgAlt: 32,   note: '' },
      { name: 'Hanging Leg Raises',         alt: 'SS Dead Hangs (sec)',        sets: 1, reps: 50, kg: null, kgAlt: null, note: '50 reps' },
    ],
  },
  {
    label: 'Day 4',
    exercises: [
      { name: 'DB Bulgarian Split Squats',  alt: '',                           sets: 3, reps: 8,  kg: 16,   kgAlt: null, note: '' },
      { name: 'Lying Hamstring Curls',      alt: '',                           sets: 3, reps: 10, kg: 39,   kgAlt: null, note: '' },
      { name: 'Adductors',                  alt: 'Abductors',                  sets: 3, reps: 12, kg: 27.3, kgAlt: 39,   note: '' },
      { name: 'Single Arm Pulldown',        alt: '',                           sets: 3, reps: 10, kg: 36,   kgAlt: null, note: '' },
      { name: 'IYT',                        alt: '',                           sets: 3, reps: 12, kg: 6,    kgAlt: null, note: '12, 10, 8' },
      { name: 'Front Raises',               alt: 'Upright Rows',               sets: 3, reps: 10, kg: 12,   kgAlt: 30,   note: '' },
      { name: '21s',                        alt: '',                           sets: 3, reps: 21, kg: 20,   kgAlt: null, note: '' },
      { name: 'Machine Weighted Sit Ups',   alt: '',                           sets: 1, reps: 50, kg: 36,   kgAlt: null, note: '50 reps' },
    ],
  },
]

const EXTRA_EXERCISES: Array<[string, number | null]> = [
  ['Abductors', 39], ['Calf Raises', 134], ['DB Chest Supported Row', 14],
  ['Pendlay Row', 40], ['High Cable Bicep Curls', 14], ['Plate Seated Row', 21.25],
  ['Cable Seated Row', 45], ['DB BOR', 26], ['Landmine Row', null],
  ['T-Bar Row', 10], ['M Lat Raise', 18], ['Seated T Dips', 45],
  ['Landmine Press', null], ['Incline Chest Press', 16], ['DB Chest Press', 20],
  ['BB Chest Press', 40], ['Machine Lat Pullover', null], ['Standing Calf Raises', null],
  ['Cable Crunches', null], ['Machine Pec Dec', null], ['Decline Cable Curls', null],
  ['OH Tricep Cable Ex', null], ['Preacher Curl', null], ['DB Rear Lat Raise', 8],
  ['Garhammer Raises', null], ['Dragon Flies', null], ['Converging Shoulder Press', null],
]

// Build a flat meta lookup: name → { sets, reps, kg, note }
const META: Record<string, { sets: number; reps: number; kg: number | null; note: string }> = {}
PROGRAMME.forEach((day) => {
  day.exercises.forEach((ex) => {
    META[ex.name] = { sets: ex.sets, reps: ex.reps, kg: ex.kg, note: ex.note }
    if (ex.alt) META[ex.alt] = { sets: ex.sets, reps: ex.reps, kg: ex.kgAlt, note: ex.note }
  })
})
EXTRA_EXERCISES.forEach(([name, kg]) => {
  if (!META[name]) META[name] = { sets: 3, reps: 10, kg, note: '' }
})

function allExercises(): string[] {
  const fromProg = PROGRAMME.flatMap((d) =>
    d.exercises.flatMap((e) => (e.alt ? [e.name, e.alt] : [e.name]))
  )
  const fromExtra = EXTRA_EXERCISES.map(([n]) => n)
  return Array.from(new Set([...fromProg, ...fromExtra])).sort((a, b) => a.localeCompare(b))
}

// ── Props ─────────────────────────────────────────────────────────────────────

interface WorkoutBuilderProps {
  date?: string
}

// ── Component ─────────────────────────────────────────────────────────────────

export function WorkoutBuilder({ date }: WorkoutBuilderProps) {
  const today = date || format(new Date(), 'yyyy-MM-dd')

  // Per-day slot plan stored locally (day index + 8 slots)
  const [dayIndex, setDayIndex] = useState(0)
  const [slots, setSlots] = useState<string[]>(() =>
    PROGRAMME[0].exercises.map((e) => e.name)
  )
  const [customPlan, setCustomPlan] = useState(false)

  // Sets logged today
  const [sets, setSets] = useState<WorkoutSet[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  // Log sheet state
  const [logTarget, setLogTarget] = useState<string | null>(null)   // exercise being logged
  const [logKg, setLogKg] = useState('')
  const [logReps, setLogReps] = useState('')
  const [logSets, setLogSets] = useState('1')
  const [logHint, setLogHint] = useState('')
  const [loggingPending, setLoggingPending] = useState(false)

  // Exercise picker
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerSlot, setPickerSlot] = useState<number | null>(null)
  const [pickerQuery, setPickerQuery] = useState('')

  // Library search
  const [libQuery, setLibQuery] = useState('')

  const kgRef = useRef<HTMLInputElement>(null)

  // Load sets for today
  useEffect(() => {
    setLoading(true)
    setError(false)
    getWorkouts(today)
      .then((r) => setSets(r.sets))
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [today])

  // Switch programme day
  function switchDay(idx: number) {
    if (customPlan) return
    setDayIndex(idx)
    setSlots(PROGRAMME[idx].exercises.map((e) => e.name))
  }

  function resetPlan() {
    setCustomPlan(false)
    setSlots(PROGRAMME[dayIndex].exercises.map((e) => e.name))
  }

  function placeExercise(slotIdx: number, name: string) {
    const next = [...slots]
    next[slotIdx] = name
    setSlots(next)
    setCustomPlan(true)
  }

  function clearSlot(slotIdx: number) {
    const next = [...slots]
    next[slotIdx] = ''
    setSlots(next)
    setCustomPlan(true)
  }

  // Open log sheet for an exercise
  async function openLog(name: string) {
    const m = META[name] || { sets: 3, reps: 10, kg: null, note: '' }
    setLogTarget(name)
    setLogSets(String(m.sets))
    setLogReps(String(m.reps))
    setLogKg(m.kg != null ? String(m.kg) : '')
    setLogHint('')
    setPickerOpen(false)

    // Fetch last logged set for this exercise as a hint
    try {
      const history = await getWorkoutHistory(name, 5)
      const prev = history.sets.filter((s) => s.date !== today)[0]
      if (prev) {
        const dateLabel = prev.date === format(new Date(), 'yyyy-MM-dd')
          ? 'Today'
          : `Last time (${format(new Date(prev.date + 'T12:00'), 'd MMM')})`
        setLogHint(`${dateLabel}: ${prev.kg != null ? prev.kg + ' kg' : 'BW'} × ${prev.reps}`)
        setLogKg(prev.kg != null ? String(prev.kg) : '')
        setLogReps(String(prev.reps))
      } else if (m.kg != null) {
        setLogHint(`Starting weight: ${m.kg} kg`)
      }
    } catch {
      // hint is optional — ignore errors
    }

    setTimeout(() => kgRef.current?.focus(), 50)
  }

  async function handleLogSubmit() {
    if (!logTarget || loggingPending) return
    const reps = parseInt(logReps)
    const n = parseInt(logSets)
    if (!reps || !n) return
    const kg = logKg ? parseFloat(logKg) : undefined
    setLoggingPending(true)
    try {
      const saved: WorkoutSet[] = []
      for (let i = 0; i < n; i++) {
        const s = await addWorkoutSet({ date: today, exercise: logTarget, kg, reps })
        saved.push(s)
      }
      setSets((prev) => [...prev, ...saved])
      // Mark weights_session in habit_logs
      await upsertLog({ date: today, habit_key: 'weights_session', value: 1 })
      setLogTarget(null)
    } catch {
      // keep sheet open — user can retry
    } finally {
      setLoggingPending(false)
    }
  }

  async function handleDeleteSet(id: number) {
    setSets((prev) => prev.filter((s) => s.id !== id))
    try {
      await deleteWorkoutSet(id)
    } catch {
      const r = await getWorkouts(today)
      setSets(r.sets)
    }
  }

  const setsForExercise = (name: string) => sets.filter((s) => s.exercise === name)
  const formatSet = (s: WorkoutSet) => `${s.kg != null ? s.kg + ' kg' : 'BW'} × ${s.reps}`

  const allEx = allExercises()
  const filteredLib = allEx.filter((n) =>
    n.toLowerCase().includes(libQuery.toLowerCase())
  )
  const filteredPicker = allEx.filter((n) =>
    n.toLowerCase().includes(pickerQuery.toLowerCase())
  )

  return (
    <section>
      {/* ── Plan card ── */}
      <Card>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '10px 0 4px' }}>
          <h2 style={panelTitleStyle}>Workout</h2>
          {customPlan && (
            <button onClick={resetPlan} style={linkBtnStyle}>
              Reset plan
            </button>
          )}
        </div>

        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginBottom: 8 }}>
          Tap a slot to pick an exercise. Tap Log to enter sets.
        </p>

        {/* Day chips */}
        <div style={chipRowStyle}>
          {PROGRAMME.map((d, i) => (
            <button
              key={i}
              onClick={() => switchDay(i)}
              style={i === dayIndex && !customPlan ? selectedChipStyle : chipStyle}
            >
              {d.label}
            </button>
          ))}
        </div>

        {/* Slots */}
        {loading ? (
          [0,1,2,3].map((i) => <SkeletonSlot key={i} />)
        ) : error ? (
          <ErrorRow />
        ) : (
          slots.map((name, slotIdx) => {
            const m = name ? META[name] : null
            const done = name ? setsForExercise(name) : []
            const target = m?.sets ?? 0
            const isDone = done.length >= target && target > 0

            return (
              <div key={slotIdx} style={slotRowStyle}>
                {/* Slot number */}
                <span style={slotNumStyle}>{slotIdx + 1}</span>

                {/* Exercise button */}
                <button
                  style={slotBtnStyle}
                  onClick={() => {
                    if (name) openLog(name)
                    else {
                      setPickerSlot(slotIdx)
                      setPickerQuery('')
                      setPickerOpen(true)
                      setLogTarget(null)
                    }
                  }}
                >
                  {name ? (
                    <>
                      <span>{name}</span>
                      <small style={{ display: 'block', color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', marginTop: 2 }}>
                        {m?.note || `${m?.sets} × ${m?.reps}`}
                        {done.length > 0 && `, done: ${done.map(formatSet).join(', ')}`}
                      </small>
                    </>
                  ) : (
                    <span style={{ color: 'var(--color-text-muted)' }}>Tap to choose exercise</span>
                  )}
                </button>

                {/* Log / Done button */}
                {name && (
                  <button
                    style={isDone ? doneChipStyle : logChipStyle}
                    onClick={() => openLog(name)}
                  >
                    {isDone ? 'Done ✓' : done.length > 0 ? 'Log more' : 'Log'}
                  </button>
                )}

                {/* Clear slot */}
                {name && (
                  <button
                    onClick={() => clearSlot(slotIdx)}
                    style={clearBtnStyle}
                    aria-label="Clear slot"
                  >
                    ×
                  </button>
                )}
              </div>
            )
          })
        )}
      </Card>

      {/* ── Log sheet (inline) ── */}
      {logTarget && (
        <Card style={{ marginTop: 'var(--space-4)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0 12px' }}>
            <h3 style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 700 }}>{logTarget}</h3>
            <button onClick={() => setLogTarget(null)} style={clearBtnStyle} aria-label="Close">×</button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <label style={labelStyle}>
              Weight (kg)
              <input
                ref={kgRef}
                type="number"
                inputMode="decimal"
                step="0.1"
                value={logKg}
                onChange={(e) => setLogKg(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLogSubmit()}
                style={inputStyle}
                placeholder="BW"
              />
            </label>
            <label style={labelStyle}>
              Reps
              <input
                type="number"
                inputMode="numeric"
                value={logReps}
                onChange={(e) => setLogReps(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleLogSubmit()}
                style={inputStyle}
              />
            </label>
          </div>

          <label style={labelStyle}>
            Sets
            <input
              type="number"
              inputMode="numeric"
              value={logSets}
              onChange={(e) => setLogSets(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleLogSubmit()}
              style={inputStyle}
            />
          </label>

          {logHint && (
            <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-accent-dark)', marginTop: 6, minHeight: 18 }}>
              {logHint}
            </p>
          )}

          {/* Logged sets today for this exercise */}
          {setsForExercise(logTarget).length > 0 && (
            <div style={{ marginTop: 10 }}>
              {setsForExercise(logTarget).map((s) => (
                <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderTop: '1px solid var(--color-border)', fontSize: 'var(--text-sm)' }}>
                  <span>{formatSet(s)}</span>
                  <button onClick={() => handleDeleteSet(s.id)} style={clearBtnStyle} aria-label="Remove set">×</button>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
            <button onClick={() => setLogTarget(null)} style={outlineBtnStyle}>Cancel</button>
            <button
              onClick={handleLogSubmit}
              disabled={loggingPending || !logReps}
              style={{ ...goldBtnStyle, opacity: loggingPending || !logReps ? 0.5 : 1, cursor: loggingPending || !logReps ? 'not-allowed' : 'pointer' }}
            >
              {loggingPending ? 'Saving…' : 'Add sets'}
            </button>
          </div>
        </Card>
      )}

      {/* ── Exercise picker (slot tap) ── */}
      {pickerOpen && pickerSlot !== null && (
        <Card style={{ marginTop: 'var(--space-4)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0 10px' }}>
            <h3 style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 700 }}>Choose exercise</h3>
            <button onClick={() => setPickerOpen(false)} style={clearBtnStyle} aria-label="Close">×</button>
          </div>
          <input
            type="search"
            placeholder="Search…"
            value={pickerQuery}
            onChange={(e) => setPickerQuery(e.target.value)}
            style={{ ...inputStyle, marginBottom: 8 }}
            autoFocus
          />
          <div style={{ maxHeight: 300, overflowY: 'auto' }}>
            {filteredPicker.map((name) => (
              <button
                key={name}
                onClick={() => {
                  placeExercise(pickerSlot, name)
                  setPickerOpen(false)
                }}
                style={libRowBtnStyle}
              >
                {name}
                {slots.includes(name) && (
                  <span style={{ color: 'var(--color-accent-dark)', fontWeight: 700, fontSize: 'var(--text-xs)', marginLeft: 8 }}>
                    in workout
                  </span>
                )}
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* ── Exercise library ── */}
      <Card style={{ marginTop: 'var(--space-4)' }}>
        <div style={{ padding: '10px 0 4px' }}>
          <h2 style={panelTitleStyle}>Exercises</h2>
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 2 }}>
            Tap a name to log it, or add your own below.
          </p>
        </div>

        <input
          type="search"
          placeholder="Search exercises…"
          value={libQuery}
          onChange={(e) => setLibQuery(e.target.value)}
          style={{ ...inputStyle, margin: '8px 0' }}
        />

        <div style={{ maxHeight: 320, overflowY: 'auto' }}>
          {filteredLib.map((name) => (
            <div key={name} style={{ display: 'flex', alignItems: 'center', borderTop: '1px solid var(--color-border)' }}>
              <button
                style={libRowBtnStyle}
                onClick={() => openLog(name)}
              >
                {name}
                {slots.includes(name) && (
                  <span style={{ color: 'var(--color-accent-dark)', fontWeight: 700, fontSize: 'var(--text-xs)', marginLeft: 8 }}>
                    in workout
                  </span>
                )}
              </button>
            </div>
          ))}
        </div>
      </Card>
    </section>
  )
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function SkeletonSlot() {
  return (
    <div style={{
      height: 52,
      borderTop: '1px solid var(--color-border)',
      animation: 'pulse 1.5s ease-in-out infinite',
    }} />
  )
}

function ErrorRow() {
  return (
    <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', padding: '12px 0' }}>
      Server not reachable — start the server and refresh.
    </p>
  )
}

// ── Styles ────────────────────────────────────────────────────────────────────

const panelTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 'var(--text-base)',
  fontWeight: 700,
}

const linkBtnStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: 'var(--color-accent-dark)',
  fontSize: 'var(--text-sm)',
  fontWeight: 500,
  cursor: 'pointer',
  padding: 0,
}

const chipRowStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  margin: '8px 0',
}

const chipStyle: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  borderRadius: 'var(--radius-full)',
  padding: '6px 14px',
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
  color: 'var(--color-text-primary)',
}

const selectedChipStyle: React.CSSProperties = {
  ...chipStyle,
  background: 'var(--color-accent-light)',
  borderColor: 'var(--color-accent)',
  color: 'var(--color-accent-dark)',
  fontWeight: 600,
}

const slotRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 0',
  borderTop: '1px solid var(--color-border)',
}

const slotNumStyle: React.CSSProperties = {
  width: 24,
  height: 24,
  flexShrink: 0,
  borderRadius: '50%',
  background: 'var(--color-bg)',
  color: 'var(--color-text-muted)',
  fontSize: 'var(--text-xs)',
  display: 'grid',
  placeItems: 'center',
}

const slotBtnStyle: React.CSSProperties = {
  flex: 1,
  textAlign: 'left',
  background: 'none',
  border: 0,
  padding: '4px 0',
  cursor: 'pointer',
  fontSize: 'var(--text-base)',
  color: 'var(--color-text-primary)',
  lineHeight: 1.3,
}

const logChipStyle: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-accent)',
  color: '#171717',
  borderRadius: 10,
  padding: '5px 11px',
  fontSize: 'var(--text-sm)',
  fontWeight: 500,
  cursor: 'pointer',
  flexShrink: 0,
}

const doneChipStyle: React.CSSProperties = {
  ...logChipStyle,
  background: 'var(--color-success-light)',
  color: 'var(--color-success)',
  border: '1px solid var(--color-success)',
}

const clearBtnStyle: React.CSSProperties = {
  border: 0,
  background: 'none',
  color: 'var(--color-text-muted)',
  fontSize: 20,
  padding: '0 4px',
  lineHeight: 1,
  cursor: 'pointer',
  flexShrink: 0,
}

const goldBtnStyle: React.CSSProperties = {
  border: 0,
  borderRadius: 'var(--radius-xl)',
  background: 'var(--color-accent)',
  color: '#171717',
  padding: '12px 16px',
  fontWeight: 500,
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
}

const outlineBtnStyle: React.CSSProperties = {
  borderRadius: 'var(--radius-xl)',
  border: '1.5px solid var(--color-accent)',
  color: 'var(--color-accent-dark)',
  background: 'none',
  padding: '12px 16px',
  fontWeight: 500,
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)',
  backgroundColor: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  outline: 'none',
  marginTop: 4,
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 'var(--text-sm)',
  color: 'var(--color-text-muted)',
  marginTop: 4,
}

const libRowBtnStyle: React.CSSProperties = {
  flex: 1,
  textAlign: 'left',
  background: 'none',
  border: 0,
  padding: '11px 0',
  fontSize: 'var(--text-base)',
  cursor: 'pointer',
  color: 'var(--color-text-primary)',
  width: '100%',
}
