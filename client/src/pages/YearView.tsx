import React from 'react'
import { CardGrid } from '../components/CardGrid'
import { useYearlyGoals, yearGoalItems } from '../components/YearlyGoals'
import { SettingsButton } from '../components/SettingsButton'
import { PeriodButtons } from '../components/PeriodButtons'

const layoutStyle: React.CSSProperties = {
  maxWidth: 520,
  margin: '0 auto',
  padding: '16px 16px 24px',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-6)',
}

export function YearView() {
  const year = new Date().getFullYear()
  const goals = useYearlyGoals()

  return (
    <main style={layoutStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.1 }}>
            This year
          </div>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginTop: 2 }}>
            {year} goals
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <PeriodButtons />
          <SettingsButton />
        </div>
      </div>

      <CardGrid page="year" items={yearGoalItems(goals)} loading={goals.loading} equalHeight />
    </main>
  )
}
