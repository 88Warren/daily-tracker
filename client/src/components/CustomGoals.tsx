import React, { useCallback, useEffect, useState } from 'react'
import { format } from 'date-fns'
import { Card } from './Card'
import { ProgressRing, RING_SIZE, RING_STROKE } from './ProgressRing'
import type { CardItem } from './CardGrid'
import { addGoalSession, getCustomGoals, logCustomGoal, removeLatestGoalSession, resetQuitGoal } from '../api/customGoals'
import { logMetric } from '../api/metrics'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { CustomGoal, GoalDirection, GoalDisplay } from '../types'
import { useWeightEntry } from './WeightInput'
import { formatWeight, formatWeightDiff } from '../utils/units'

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

  /** Count and amount goals: one session with its own amount */
  async function addSession(id: number, amount: number) {
    if (pending.has(id)) return
    setPending((s) => new Set(s).add(id))
    try {
      await addGoalSession(id, { date, amount })
      await load()
    } finally {
      setPending((s) => { const n = new Set(s); n.delete(id); return n })
    }
  }
  async function undoSession(id: number) {
    if (pending.has(id)) return
    setPending((s) => new Set(s).add(id))
    try {
      await removeLatestGoalSession(id, date)
      await load()
    } finally {
      setPending((s) => { const n = new Set(s); n.delete(id); return n })
    }
  }
  async function reset(id: number) {
    await resetQuitGoal(id)
    await load()
  }
  async function logWeight(kg: number) {
    await logMetric({ date, weight_kg: kg })
    await load()
  }
  return { goals, pending, log, addSession, undoSession, reset, logWeight }
}

// ── Visual (ring / bar / number) ──────────────────────────────────────────────
/** For a stay-under goal: how much is left, or how far over the limit you are. */
function limitText(value: number, target: number, unit: string): { text: string; over: boolean } {
  const u = unit ? ` ${unit}` : ''
  return value > target
    ? { text: `Over by ${round1(value - target)}${u}`, over: true }
    : { text: `${round1(target - value)}${u} left`, over: false }
}
function GoalVisual({ display, value, target, unit, direction = 'above' }: {
  display: GoalDisplay
  value: number
  target: number
  unit: string
  direction?: GoalDirection
}) {
  const shown = round1(value)
  const limit = direction === 'below' ? limitText(value, target, unit) : null
  const note = limit && (
    <div style={{ textAlign: 'center', fontSize: 'var(--text-xs)', marginTop: 4, color: limit.over ? 'var(--color-warning)' : 'var(--color-text-muted)', fontWeight: limit.over ? 600 : 400 }}>
      {limit.text}
    </div>
  )
  if (display === 'ring') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <ProgressRing value={shown} max={target} size={RING_SIZE} strokeWidth={RING_STROKE} over={!!limit?.over} />
        </div>
        {note}
      </div>
    )
  }
  const text = (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
      <span style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, lineHeight: 1, color: limit?.over ? 'var(--color-warning)' : undefined }}>{shown}</span>
      <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>{direction === 'below' ? 'limit' : '/'} {target}{unit ? ` ${unit}` : ''}</span>
    </div>
  )
  if (display === 'number') return <div style={{ padding: '8px 0 14px' }}>{text}{limit && <div style={{ fontSize: 'var(--text-xs)', marginTop: 4, color: limit.over ? 'var(--color-warning)' : 'var(--color-text-muted)' }}>{limit.text}</div>}</div>
  const pct = Math.min(100, (value / target) * 100)
  return (
    <div style={{ padding: '8px 0 14px' }}>
      <div style={{ marginBottom: 8 }}>{text}</div>
      <div style={{ height: 6, borderRadius: 3, backgroundColor: 'var(--color-border)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${pct}%`, backgroundColor: limit?.over ? 'var(--color-warning)' : 'var(--color-accent)', borderRadius: 3, transition: 'width var(--transition-fast)' }} />
      </div>
      {limit && <div style={{ fontSize: 'var(--text-xs)', marginTop: 6, color: limit.over ? 'var(--color-warning)' : 'var(--color-text-muted)' }}>{limit.text}</div>}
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

function GoalCard({ title, subtitle, display, value, target, unit, controls, pending, direction }: {
  title: string
  subtitle?: string
  display: GoalDisplay
  value: number
  target: number
  unit: string
  controls?: React.ReactNode
  pending?: boolean
  direction?: GoalDirection
}) {
  return (
    <Card style={{ opacity: pending ? 0.65 : 1, transition: 'opacity var(--transition-fast)' }}>
      <div style={{ padding: '10px 0 12px' }}>
        <div style={cardTitle}>{title}</div>
        {subtitle && (
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{subtitle}</div>
        )}
      </div>
      <GoalVisual display={display} value={value} target={target} unit={unit} direction={direction} />
      {controls}
    </Card>
  )
}

// ── Count and amount goals ────────────────────────────────────────────────────

function Bar({ value, target, unit }: { value: number; target: number; unit: string }) {
  const pct = Math.min(100, target > 0 ? (value / target) * 100 : 0)
  return (
    <div style={{ padding: '0 0 12px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
        <span style={{ fontSize: 'var(--text-xl)', fontWeight: 700, lineHeight: 1 }}>{round1(value)}</span>
        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>/ {round1(target)} {unit}{value >= target ? ' ✓' : ''}</span>
      </div>
      <div style={{ height: 6, borderRadius: 3, backgroundColor: 'var(--color-border)', overflow: 'hidden', marginTop: 6 }}>
        <div style={{ height: '100%', width: `${pct}%`, backgroundColor: 'var(--color-accent)', borderRadius: 3, transition: 'width var(--transition-fast)' }} />
      </div>
    </div>
  )
}

/** Add a session with the amount it took this time, or take the latest one of today away. */
function SessionControls({ goal, pending, onAdd, onUndo }: {
  goal: CustomGoal
  pending: boolean
  onAdd: (amount: number) => void
  onUndo: () => void
}) {
  const [input, setInput] = useState('')
  const n = input.trim() === '' ? 0 : parseFloat(input)
  const valid = !isNaN(n) && n >= 0
  const unit = goal.amount_unit ?? ''
  const submit = () => { if (valid && !pending) { onAdd(n); setInput('') } }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <input
        type="number" min={0} inputMode="decimal" value={input} disabled={pending}
        onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()}
        placeholder={unit ? `This time, ${unit}` : 'This time'} aria-label={unit ? `Amount this time, ${unit}` : 'Amount this time'}
        style={inputStyle}
        onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }}
        onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }}
      />
      <button onClick={submit} disabled={pending || !valid} style={{ ...btnGold, opacity: valid && !pending ? 1 : 0.5, cursor: valid && !pending ? 'pointer' : 'not-allowed' }}>
        Add session
      </button>
      {goal.today_value > 0 && (
        <button onClick={onUndo} disabled={pending} style={{ ...btnGoldOutline, cursor: pending ? 'not-allowed' : 'pointer' }}>
          Undo last session
        </button>
      )}
    </div>
  )
}

function BothCard({ title, subtitle, count, countTarget, countUnit, amount, amountTarget, amountUnit, controls, pending }: {
  title: string
  subtitle?: string
  count: number
  countTarget: number
  countUnit: string
  amount: number
  amountTarget: number
  amountUnit: string
  controls?: React.ReactNode
  pending?: boolean
}) {
  return (
    <Card style={{ opacity: pending ? 0.65 : 1, transition: 'opacity var(--transition-fast)' }}>
      <div style={{ padding: '10px 0 12px' }}>
        <div style={cardTitle}>{title}</div>
        {subtitle && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{subtitle}</div>}
      </div>
      <Bar value={count} target={countTarget} unit={countUnit || 'sessions'} />
      <Bar value={amount} target={amountTarget} unit={amountUnit} />
      {controls}
    </Card>
  )
}

export type CustomGoalsState = ReturnType<typeof useCustomGoals>

const customId = (g: CustomGoal) => `custom:${g.id}`

function loggableCard(g: CustomGoal, c: CustomGoalsState, value: number, target: number, subtitle?: string): CardItem {
  const isPending = c.pending.has(g.id)
  if (g.input_type === 'both') {
    return {
      id: customId(g),
      node: (
        <BothCard
          title={g.label} subtitle={subtitle} pending={isPending}
          count={g.current} countTarget={g.target} countUnit={g.unit}
          amount={g.amount_current ?? 0} amountTarget={g.amount_target ?? 0} amountUnit={g.amount_unit ?? ''}
          controls={<SessionControls goal={g} pending={isPending} onAdd={(a) => c.addSession(g.id, a)} onUndo={() => c.undoSession(g.id)} />}
        />
      ),
    }
  }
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
        direction={g.direction}
        pending={isPending}
        controls={<GoalControls goal={g} pending={isPending} onLog={(p) => c.log(g.id, p)} />}
      />
    ),
  }
}

// ── Quit, mood and body weight cards ──────────────────────────────────────────
const MOODS = [
  { value: 1, face: '😞', name: 'Awful' },
  { value: 2, face: '😕', name: 'Bad' },
  { value: 3, face: '😐', name: 'Okay' },
  { value: 4, face: '🙂', name: 'Good' },
  { value: 5, face: '😄', name: 'Great' },
]

function MoodCard({ goal, pending, onLog }: { goal: CustomGoal; pending: boolean; onLog: (value: number) => void }) {
  const chosen = goal.today_value
  return (
    <Card style={{ opacity: pending ? 0.65 : 1, transition: 'opacity var(--transition-fast)' }}>
      <div style={{ padding: '10px 0 12px' }}>
        <div style={cardTitle}>{goal.label}</div>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>
          {chosen > 0 ? `Today: ${MOODS[chosen - 1]?.name ?? ''}` : 'How are you today?'}
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between' }}>
        {MOODS.map((m) => (
          <button
            key={m.value}
            onClick={() => onLog(chosen === m.value ? 0 : m.value)}
            disabled={pending}
            aria-label={`${m.name}, ${m.value} of 5`}
            aria-pressed={chosen === m.value}
            style={{
              flex: '1 1 0', minWidth: 0, fontSize: '1.4rem', lineHeight: 1, padding: '8px 0', borderRadius: 'var(--radius-lg)', cursor: pending ? 'not-allowed' : 'pointer',
              border: chosen === m.value ? '2px solid var(--color-accent)' : '1px solid var(--color-border)',
              backgroundColor: chosen === m.value ? 'var(--color-accent-light)' : 'transparent',
              opacity: chosen && chosen !== m.value ? 0.45 : 1,
            }}
          >
            {m.face}
          </button>
        ))}
      </div>
    </Card>
  )
}

function QuitCard({ goal, onReset }: { goal: CustomGoal; onReset: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const days = goal.quit_days ?? 0
  const best = goal.best_days ?? days
  async function slip() {
    if (!window.confirm(`Start again from today? Your best run, ${best} ${best === 1 ? 'day' : 'days'}, is kept.`)) return
    setBusy(true)
    try { await onReset() } finally { setBusy(false) }
  }
  return (
    <Card style={{ opacity: busy ? 0.65 : 1 }}>
      <div style={{ padding: '10px 0 12px' }}>
        <div style={cardTitle}>{goal.label}</div>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>
          {days === 1 ? 'day' : 'days'} since you stopped
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}>
        <ProgressRing value={days} max={goal.target} size={RING_SIZE} strokeWidth={RING_STROKE} />
      </div>
      <div style={{ textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 12 }}>
        Best run {best} {best === 1 ? 'day' : 'days'}
      </div>
      <button onClick={slip} disabled={busy} style={{ ...btnGoldOutline, cursor: busy ? 'not-allowed' : 'pointer' }}>I slipped</button>
    </Card>
  )
}

function WeightCard({ goal, onLog }: { goal: CustomGoal; onLog: (kg: number) => Promise<void> }) {
  // Weights are kept in kg and shown in the chosen unit
  const entry = useWeightEntry()
  const unit = entry.unit
  const [busy, setBusy] = useState(false)
  const latest = goal.latest_weight ?? null
  const start = goal.start_value ?? latest
  const kg = entry.kg ?? NaN
  const valid = !isNaN(kg) && kg >= 20 && kg <= 400
  // 0 at the starting weight, 1 at the target, whichever way the weight needs to move
  const progress = latest !== null && start !== null && start !== goal.target
    ? Math.max(0, Math.min(1, (start - latest) / (start - goal.target)))
    : 0
  const reached = latest !== null && (goal.direction === 'below' ? latest <= goal.target : latest >= goal.target)
  const away = latest === null ? null : formatWeightDiff(latest - goal.target, unit)
  async function save() {
    if (!valid || busy) return
    setBusy(true)
    try { await onLog(kg); entry.clear() } finally { setBusy(false) }
  }
  return (
    <Card style={{ opacity: busy ? 0.65 : 1 }}>
      <div style={{ padding: '10px 0 8px' }}>
        <div style={cardTitle}>{goal.label}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
        <span style={{ fontSize: unit === 'st' ? 'var(--text-xl)' : 'var(--text-2xl)', fontWeight: 700, lineHeight: 1 }}>{latest !== null ? formatWeight(latest, unit) : '–'}</span>
        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>now · goal {formatWeight(goal.target, unit)}</span>
      </div>
      <div style={{ height: 6, borderRadius: 3, backgroundColor: 'var(--color-border)', overflow: 'hidden', margin: '10px 0 6px' }}>
        <div style={{ height: '100%', width: `${progress * 100}%`, backgroundColor: 'var(--color-accent)', borderRadius: 3, transition: 'width var(--transition-fast)' }} />
      </div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 12 }}>
        {latest === null ? 'Log your weight to start' : reached ? 'Goal reached' : `${away} to go`}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {entry.fields({ style: { ...inputStyle, minWidth: 0 }, onEnter: save, label: "Today's weight", placeholder: `Today, ${unit}` })}
        </div>
        <button onClick={save} disabled={!valid || busy} style={{ ...btnGold, width: 'auto', padding: '10px 14px', opacity: valid && !busy ? 1 : 0.5 }}>Save</button>
      </div>
    </Card>
  )
}

function specialCard(g: CustomGoal, c: CustomGoalsState): CardItem | null {
  if (g.input_type === 'mood') {
    return { id: customId(g), node: <MoodCard goal={g} pending={c.pending.has(g.id)} onLog={(v) => c.log(g.id, { value: v })} /> }
  }
  if (g.input_type === 'quit') return { id: customId(g), node: <QuitCard goal={g} onReset={() => c.reset(g.id)} /> }
  if (g.input_type === 'weight') return { id: customId(g), node: <WeightCard goal={g} onLog={c.logWeight} /> }
  return null
}

/** A goal filled in by a shorter goal (a weekly one by a daily one): it shows the total and is logged on the shorter goal. */
function fedCard(g: CustomGoal, subtitle?: string): CardItem {
  return {
    id: customId(g),
    node: (
      <GoalCard
        title={g.label}
        subtitle={[subtitle, `from ${g.fed_by_label ?? 'another goal'}`].filter(Boolean).join(', ')}
        display={g.display}
        value={g.current}
        target={g.target}
        unit={g.unit}
        direction={g.direction}
      />
    ),
  }
}

/** Today: your daily goals, which you log here. */
export function customDayItems(c: CustomGoalsState): CardItem[] {
  return c.goals.filter((g) => g.period === 'day').map((g) => specialCard(g, c) ?? loggableCard(g, c, g.current, g.target))
}

/** Week: daily goals shown as a weekly total, then weekly goals you log here. */
export function customWeekItems(c: CustomGoalsState): CardItem[] {
  // A daily goal that fills in a weekly goal is already counted on that weekly card
  const feeds = new Set(c.goals.map((g) => g.fed_by_id).filter((id): id is number => id !== null))
  const rolledUp: CardItem[] = c.goals
    .filter((g) => g.period === 'day' && g.rollup && !feeds.has(g.id))
    .map((g) => ({
      id: customId(g),
      node: g.input_type === 'both' ? (
        <BothCard
          title={g.label} subtitle="Daily goal, this week"
          count={g.week_total ?? 0} countTarget={g.week_target ?? g.target * 7} countUnit={g.unit}
          amount={g.week_amount ?? 0} amountTarget={g.week_amount_target ?? (g.amount_target ?? 0) * 7} amountUnit={g.amount_unit ?? ''}
        />
      ) : (
        <GoalCard
          title={g.label}
          subtitle="Daily goal, this week"
          display={g.display}
          value={g.week_total ?? 0}
          target={g.week_target ?? g.target * 7}
          unit={g.unit}
          direction={g.direction}
        />
      ),
    }))
  const weekly = c.goals.filter((g) => g.period === 'week').map((g) => (g.fed_by_id !== null ? fedCard(g) : loggableCard(g, c, g.current, g.target)))
  return [...rolledUp, ...weekly]
}

/** Month: your monthly goals, which you log here, then yearly goals (manual ones can be logged here; fed ones show this month's amount). */
export function customMonthItems(c: CustomGoalsState): CardItem[] {
  const monthly = c.goals.filter((g) => g.period === 'month').map((g) => (g.fed_by_id !== null ? fedCard(g, 'This month') : loggableCard(g, c, g.current, g.target, 'This month')))
  const yearly = c.goals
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
  return [...monthly, ...yearly]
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
