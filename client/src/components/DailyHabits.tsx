import React, { useEffect, useState } from 'react'
import { format } from 'date-fns'
import {
  Dumbbell, Droplets, Wine, WineOff, Flame, Ruler, Activity,
} from 'lucide-react'
import { Card } from './Card'
import { getDailyLogs, upsertLog } from '../api/logs'
import type { HabitLog } from '../types'

interface DailyHabitsProps {
  date?: string
}

interface HabitDef {
  key: string
  label: string
  icon: React.ReactNode
  type: 'toggle' | 'counter' | 'value'
  unit?: string
  step?: number
  target?: number
  targetMax?: number
  color?: string
  description?: string
}

const HABITS: HabitDef[] = [
  {
    key: 'water_ml',
    label: 'Water',
    icon: <Droplets size={16} />,
    type: 'counter',
    unit: 'ml',
    step: 250,
    target: 2500,
    targetMax: 2500,
    color: 'var(--color-accent)',
    description: '250 ml increments',
  },
  {
    key: 'pressups',
    label: 'Press-ups',
    icon: <Activity size={16} />,
    type: 'counter',
    unit: 'reps',
    step: 10,
    target: 50,
    targetMax: 50,
    color: 'var(--color-accent)',
    description: '10 rep increments',
  },
  {
    key: 'drink_free',
    label: 'Drink-free day',
    icon: <WineOff size={16} />,
    type: 'toggle',
    color: 'var(--color-success)',
    description: 'No alcohol today',
  },
  {
    key: 'alcohol_units',
    label: 'Alcohol units',
    icon: <Wine size={16} />,
    type: 'value',
    unit: 'units',
    color: 'var(--color-warning)',
    description: 'Enter units consumed',
  },
  {
    key: 'weights_session',
    label: 'Weights session',
    icon: <Dumbbell size={16} />,
    type: 'toggle',
    color: 'var(--color-accent)',
    description: 'Completed a gym session',
  },
  {
    key: 'protein_g',
    label: 'Protein',
    icon: <Flame size={16} />,
    type: 'value',
    unit: 'g',
    target: 140,
    targetMax: 150,
    color: '#f97316',
    description: '140–150 g target',
  },
  {
    key: 'calories',
    label: 'Calories',
    icon: <Droplets size={16} />,
    type: 'value',
    unit: 'kcal',
    target: 2400,
    color: 'var(--color-accent)',
    description: '~2400 kcal target',
  },
  {
    key: 'run_miles',
    label: 'Run',
    icon: <Ruler size={16} />,
    type: 'value',
    unit: 'mi',
    color: 'var(--color-accent)',
    description: 'Miles run today',
  },
  {
    key: 'walk_miles',
    label: 'Walk',
    icon: <Ruler size={16} />,
    type: 'value',
    unit: 'mi',
    color: 'var(--color-success)',
    description: 'Miles walked today',
  },
]

function getLogValue(logs: HabitLog[], key: string): number | null {
  const log = logs.find((l) => l.habit_key === key)
  return log ? log.value : null
}

export function DailyHabits({ date }: DailyHabitsProps) {
  const today = date || format(new Date(), 'yyyy-MM-dd')
  const [logs, setLogs] = useState<HabitLog[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set())
  const [valueInputs, setValueInputs] = useState<Record<string, string>>({})

  useEffect(() => {
    setLoading(true)
    setError(false)
    getDailyLogs(today)
      .then((r) => setLogs(r.logs))
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [today])

  async function handleToggle(key: string) {
    if (pendingKeys.has(key)) return
    const current = getLogValue(logs, key)
    const newValue = current === 1 ? 0 : 1

    setPendingKeys((s) => new Set(s).add(key))
    setLogs((prev) => {
      const existing = prev.find((l) => l.habit_key === key)
      if (existing) return prev.map((l) => l.habit_key === key ? { ...l, value: newValue } : l)
      return [...prev, { id: -1, date: today, habit_key: key, value: newValue, created_at: '' }]
    })

    if (key === 'drink_free' && newValue === 1) {
      setLogs((prev) => prev.filter((l) => l.habit_key !== 'alcohol_units'))
      await upsertLog({ date: today, habit_key: 'alcohol_units', value: 0 })
    }

    await upsertLog({ date: today, habit_key: key, value: newValue })
    const r = await getDailyLogs(today)
    setLogs(r.logs)
    setPendingKeys((s) => { const n = new Set(s); n.delete(key); return n })
  }

  async function handleValueSubmit(key: string) {
    const raw = valueInputs[key]
    if (!raw) return
    const value = parseFloat(raw)
    if (isNaN(value)) return

    setPendingKeys((s) => new Set(s).add(key))
    setLogs((prev) => {
      const existing = prev.find((l) => l.habit_key === key)
      if (existing) return prev.map((l) => l.habit_key === key ? { ...l, value } : l)
      return [...prev, { id: -1, date: today, habit_key: key, value, created_at: '' }]
    })
    setValueInputs((v) => ({ ...v, [key]: '' }))

    if (key === 'alcohol_units' && value > 0) {
      setLogs((prev) => prev.map((l) => l.habit_key === 'drink_free' ? { ...l, value: 0 } : l))
      await upsertLog({ date: today, habit_key: 'drink_free', value: 0 })
    }

    await upsertLog({ date: today, habit_key: key, value })
    const r = await getDailyLogs(today)
    setLogs(r.logs)
    setPendingKeys((s) => { const n = new Set(s); n.delete(key); return n })
  }

  async function handleCounterChange(key: string, step: number) {
    if (pendingKeys.has(key)) return
    const current = getLogValue(logs, key) ?? 0
    const next = Math.max(0, current + step)

    setPendingKeys((s) => new Set(s).add(key))
    setLogs((prev) => {
      const existing = prev.find((l) => l.habit_key === key)
      if (existing) return prev.map((l) => l.habit_key === key ? { ...l, value: next } : l)
      return [...prev, { id: -1, date: today, habit_key: key, value: next, created_at: '' }]
    })

    await upsertLog({ date: today, habit_key: key, value: next })
    const r = await getDailyLogs(today)
    setLogs(r.logs)
    setPendingKeys((s) => { const n = new Set(s); n.delete(key); return n })
  }

  return (
    <section>
      <Card>
        {/* Panel header */}
        <div style={panelHeaderStyle}>
          <h2 style={panelTitleStyle}>Today</h2>
        </div>

        {loading
          ? HABITS.map((h) => <SkeletonRow key={h.key} />)
          : error
          ? <ErrorRow />
          : HABITS.map((habit) => {
              const val = getLogValue(logs, habit.key)
              const isPending = pendingKeys.has(habit.key)

              return (
                <HabitRow
                  key={habit.key}
                  habit={habit}
                  value={val}
                  isPending={isPending}
                  inputValue={valueInputs[habit.key] || ''}
                  onInputChange={(v) => setValueInputs((prev) => ({ ...prev, [habit.key]: v }))}
                  onToggle={() => handleToggle(habit.key)}
                  onValueSubmit={() => handleValueSubmit(habit.key)}
                  onCounterChange={(step) => handleCounterChange(habit.key, step)}
                />
              )
            })
        }
      </Card>
    </section>
  )
}

// ── Sub-components ─────────────────────────────────────────────────────────────

interface HabitRowProps {
  habit: HabitDef
  value: number | null
  isPending: boolean
  inputValue: string
  onInputChange: (v: string) => void
  onToggle: () => void
  onValueSubmit: () => void
  onCounterChange: (step: number) => void
}

function HabitRow({
  habit, value, isPending, inputValue, onInputChange, onToggle, onValueSubmit, onCounterChange,
}: HabitRowProps) {
  const isLogged = value !== null && value !== 0
  const isActive = habit.type === 'toggle' && value === 1

  const hasTarget = habit.target != null
  const pct = hasTarget ? Math.min(100, ((value ?? 0) / habit.target!) * 100) : 0

  const getStatusColor = () => {
    if (!isLogged) return 'var(--color-text-muted)'
    if (habit.key === 'drink_free' && isActive) return 'var(--color-success)'
    if (habit.key === 'alcohol_units' && value !== null && value > 0) return 'var(--color-warning)'
    if (habit.key === 'protein_g' && value !== null) {
      if (value >= (habit.target || 0) && value <= (habit.targetMax || Infinity)) return 'var(--color-success)'
      if (value < (habit.target || 0)) return 'var(--color-warning)'
    }
    return habit.color || 'var(--color-accent)'
  }

  const getValueDisplay = () => {
    if (value === null || value === 0) return '—'
    if (habit.type === 'toggle') return isActive ? '✓' : '—'
    return `${value}${habit.unit ? ' ' + habit.unit : ''}`
  }

  return (
    <div
      style={{
        padding: '10px 0',
        borderTop: '1px solid var(--color-border)',
        opacity: isPending ? 0.65 : 1,
        transition: 'opacity var(--transition-fast)',
      }}
    >
      {/* Top row: label + current value */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 7 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--text-base)', fontWeight: 500 }}>
          <span style={{ color: habit.color || 'var(--color-accent)' }}>{habit.icon}</span>
          {habit.label}
        </span>
        <span style={{ fontWeight: 700, fontSize: 'var(--text-sm)', color: getStatusColor(), fontVariantNumeric: 'tabular-nums' }}>
          {getValueDisplay()}
          {hasTarget && value !== null && value > 0 && (
            <span style={{ fontWeight: 400, color: 'var(--color-text-muted)' }}>
              {' '}/ {habit.target} {habit.unit}
            </span>
          )}
        </span>
      </div>

      {/* Progress bar (for value habits with a target) */}
      {hasTarget && (
        <div
          style={{
            height: 6,
            borderRadius: 3,
            backgroundColor: 'var(--color-border)',
            overflow: 'hidden',
            marginBottom: 8,
          }}
        >
          <div
            style={{
              display: 'block',
              height: '100%',
              width: `${pct}%`,
              backgroundColor: habit.color || 'var(--color-accent)',
              borderRadius: 3,
              transition: 'width var(--transition-base)',
            }}
          />
        </div>
      )}

      {/* Action area */}
      {habit.type === 'toggle' ? (
        <ToggleButton active={isActive} onClick={onToggle} disabled={isPending} color={habit.color} />
      ) : habit.type === 'counter' ? (
        <CounterInput
          unit={habit.unit}
          value={value ?? 0}
          step={habit.step ?? 1}
          onChange={onCounterChange}
          disabled={isPending}
        />
      ) : (
        <ValueInput
          unit={habit.unit}
          value={inputValue}
          onChange={onInputChange}
          onSubmit={onValueSubmit}
          disabled={isPending}
        />
      )}
    </div>
  )
}

function ToggleButton({
  active, onClick, disabled, color,
}: {
  active: boolean
  onClick: () => void
  disabled: boolean
  color?: string
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 12px',
        borderRadius: 10,
        border: `1px solid ${active ? (color || 'var(--color-accent)') : 'var(--color-border)'}`,
        backgroundColor: active ? 'var(--color-surface-alt)' : 'var(--color-bg)',
        color: active ? (color || 'var(--color-accent-dark)') : 'var(--color-text-secondary)',
        fontSize: 'var(--text-sm)',
        fontWeight: 500,
        cursor: disabled ? 'not-allowed' : 'pointer',
        transition: 'all var(--transition-fast)',
      }}
    >
      {active ? '✓ Done' : 'Mark done'}
    </button>
  )
}

function ValueInput({
  unit, value, onChange, onSubmit, disabled,
}: {
  unit?: string
  value: string
  onChange: (v: string) => void
  onSubmit: () => void
  disabled: boolean
}) {
  return (
    <div style={{ display: 'flex', gap: 8 }}>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onSubmit()}
        placeholder={unit ? `Add ${unit}` : 'Enter value'}
        disabled={disabled}
        style={{
          flex: 1,
          padding: '8px 12px',
          border: '1px solid var(--color-border)',
          borderRadius: 10,
          fontSize: 'var(--text-base)',
          backgroundColor: 'var(--color-bg)',
          color: 'var(--color-text-primary)',
          outline: 'none',
          transition: 'border-color var(--transition-fast)',
        }}
        onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }}
        onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }}
      />
      <button
        onClick={onSubmit}
        disabled={disabled || !value}
        style={{
          padding: '8px 14px',
          borderRadius: 10,
          backgroundColor: 'var(--color-accent)',
          color: '#171717',
          fontSize: 'var(--text-sm)',
          fontWeight: 500,
          cursor: disabled || !value ? 'not-allowed' : 'pointer',
          opacity: !value ? 0.5 : 1,
          border: 'none',
          transition: 'opacity var(--transition-fast)',
        }}
      >
        Save
      </button>
    </div>
  )
}

function CounterInput({
  unit, value, step, onChange, disabled,
}: {
  unit?: string
  value: number
  step: number
  onChange: (step: number) => void
  disabled: boolean
}) {
  const positiveLabel = unit === 'ml' ? '+250 ml' : '+10'

  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <button
        onClick={() => onChange(-step)}
        disabled={disabled || value === 0}
        style={counterButtonStyle(disabled || value === 0)}
        aria-label={`Decrease ${unit || 'value'}`}
      >
        -
      </button>
      <button
        onClick={() => onChange(step)}
        disabled={disabled}
        style={{
          ...counterButtonStyle(disabled),
          backgroundColor: 'var(--color-accent)',
          color: '#171717',
          borderColor: 'transparent',
        }}
      >
        {positiveLabel}
      </button>
    </div>
  )
}

function counterButtonStyle(disabled: boolean): React.CSSProperties {
  return {
    border: '1px solid var(--color-border)',
    backgroundColor: 'var(--color-bg)',
    borderRadius: 10,
    padding: '6px 12px',
    fontSize: 'var(--text-sm)',
    fontWeight: 500,
    color: 'var(--color-text-secondary)',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
  }
}

function SkeletonRow() {
  return (
    <div
      style={{
        height: 60,
        borderTop: '1px solid var(--color-border)',
        animation: 'pulse 1.5s ease-in-out infinite',
      }}
    />
  )
}

function ErrorRow() {
  return (
    <div style={{ padding: '16px 0', borderTop: '1px solid var(--color-border)', color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>
      Server not reachable — start the server and refresh.
    </div>
  )
}

// Panel header styles (shared pattern from reference)
const panelHeaderStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
  padding: '10px 0 4px',
}

const panelTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 'var(--text-base)',
  fontWeight: 700,
}
