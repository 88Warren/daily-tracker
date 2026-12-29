import React, { useEffect } from 'react'
import { CardGrid } from '../components/CardGrid'
import type { CardItem } from '../components/CardGrid'
import { useDailyHabits, habitItems } from '../components/DailyHabits'
import { useFoodTotals, foodItems } from '../components/FoodSummary'
import { useActivities, activityItems } from '../components/ActivityLog'
import { useCustomGoals, customDayItems } from '../components/CustomGoals'
import { useFitnessGoals, fitnessDayItems } from '../components/FitnessGoals'
import { useWellness, wellnessItems } from '../components/WellnessCards'
import { AlcoholLog } from '../components/AlcoholLog'
import { SettingsButton } from '../components/SettingsButton'
import { PeriodButtons } from '../components/PeriodButtons'
import { format } from 'date-fns'

function getGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

const layoutStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  maxWidth: 520,
  margin: '0 auto',
  padding: '16px 16px 24px',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-6)',
}

export function Dashboard() {
  const todayDate = new Date()
  const today = format(todayDate, 'yyyy-MM-dd')

  const habits = useDailyHabits(today)
  const food = useFoodTotals(today)
  const activities = useActivities(today)
  const custom = useCustomGoals()
  const fitness = useFitnessGoals()
  // A run or walk logged (or removed) here changes the progress on the run and walk goals
  const reloadFitness = fitness.reload
  useEffect(() => { reloadFitness() }, [activities.entries, reloadFitness])
  const wellness = useWellness(today)

  // The default order; the saved layout (if any) takes over from here
  const habit = habitItems(habits)
  const items: CardItem[] = [
    ...habit.filter((i) => i.id !== 'day:weights'),
    ...foodItems(food),
    { id: 'day:alcohol', node: <AlcoholLog date={today} onChange={() => { food.reload() }} /> },
    ...habit.filter((i) => i.id === 'day:weights'),
    ...activityItems(activities),
    ...wellnessItems(wellness),
    ...customDayItems(custom),
    ...fitnessDayItems(fitness),
  ]

  return (
    <main style={layoutStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.1, color: 'var(--color-text-primary)' }}>
            {getGreeting()}
          </div>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginTop: 2 }}>
            {format(todayDate, 'EEEE d MMMM yyyy')}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <PeriodButtons />
          <SettingsButton />
        </div>
      </div>

      <CardGrid page="today" items={items} loading={habits.loading} equalHeight />
    </main>
  )
}
