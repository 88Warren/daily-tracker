import React from 'react'
import { YearlyGoals } from '../components/YearlyGoals'
import { WeeklyGoals } from '../components/WeeklyGoals'
import { DailyHabits } from '../components/DailyHabits'
import { BodyMetrics } from '../components/BodyMetrics'
import { CalendarCard } from '../components/CalendarCard'

const layoutStyle: React.CSSProperties = {
  maxWidth: 520,
  margin: '0 auto',
  padding: '8px 16px 24px',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-6)',
}

export function Dashboard() {
  return (
    <main style={layoutStyle}>
      {/* Daily habits — most time-sensitive */}
      <DailyHabits />

      {/* Weekly progress */}
      <WeeklyGoals />

      {/* Yearly goals */}
      <YearlyGoals />

      {/* Body metrics + calendar */}
      <section>
        <SectionTitle>Body</SectionTitle>
        <BodyMetrics />
      </section>

      <section>
        <SectionTitle>Upcoming</SectionTitle>
        <CalendarCard />
      </section>
    </main>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 style={sectionTitleStyle}>{children}</h2>
  )
}

const sectionTitleStyle: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  fontWeight: 700,
  color: 'var(--color-text-secondary)',
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  marginBottom: 'var(--space-3)',
}
