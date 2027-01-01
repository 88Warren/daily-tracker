import React from 'react'
import { WorkoutBuilder } from '../components/WorkoutBuilder'
import { WorkoutSessions } from '../components/WorkoutSessions'
import { useTrackers, TrackerOff } from '../components/TrackersContext'
import { updateSettings } from '../api/settings'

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
  const { workouts, weights, refresh } = useTrackers()
  if (!workouts) return <TrackerOff name="Workout" />
  return (
    <main style={layoutStyle}>
      <WorkoutSessions />
      {weights ? <WorkoutBuilder /> : (
        <button
          type="button"
          onClick={() => updateSettings({ track_weights: 1 }).then(refresh).catch(() => {})}
          style={{ background: 'none', border: 0, padding: 0, fontFamily: 'var(--font-sans)', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', textDecoration: 'underline', cursor: 'pointer', textAlign: 'center' }}
        >
          Show weights training
        </button>
      )}
    </main>
  )
}
