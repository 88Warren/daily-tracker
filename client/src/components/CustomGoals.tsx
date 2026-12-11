import React, { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import { Card } from './Card'
import { ProgressRing, RING_SIZE, RING_STROKE } from './ProgressRing'
import type { CardItem } from './CardGrid'
import { getCustomGoals, logCustomGoal } from '../api/customGoals'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { CustomGoal, GoalDisplay } from '../types'

const round1 = (n: number) => Math.round(n * 10) / 10

// ── Data hook ─────────────────────────────────────────────────────────────────

export function useCustomGoals() {
  const date = format(new Date(), 'yyyy-MM-dd')
  const [goals, setGoals] = useState<CustomGoal[]>([])
  const [pending, setPending] = useState<Set<number>>(new Set())

  const load = useCallback(
    () => getCustomGoals(date).then((r) => setGoals(r.goals)).catch(() => {}),
    [date],
  )

  useEffect(() => { load() }, [load])

  async function log(id: number, payload: { delta?: number; value?: number }) {
    if (pending.has(id)) return
    setPending((s) => new Set(s).add(id))
    try {
      await logCustomGoal(id, { date, ...payload })
      await load()
    } finally {
      setPending((s) => { const n = new Set(s); n.delete(id); return n })
    }
  }

  return { goals, pending, log }
}

// ── Visual (ring / bar / number) ──────────────────────────────────────────────

function GoalVisual({ display, value, target, unit }: {
  display: GoalDisplay
  value: number
  target: number
  unit: string
}) {
  const shown = round1(value)

  if (display === 'ring') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
        <ProgressRing value={shown} max={target} size={RING_SIZE} strokeWidth={RING_STROKE} />
      </div>
    )
  }

  const text = (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
      <span style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, lineHeight: 1 }}>{shown}</span>
      <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>/ {target}{unit ? ` ${unit}` : ''}</span>
    </div>
  )

  if (display === 'number') return <div style={{ padding: '8px 0 14px' }}>{text}</div>

  const pct = Math.min(100, (value / target) * 100)
  return (
    <div style={{ padding: '8px 0 14px' }}>
      <div style={{ marginBottom: 8 }}>{text}</div>
      <div style={{ height: 6, borderRadius: 3, backgroundColor: 'var(--color-border)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${pct}%`, backgroundColor: 'var(--color-accent)', borderRadius: 3, transition: 'width var(--transition-fast)' }} />
      </div>
    </div>
  )
}

// ── Controls (counter / toggle / value) ───────────────────────────────────────

function GoalControls({ goal, pending, onLog }: {
  goal: CustomGoal
  pending: boolean
  onLog: (payload: { delta?: number; value?: number }) => void
}) {
  const [input, setInput] = useState('')

  if (goal.input_type === 'toggle') {
    const on = goal.today_value > 0
    return (
      <button
        onClick={() => onLog({ value: on ? 0 : 1 })}
        disabled={pending}
        style={{ ...(on ? btnGoldOutline : btnGold), opacity: pending ? 0.65 : 1, cursor: pending ? 'not-allowed' : 'pointer' }}
      >
        {on ? 'Done' : 'Mark done'}
      </button>
    )
  }

  if (goal.input_type === 'value') {
    const n = parseFloat(input)
    const valid = !isNaN(n) && n !== 0
    const submit = () => { if (valid) { onLog({ delta: n }); setInput('') } }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <input
          type="number"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          placeholder={goal.unit ? `Add ${goal.unit}` : 'Add amount'}
          disabled={pending}
          style={inputStyle}
          onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }}
          onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }}
        />
        <button
          onClick={submit}
          disabled={pending || !valid}
          style={{ ...btnGold, opacity: valid && !pending ? 1 : 0.5, cursor: valid && !pending ? 'pointer' : 'not-allowed' }}
        >
          Add
        </button>
      </div>
    )
  }

  const label = `${goal.step}${goal.unit ? ` ${goal.unit}` : ''}`
  const cantDecrease = pending || goal.today_value <= 0
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
      <button
        onClick={() => onLog({ delta: -goal.step })}
        disabled={cantDecrease}
        style={{ ...btnGoldOutline, opacity: cantDecrease ? 0.4 : 1, cursor: cantDecrease ? 'not-allowed' : 'pointer' }}
        aria-label={`Remove ${label}`}
      >
        −{label}
      </button>
      <button
        onClick={() => onLog({ delta: goal.step })}
        disabled={pending}
        style={{ ...btnGold, opacity: pending ? 0.65 : 1, cursor: pending ? 'not-allowed' : 'pointer' }}
        aria-label={`Add ${label}`}
      >
        +{label}
      </button>
    </div>
  )
}

// ── Card ──────────────────────────────────────────────────────────────────────

function GoalCard({ title, subtitle, display, value, target, unit, controls, pending }: {
  title: string
  subtitle?: string
  display: GoalDisplay
  value: number
  target: number
  unit: string
  controls?: React.ReactNode
  pending?: boolean
}) {
  return (
    <Card style={{ opacity: pending ? 0.65 : 1, transition: 'opacity var(--transition-fast)' }}>
      <div style={{ padding: '10px 0 12px' }}>
        <div style={cardTitle}>{title}</div>
        {subtitle && (
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{subtitle}</div>
        )}
      </div>
      <GoalVisual display={display} value={value} target={target} unit={unit} />
      {controls}
    </Card>
  )
}

export type CustomGoalsState = ReturnType<typeof useCustomGoals>

const customId = (g: CustomGoal) => `custom:${g.id}`

function loggableCard(g: CustomGoal, c: CustomGoalsState, value: number, target: number, subtitle?: string): CardItem {
  const isPending = c.pending.has(g.id)
  return {
    id: customId(g),
    node: (
      <GoalCard
        title={g.label}
        subtitle={subtitle}
        display={g.display}
        value={value}
        target={target}
        unit={g.unit}
        pending={isPending}
        controls={<GoalControls goal={g} pending={isPending} onLog={(p) => c.log(g.id, p)} />}
      />
    ),
  }
}

/** Today: your daily goals, which you log here. */
export function customDayItems(c: CustomGoalsState): CardItem[] {
  return c.goals.filter((g) => g.period === 'day').map((g) => loggableCard(g, c, g.current, g.target))
}

/** Week: daily goals shown as a weekly total, then weekly goals you log here. */
export function customWeekItems(c: CustomGoalsState): CardItem[] {
  const rolledUp: CardItem[] = c.goals
    .filter((g) => g.period === 'day' && g.rollup)
    .map((g) => ({
      id: customId(g),
      node: (
        <GoalCard
          title={g.label}
          subtitle="Daily goal, this week"
          display={g.display}
          value={g.week_total ?? 0}
          target={g.week_target ?? g.target * 7}
          unit={g.unit}
        />
      ),
    }))
  const weekly = c.goals.filter((g) => g.period === 'week').map((g) => loggableCard(g, c, g.current, g.target))
  return [...rolledUp, ...weekly]
}

/** Month: yearly goals. Manual ones can be logged here; fed ones show this month's amount. */
export function customMonthItems(c: CustomGoalsState): CardItem[] {
  return c.goals
    .filter((g) => g.period === 'year')
    .map((g) => {
      const month = round1(g.month_total ?? 0)
      const amount = `${month}${g.unit ? ` ${g.unit}` : ''} this month`
      if (g.fed_by_id === null) return loggableCard(g, c, g.current, g.target, amount)
      return {
        id: customId(g),
        node: (
          <GoalCard
            title={g.label}
            subtitle={`${amount}, from ${g.fed_by_label ?? 'another goal'}`}
            display={g.display}
            value={g.current}
            target={g.target}
            unit={g.unit}
          />
        ),
      }
    })
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)',
  backgroundColor: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  outline: 'none',
  fontFamily: 'var(--font-sans)',
  transition: 'border-color var(--transition-fast)',
}
