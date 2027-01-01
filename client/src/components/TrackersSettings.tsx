import { useEffect, useState } from 'react'
import { Card } from './Card'
import { useTrackers } from './TrackersContext'
import { getSettings, updateSettings } from '../api/settings'
import { cardTitle } from '../styles/buttons'

type Key = 'track_food' | 'track_water' | 'track_workouts' | 'track_weights'

const OPTIONS: Array<{ key: Key; flag: 'food' | 'water' | 'workouts' | 'weights'; label: string; hint: string }> = [
  { key: 'track_food', flag: 'food', label: 'Food', hint: 'A food log with calories and protein, plus saved meals and recipes.' },
  { key: 'track_water', flag: 'water', label: 'Water', hint: 'Count the water you drink each day. A goal is optional.' },
  { key: 'track_workouts', flag: 'workouts', label: 'Workouts', hint: 'Log classes, circuits, home workouts and weights sessions. Each counts towards your workouts for the week.' },
  { key: 'track_weights', flag: 'weights', label: 'Weights training', hint: 'Programmes, exercises and sets for lifting, on the Workout page. Turn this off if you only do classes, circuits or home workouts.' },
]

/** Switch the optional trackers on or off. They are off for a new account until chosen here. */
export function TrackersSettings() {
  const trackers = useTrackers()
  const [busy, setBusy] = useState<Key | null>(null)
  const [error, setError] = useState('')
  const [goal, setGoal] = useState('')
  const [goalState, setGoalState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  useEffect(() => {
    getSettings().then((r) => setGoal(r.settings.water_target != null ? String(r.settings.water_target) : '')).catch(() => {})
  }, [])

  async function toggle(key: Key, on: boolean) {
    setBusy(key); setError('')
    try {
      await updateSettings({ [key]: on ? 1 : 0 })
      await trackers.refresh()
    } catch {
      setError('Could not save that. Check the server and try again.')
    } finally {
      setBusy(null)
    }
  }

  async function saveGoal() {
    const n = parseFloat(goal)
    if (goal.trim() !== '' && !(n > 0)) { setGoalState('error'); return }
    setGoalState('saving')
    try {
      await updateSettings({ water_target: goal.trim() === '' ? null : n })
      setGoalState('saved')
    } catch {
      setGoalState('error')
    }
  }

  return (
    <Card>
      <h2 style={{ ...cardTitle, margin: '10px 0 var(--space-2)' }}>Trackers</h2>
      <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '0 0 var(--space-3)', lineHeight: 1.5 }}>
        Only track what you want to. Anything you turn off is hidden everywhere. What you have logged is kept.
      </p>
      {OPTIONS.map((o, i) => {
        const on = trackers[o.flag]
        return (
          <div key={o.key} style={{ borderTop: i === 0 ? 'none' : '1px solid var(--color-border-soft)', padding: '12px 0' }}>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, cursor: 'pointer' }}>
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 'var(--text-base)', fontWeight: 600 }}>{o.label}</span>
                <span style={{ display: 'block', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{o.hint}</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={on}
                disabled={busy === o.key}
                onChange={(e) => toggle(o.key, e.target.checked)}
                style={{ width: 20, height: 20, flexShrink: 0, accentColor: 'var(--color-accent)' }}
              />
            </label>
            {o.flag === 'water' && on && (
              <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="number" inputMode="numeric" min={0} step={100} value={goal} placeholder="No goal"
                  aria-label="Daily water goal in ml"
                  onChange={(e) => { setGoal(e.target.value); setGoalState('idle') }}
                  onBlur={saveGoal}
                  style={{ width: 110, padding: '9px 10px', borderRadius: 'var(--radius-lg)', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)', fontSize: 'var(--text-base)' }}
                />
                <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
                  ml a day (optional){goalState === 'saved' ? ' · saved' : goalState === 'saving' ? ' · saving…' : goalState === 'error' ? ' · could not save' : ''}
                </span>
              </div>
            )}
          </div>
        )
      })}
      {error && <p role="alert" style={{ color: 'var(--color-danger)', fontSize: 'var(--text-sm)', margin: '4px 0 0' }}>{error}</p>}
    </Card>
  )
}
