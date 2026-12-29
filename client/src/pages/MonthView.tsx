import React from 'react'
import { CardGrid } from '../components/CardGrid'
import { useBodyMetrics, bodyItems } from '../components/BodyMetrics'
import { useMonthlyTracking, trackingItems } from '../components/MonthlyTracking'
import { useCustomGoals, customMonthItems } from '../components/CustomGoals'
import { useFitnessGoals, fitnessMonthItems } from '../components/FitnessGoals'
import { useBookLog, bookItems } from '../components/BookLog'
import { MonthAlcohol } from '../components/MonthAlcohol'
import { SettingsButton } from '../components/SettingsButton'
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

export function MonthView() {
  const body = useBodyMetrics()
  const tracking = useMonthlyTracking()
  const custom = useCustomGoals()
  const fitness = useFitnessGoals()
  const books = useBookLog()

  return (
    <main style={layoutStyle}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.1 }}>
            This month
          </div>
          <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginTop: 2 }}>
            {format(new Date(), 'MMMM yyyy')}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <PeriodButtons />
          <SettingsButton />
        </div>
      </div>

      <CardGrid
        page="month"
        items={[
          ...bodyItems(body),
          { id: 'month:alcohol', size: 'full', node: <MonthAlcohol /> },
          ...trackingItems(tracking),
          ...customMonthItems(custom),
          ...fitnessMonthItems(fitness),
          ...bookItems(books),
        ]}
        loading={body.loading || tracking.loading || books.loading}
      />
      {books.modal}
      {tracking.modal}
    </main>
  )
}
