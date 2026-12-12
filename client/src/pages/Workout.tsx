import React from 'react'
import { WorkoutBuilder } from '../components/WorkoutBuilder'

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

export function Workout() {
  return (
    <main style={layoutStyle}>
      <WorkoutBuilder />
    </main>
  )
}
