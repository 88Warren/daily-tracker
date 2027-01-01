import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { getSettings } from '../api/settings'

/** Which optional trackers are switched on. Food, water and workouts are off for a new account until turned on in Settings. */
export interface Trackers {
  food: boolean
  water: boolean
  workouts: boolean
  /** Weights training on the Workout page: programmes, exercises and sets */
  weights: boolean
}

interface TrackersValue extends Trackers {
  ready: boolean
  refresh: () => Promise<void>
}

const ALL_ON: Trackers = { food: true, water: true, workouts: true, weights: true }
const TrackersContext = createContext<TrackersValue | null>(null)

export function TrackersProvider({ children }: { children: ReactNode }) {
  const [trackers, setTrackers] = useState<Trackers>(ALL_ON)
  const [ready, setReady] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const { settings } = await getSettings()
      // Not set means on, so the original account keeps everything it had
      setTrackers({
        food: settings.track_food !== 0,
        water: settings.track_water !== 0,
        workouts: settings.track_workouts !== 0,
        weights: settings.track_weights !== 0,
      })
    } catch {
      /* keep what we had */
    } finally {
      setReady(true)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const value = useMemo(() => ({ ...trackers, ready, refresh }), [trackers, ready, refresh])
  return <TrackersContext.Provider value={value}>{children}</TrackersContext.Provider>
}

export function useTrackers(): TrackersValue {
  const ctx = useContext(TrackersContext)
  if (!ctx) throw new Error('useTrackers must be used inside <TrackersProvider>')
  return ctx
}

/** Shown in place of a page whose tracker is switched off. */
export function TrackerOff({ name }: { name: string }) {
  return (
    <main style={{ maxWidth: 520, margin: '0 auto', padding: '40px 16px', textAlign: 'center', color: 'var(--color-text-secondary)' }}>
      <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--color-text-primary)', marginBottom: 6 }}>
        {name} tracking is off
      </div>
      <p style={{ fontSize: 'var(--text-sm)', margin: 0 }}>You can switch it on under Settings, in Trackers.</p>
    </main>
  )
}
