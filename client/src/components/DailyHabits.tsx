import { useEffect, useState } from 'react'
import { format } from 'date-fns'
import { Card } from './Card'
import { ProgressRing, RING_SIZE, RING_STROKE } from './ProgressRing'
import { ServerNotice } from './CardGrid'
import type { CardItem } from './CardGrid'
import { getDailyLogs, upsertLog } from '../api/logs'
import { getSettings } from '../api/settings'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { HabitLog } from '../types'

export interface CounterDef {
  id: string
  key: string
  label: string
  unit: string
  step: number
  defaultTarget: number
}

/** Water is logged on the Food page, as part of the day's food log. */
export const WATER: CounterDef = { id: 'food:water', key: 'water_ml', label: 'Water', unit: 'ml', step: 500, defaultTarget: 2500 }

const COUNTERS: CounterDef[] = [
  { id: 'day:pressups', key: 'pressups', label: 'Press-ups', unit: 'reps', step: 10, defaultTarget: 50 },
]

const WEIGHTS_KEY = 'weights_session'

// ── Data ──────────────────────────────────────────────────────────────────────

export function useDailyHabits(date?: string) {
  const today = date || format(new Date(), 'yyyy-MM-dd')
  const [logs, setLogs] = useState<HabitLog[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set())
  // Targets come from Settings; the defaults above apply until they load
  const [targets, setTargets] = useState<Record<string, number>>({})

  useEffect(() => {
    getSettings()
      .then((r) => {
        // A target that is not set is left out, so a goal stays optional (water has none until you set one)
        const t: Record<string, number> = {}
        if (r.settings.water_target != null) t.water_ml = r.settings.water_target
        if (r.settings.pressups_target != null) t.pressups = r.settings.pressups_target
        setTargets(t)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    setLoading(true)
    setError(false)
    getDailyLogs(today)
      .then((r) => setLogs(r.logs))
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [today])

  const valueOf = (key: string) => logs.find((l) => l.habit_key === key)?.value ?? 0

  async function setValue(key: string, next: number) {
    if (pendingKeys.has(key)) return
    setPendingKeys((s) => new Set(s).add(key))
    setLogs((prev) =>
      prev.some((l) => l.habit_key === key)
        ? prev.map((l) => (l.habit_key === key ? { ...l, value: next } : l))
        : [...prev, { id: -1, date: today, habit_key: key, value: next, created_at: '' }],
    )
    try {
      await upsertLog({ date: today, habit_key: key, value: next })
      setLogs((await getDailyLogs(today)).logs)
    } catch {
      getDailyLogs(today).then((r) => setLogs(r.logs)).catch(() => {})
    } finally {
      setPendingKeys((s) => { const n = new Set(s); n.delete(key); return n })
    }
  }

  return {
    loading,
    error,
    pendingKeys,
    targets,
    valueOf,
    changeCounter: (key: string, step: number) => setValue(key, Math.max(0, valueOf(key) + step)),
    toggle: (key: string) => setValue(key, valueOf(key) === 1 ? 0 : 1),
  }
}

export type DailyHabitsState = ReturnType<typeof useDailyHabits>

// ── Cards ─────────────────────────────────────────────────────────────────────

export function habitItems(h: DailyHabitsState): CardItem[] {
  if (h.error) return [{ id: 'day:habits_error', size: 'full', node: <ServerNotice /> }]

  const counters = COUNTERS.map((def) => ({
    id: def.id,
    node: (
      <CounterCard
        def={def}
        target={h.targets[def.key] ?? def.defaultTarget}
        value={h.valueOf(def.key)}
        isPending={h.pendingKeys.has(def.key)}
        onChange={(step) => h.changeCounter(def.key, step)}
      />
    ),
  }))

  const weights: CardItem = {
    id: 'day:weights',
    node: (
      <WeightsCard
        done={h.valueOf(WEIGHTS_KEY) === 1}
        isPending={h.pendingKeys.has(WEIGHTS_KEY)}
        onToggle={() => h.toggle(WEIGHTS_KEY)}
      />
    ),
  }

  return [...counters, weights]
}

export function CounterCard({ def, target, value, isPending, locked = false, onChange }: {
  def: CounterDef
  /** No target means no goal: the amount is shown as a number, without a ring. */
  target?: number
  value: number
  isPending: boolean
  /** The day is saved, so the amount cannot change. */
  locked?: boolean
  onChange: (step: number) => void
}) {
  const cantDecrease = isPending || locked || value === 0
  return (
    <Card style={{ display: 'flex', flexDirection: 'column', opacity: isPending ? 0.65 : 1, transition: 'opacity var(--transition-fast)' }}>
      <div style={{ padding: '10px 0 12px' }}>
        <span style={cardTitle}>{def.label}</span>
      </div>
      {/* The ring sits under the title and the buttons stay at the bottom, like the other cards */}
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
        {target ? (
          <ProgressRing value={value} max={target} size={RING_SIZE} strokeWidth={RING_STROKE} />
        ) : (
          <div style={{ height: RING_SIZE, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            <span style={{ fontSize: '2rem', fontWeight: 700, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', marginTop: 4 }}>{def.unit}</span>
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 'auto' }}>
        <button
          onClick={() => onChange(-def.step)}
          disabled={cantDecrease}
          style={{ ...btnGoldOutline, opacity: cantDecrease ? 0.4 : 1, cursor: cantDecrease ? 'not-allowed' : 'pointer' }}
          aria-label={`Remove ${def.step} ${def.unit} of ${def.label.toLowerCase()}`}
        >
          {/* The unit is left off so the label fits a narrow card on a phone */}
          −{def.step}
        </button>
        <button
          onClick={() => onChange(def.step)}
          disabled={isPending || locked}
          style={{ ...btnGold, opacity: isPending || locked ? 0.4 : 1, cursor: isPending || locked ? 'not-allowed' : 'pointer' }}
          aria-label={`Add ${def.step} ${def.unit} of ${def.label.toLowerCase()}`}
        >
          +{def.step}
        </button>
      </div>
    </Card>
  )
}

function WeightsCard({ done, isPending, onToggle }: {
  done: boolean
  isPending: boolean
  onToggle: () => void
}) {
  return (
    <Card style={{ display: 'flex', flexDirection: 'column', opacity: isPending ? 0.65 : 1, transition: 'opacity var(--transition-fast)' }}>
      <div style={{ padding: '10px 0 12px' }}>
        <span style={cardTitle}>Weights session</span>
      </div>
      {/* The same ring as the other cards, with a tick in it once the session is done */}
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
        <ProgressRing value={done ? 1 : 0} max={1} size={RING_SIZE} strokeWidth={RING_STROKE} hideMax display={done ? '✓' : '–'} />
      </div>
      <button
        onClick={onToggle}
        disabled={isPending}
        style={{ ...(done ? btnGoldOutline : btnGold), marginTop: 'auto', cursor: isPending ? 'not-allowed' : 'pointer' }}
      >
        {done ? 'Done' : 'Mark done'}
      </button>
    </Card>
  )
}
