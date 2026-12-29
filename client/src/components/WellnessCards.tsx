import { useEffect, useState } from 'react'
import { Card } from './Card'
import { ProgressRing, RING_SIZE, RING_STROKE } from './ProgressRing'
import type { CardItem } from './CardGrid'
import { getWellness } from '../api/wellness'
import type { Wellness } from '../api/wellness'
import { cardTitle } from '../styles/buttons'

/** Today's steps and last night's sleep from the watch. Nothing is typed in, so these cards only show numbers. */
export function useWellness(date: string) {
  const [data, setData] = useState<Wellness | null>(null)
  useEffect(() => {
    getWellness(date).then(setData).catch(() => {})
  }, [date])
  return data
}
export type WellnessState = ReturnType<typeof useWellness>

/** Cards for steps and sleep. None until a watch has synced something, so accounts without one see nothing new. */
export function wellnessItems(w: WellnessState): CardItem[] {
  if (!w || !w.has_data) return []
  return [
    { id: 'day:steps', node: <StepsCard steps={w.steps} goal={w.step_goal} /> },
    { id: 'day:sleep', node: <SleepCard w={w} /> },
  ]
}

const hoursAndMinutes = (minutes: number) => {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h === 0 ? `${m}m` : `${h}h ${String(m).padStart(2, '0')}m`
}

const mutedLine: React.CSSProperties = {
  textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', minHeight: 20, margin: 0,
}

function StepsCard({ steps, goal }: { steps: number | null; goal: number | null }) {
  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '10px 0 12px' }}>
        <span style={cardTitle}>Steps</span>
      </div>
      <div style={{ height: RING_SIZE, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
        {steps === null ? (
          <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>Not synced yet</span>
        ) : goal ? (
          <ProgressRing value={steps} max={goal} size={RING_SIZE} strokeWidth={RING_STROKE} hideMax />
        ) : (
          <span style={{ fontSize: 32, fontWeight: 700, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{steps.toLocaleString('en-GB')}</span>
        )}
      </div>
      <p style={mutedLine}>{steps !== null && goal ? `of ${goal.toLocaleString('en-GB')}` : ''}</p>
    </Card>
  )
}

function SleepCard({ w }: { w: Wellness }) {
  const stages = [
    w.deep_minutes !== null ? `Deep ${hoursAndMinutes(w.deep_minutes)}` : null,
    w.rem_minutes !== null ? `REM ${hoursAndMinutes(w.rem_minutes)}` : null,
  ].filter(Boolean).join(' · ')
  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '10px 0 12px' }}>
        <span style={cardTitle}>Sleep</span>
      </div>
      <div style={{ height: RING_SIZE, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
        {w.sleep_minutes === null ? (
          <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', textAlign: 'center' }}>No sleep recorded</span>
        ) : (
          <span style={{ fontSize: 32, fontWeight: 700, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{hoursAndMinutes(w.sleep_minutes)}</span>
        )}
      </div>
      <p style={mutedLine}>{w.sleep_minutes !== null && w.sleep_score !== null ? `Score ${w.sleep_score}` : ''}</p>
      <p style={{ ...mutedLine, fontSize: 'var(--text-xs)' }}>{w.sleep_minutes !== null ? stages : ''}</p>
    </Card>
  )
}
