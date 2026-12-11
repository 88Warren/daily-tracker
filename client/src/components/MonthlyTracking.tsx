import { useEffect, useState } from 'react'
import { Card } from './Card'
import { ProgressRing, RING_SIZE, RING_STROKE } from './ProgressRing'
import { ServerNotice } from './CardGrid'
import type { CardItem } from './CardGrid'
import { getYearlyGoals, addYearlyEntry } from '../api/goals'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { YearlyGoal } from '../types'

const TRACKED_KEYS = ['trelai_parkrun', 'tourist_parkrun']

export function useMonthlyTracking() {
  const year = new Date().getFullYear()
  const [goals, setGoals] = useState<YearlyGoal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [pending, setPending] = useState<Set<string>>(new Set())

  async function load() {
    try {
      const data = await getYearlyGoals(year)
      setGoals(data.goals.filter((g) => TRACKED_KEYS.includes(g.goal_key)))
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  async function add(goalKey: string, value: number) {
    if (pending.has(goalKey)) return
    setPending((s) => new Set(s).add(goalKey))
    setGoals((prev) => prev.map((g) =>
      g.goal_key === goalKey ? { ...g, current: Math.max(0, g.current + value) } : g,
    ))
    try {
      await addYearlyEntry({ goal_key: goalKey, value })
      await load()
    } catch {
      setGoals((prev) => prev.map((g) =>
        g.goal_key === goalKey ? { ...g, current: g.current - value } : g,
      ))
    } finally {
      setPending((s) => { const n = new Set(s); n.delete(goalKey); return n })
    }
  }

  return { goals, loading, error, pending, add }
}

export type MonthlyTrackingState = ReturnType<typeof useMonthlyTracking>

export function trackingItems(t: MonthlyTrackingState): CardItem[] {
  if (t.error) return [{ id: 'month:tracking_error', size: 'full', node: <ServerNotice /> }]
  return t.goals.map((goal) => ({
    id: `month:${goal.goal_key}`,
    node: (
      <TrackingCard
        goal={goal}
        isPending={t.pending.has(goal.goal_key)}
        onAdd={() => t.add(goal.goal_key, 1)}
        onRemove={() => t.add(goal.goal_key, -1)}
      />
    ),
  }))
}

function TrackingCard({ goal, isPending, onAdd, onRemove }: {
  goal: YearlyGoal
  isPending: boolean
  onAdd: () => void
  onRemove: () => void
}) {
  const cantDecrease = isPending || goal.current <= 0
  return (
    <Card style={{ opacity: isPending ? 0.65 : 1, transition: 'opacity var(--transition-fast)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '10px 0 12px' }}>
        <span style={cardTitle}>{goal.label}</span>
      </div>

      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
        <ProgressRing value={goal.current} max={goal.target} size={RING_SIZE} strokeWidth={RING_STROKE} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button
          onClick={onRemove}
          disabled={cantDecrease}
          style={{ ...btnGoldOutline, opacity: cantDecrease ? 0.4 : 1, cursor: cantDecrease ? 'not-allowed' : 'pointer' }}
        >
          −
        </button>
        <button
          onClick={onAdd}
          disabled={isPending}
          style={{ ...btnGold, opacity: isPending ? 0.65 : 1, cursor: isPending ? 'not-allowed' : 'pointer' }}
        >
          +
        </button>
      </div>
    </Card>
  )
}
