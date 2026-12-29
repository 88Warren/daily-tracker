import { useCallback, useEffect, useState } from 'react'
import { Card } from './Card'
import { ProgressRing, RING_SIZE, RING_STROKE } from './ProgressRing'
import { ServerNotice } from './CardGrid'
import type { CardItem } from './CardGrid'
import { getWeeklyGoals } from '../api/goals'
import { getDrinks } from '../api/drinks'
import { cardTitle } from '../styles/buttons'
import { format } from 'date-fns'
import type { WeeklyGoal } from '../types'
import { useUnits } from './UnitsContext'
import { fromMiles, isMilesUnit, distanceLabel } from '../utils/units'

const DRINK_FREE_TARGET = 7

export function useWeeklyGoals() {
  const [goals, setGoals] = useState<WeeklyGoal[]>([])
  const [drinkFreeDays, setDrinkFreeDays] = useState(0)
  const [weekStart, setWeekStart] = useState('')
  const [weekEnd, setWeekEnd] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const reload = useCallback(() => {
    const today = format(new Date(), 'yyyy-MM-dd')
    return Promise.all([getWeeklyGoals(), getDrinks(today)])
      .then(([goalsData, drinksData]) => {
        setGoals(goalsData.goals)
        setWeekStart(goalsData.week_start)
        setWeekEnd(goalsData.week_end)
        setDrinkFreeDays(drinksData.drink_free_days)
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { reload() }, [reload])

  return { goals, drinkFreeDays, weekStart, weekEnd, loading, error, reload }
}

export type WeeklyGoalsState = ReturnType<typeof useWeeklyGoals>

export function weeklyGoalItems(w: WeeklyGoalsState): CardItem[] {
  if (w.error) return [{ id: 'week:error', size: 'full', node: <ServerNotice /> }]
  return [
    ...w.goals.map((g) => ({
      id: `week:${g.goal_key}`,
      node: isMilesUnit(g.unit)
        ? <DistanceRingCard label={g.label} miles={g.current} targetMiles={g.target} />
        : <RingCard label={g.label} value={g.current} target={g.target} />,
    })),
    { id: 'week:drink_free', node: <RingCard label="Drink-free days" value={w.drinkFreeDays} target={DRINK_FREE_TARGET} /> },
  ]
}

/** Run and walk goals: the server keeps them in miles, so they are converted for someone using km. */
function DistanceRingCard({ label, miles, targetMiles }: { label: string; miles: number; targetMiles: number }) {
  const { distance } = useUnits()
  const target = fromMiles(targetMiles, distance)
  return <RingCard label={distanceLabel(label, distance)} value={fromMiles(miles, distance)} target={Math.round(target * 10) / 10} />
}

function RingCard({ label, value, target }: { label: string; value: number; target: number }) {
  const shown = Number.isInteger(value) ? value : parseFloat(value.toFixed(1))
  return (
    <Card>
      <div style={{ padding: '10px 0 12px' }}>
        <span style={cardTitle}>{label}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 10 }}>
        <ProgressRing value={shown} max={target} size={RING_SIZE} strokeWidth={RING_STROKE} />
      </div>
    </Card>
  )
}
