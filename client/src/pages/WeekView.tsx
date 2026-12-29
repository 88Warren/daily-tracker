import React from 'react'
import { CardGrid } from '../components/CardGrid'
import { useWeeklyGoals, weeklyGoalItems } from '../components/WeeklyGoals'
import { useCustomGoals, customWeekItems } from '../components/CustomGoals'
import { useFitnessGoals, fitnessWeekItems } from '../components/FitnessGoals'
import { SettingsButton } from '../components/SettingsButton'
import { WeekAlcohol } from '../components/WeekAlcohol'
import { useWellnessWeek, wellnessWeekItems } from '../components/WellnessCards'
import { PeriodButtons } from '../components/PeriodButtons'
import { format } from 'date-fns'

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

export function WeekView() {
  const weekly = useWeeklyGoals()
  const custom = useCustomGoals()
  const fitness = useFitnessGoals()
  const wellness = useWellnessWeek()

  const weekLabel = weekly.weekStart && weekly.weekEnd
    ? `${format(new Date(weekly.weekStart + 'T12:00:00'), 'd MMM')} – ${format(new Date(weekly.weekEnd + 'T12:00:00'), 'd MMM')}`
    : ''

  return (
    <main style={layoutStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.1 }}>
            This week
          </div>
          {weekLabel && (
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginTop: 2 }}>
              {weekLabel}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <PeriodButtons />
          <SettingsButton />
        </div>
      </div>

      <CardGrid
        page="week"
        items={[
          ...weeklyGoalItems(weekly),
          ...wellnessWeekItems(wellness),
          { id: 'week:alcohol', size: 'full', node: <WeekAlcohol onChange={weekly.reload} /> },
          ...customWeekItems(custom),
          ...fitnessWeekItems(fitness),
        ]}
        loading={weekly.loading}
      />
    </main>
  )
}
