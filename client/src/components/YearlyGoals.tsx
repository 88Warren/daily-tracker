import { useEffect, useRef, useState } from 'react'
import confetti from 'canvas-confetti'
import { Card } from './Card'
import { ProgressBar } from './ProgressBar'
import { ServerNotice } from './CardGrid'
import type { CardItem } from './CardGrid'
import { getYearlyGoals } from '../api/goals'
import { getCustomGoals } from '../api/customGoals'
import { cardTitle } from '../styles/buttons'
import type { YearlyGoal } from '../types'

export function useYearlyGoals() {
  const year = new Date().getFullYear()
  const [goals, setGoals] = useState<YearlyGoal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const prevGoalsRef = useRef<YearlyGoal[]>([])

  useEffect(() => {
    Promise.all([getYearlyGoals(year), getCustomGoals()])
      .then(([builtIn, custom]) => {
        // Your own yearly goals use the same card as the built-in ones
        const customYearly: YearlyGoal[] = custom.goals
          .filter((g) => g.period === 'year')
          .map((g) => ({
            id: g.id,
            year,
            goal_key: `custom_${g.id}`,
            target: g.target,
            direction: g.direction,
            label: g.label,
            unit: g.unit,
            q1: g.q1,
            q2: g.q2,
            q3: g.q3,
            q4: g.q4,
            current: g.current,
          }))
        const all = [...builtIn.goals, ...customYearly]
        const prev = prevGoalsRef.current
        for (const g of all) {
          const old = prev.find((p) => p.goal_key === g.goal_key)
          if (old && g.direction === 'above' && old.current < g.target && g.current >= g.target) {
            confetti({
              particleCount: 120,
              spread: 70,
              origin: { y: 0.6 },
              colors: ['#C6A15B', '#10b981', '#B4573C', '#8A6A2B'],
            })
          }
        }
        prevGoalsRef.current = all
        setGoals(all)
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  return { goals, loading, error }
}

export type YearlyGoalsState = ReturnType<typeof useYearlyGoals>

export function yearGoalItems(y: YearlyGoalsState): CardItem[] {
  if (y.error) return [{ id: 'year:error', size: 'full', node: <ServerNotice /> }]
  return y.goals.map((goal) => ({
    // Built-in goals are "year:<key>"; your own are "custom:<id>" (the same id as on the other pages)
    id: goal.goal_key.startsWith('custom_') ? `custom:${goal.id}` : `year:${goal.goal_key}`,
    node: <GoalCard goal={goal} />,
  }))
}

function GoalCard({ goal }: { goal: YearlyGoal }) {
  const pct  = goal.current / goal.target
  const done = pct >= 1

  const markers = [
    goal.q1 ? { value: goal.q1, label: 'Q1' } : null,
    goal.q2 ? { value: goal.q2, label: 'Q2' } : null,
    goal.q3 ? { value: goal.q3, label: 'Q3' } : null,
    goal.q4 ? { value: goal.q4, label: 'Q4' } : null,
  ].filter(Boolean) as Array<{ value: number; label: string }>

  return (
    <Card style={{ borderTop: done ? '3px solid var(--color-success)' : '3px solid transparent' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-3)' }}>
        <span style={cardTitle}>{goal.label}</span>
        {done && (
          <span style={{
            fontSize: 'var(--text-xs)', fontWeight: 600,
            color: 'var(--color-success)', backgroundColor: 'var(--color-success-light)',
            padding: '2px 8px', borderRadius: 'var(--radius-full)',
          }}>
            ✓ Done
          </span>
        )}
      </div>

      <div>
        <ProgressBar value={goal.current} max={goal.target} direction={goal.direction} markers={markers} height={8} showMarkerValues />
      </div>

      {goal.goal_key === 'alcohol_units' && goal.drink_free_days !== undefined && (
        <div style={{
          fontSize: 'var(--text-xs)', color: 'var(--color-success)',
          backgroundColor: 'var(--color-success-light)',
          padding: '4px 10px', borderRadius: 'var(--radius-sm)',
          marginTop: 'var(--space-2)', fontWeight: 700,
        }}>
          🍃 {goal.drink_free_days} drink-free days this year
        </div>
      )}

    </Card>
  )
}
