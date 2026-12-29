import { useEffect, useState } from 'react'
import { Card } from './Card'
import { ProgressRing, RING_SIZE, RING_STROKE } from './ProgressRing'
import type { CardItem } from './CardGrid'
import { getWellness, getWellnessWeek } from '../api/wellness'
import type { Wellness, WellnessWeek } from '../api/wellness'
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

/** This week's steps and sleep together (Monday to Sunday). */
export function useWellnessWeek() {
  const [data, setData] = useState<WellnessWeek | null>(null)
  useEffect(() => {
    getWellnessWeek().then(setData).catch(() => {})
  }, [])
  return data
}

export function wellnessWeekItems(w: WellnessWeek | null): CardItem[] {
  if (!w || !w.has_data) return []
  return [
    { id: 'week:steps', node: <WeekStepsCard w={w} /> },
    { id: 'week:sleep', node: <WeekSleepCard w={w} /> },
  ]
}

export const hoursAndMinutes = (minutes: number) => {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return h === 0 ? `${m}m` : `${h}h ${String(m).padStart(2, '0')}m`
}
const fmt = (n: number) => n.toLocaleString('en-GB')
/** "12k" for big step counts, so they fit in a ring */
const short = (n: number) => (n >= 100000 ? `${Math.round(n / 1000)}k` : n >= 10000 ? `${Math.round(n / 100) / 10}k` : fmt(n))

const mutedLine: React.CSSProperties = {
  textAlign: 'center', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', minHeight: 20, margin: 0,
}
const bigNumber: React.CSSProperties = { fontSize: 32, fontWeight: 700, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }
const body: React.CSSProperties = { height: RING_SIZE, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }

function Title({ children }: { children: string }) {
  return <div style={{ padding: '10px 0 12px' }}><span style={cardTitle}>{children}</span></div>
}

function StepsCard({ steps, goal }: { steps: number | null; goal: number | null }) {
  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <Title>Steps</Title>
      <div style={body}>
        {steps === null ? (
          <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>Not synced yet</span>
        ) : goal ? (
          <ProgressRing value={steps} max={goal} size={RING_SIZE} strokeWidth={RING_STROKE} display={short(steps)} hideMax />
        ) : (
          <span style={bigNumber}>{fmt(steps)}</span>
        )}
      </div>
      <p style={mutedLine}>{steps !== null && goal ? `of ${fmt(goal)}` : ''}</p>
    </Card>
  )
}

function SleepCard({ w }: { w: Wellness }) {
  const stages = [
    w.deep_minutes !== null ? `Deep ${hoursAndMinutes(w.deep_minutes)}` : null,
    w.rem_minutes !== null ? `REM ${hoursAndMinutes(w.rem_minutes)}` : null,
  ].filter(Boolean).join(' · ')
  const goal = w.sleep_goal_minutes
  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <Title>Sleep</Title>
      <div style={body}>
        {w.sleep_minutes === null ? (
          <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', textAlign: 'center' }}>No sleep recorded</span>
        ) : goal ? (
          <ProgressRing value={w.sleep_minutes} max={goal} size={RING_SIZE} strokeWidth={RING_STROKE} display={hoursAndMinutes(w.sleep_minutes)} hideMax />
        ) : (
          <span style={bigNumber}>{hoursAndMinutes(w.sleep_minutes)}</span>
        )}
      </div>
      <p style={mutedLine}>
        {w.sleep_minutes === null ? '' : [goal ? `of ${hoursAndMinutes(goal)}` : null, w.sleep_score !== null ? `score ${w.sleep_score}` : null].filter(Boolean).join(' · ')}
      </p>
      <p style={{ ...mutedLine, fontSize: 'var(--text-xs)' }}>{w.sleep_minutes !== null ? stages : ''}</p>
    </Card>
  )
}

/** The week's steps: the total, the average a day, and the days the goal was met. */
function WeekStepsCard({ w }: { w: WellnessWeek }) {
  const avg = w.steps_average
  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <Title>Steps this week</Title>
      <div style={body}>
        {w.steps_days === 0 ? (
          <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>None synced yet</span>
        ) : w.step_goal && avg !== null ? (
          <ProgressRing value={avg} max={w.step_goal} size={RING_SIZE} strokeWidth={RING_STROKE} display={short(avg)} hideMax />
        ) : (
          <span style={bigNumber}>{short(w.steps_total)}</span>
        )}
      </div>
      {w.steps_days > 0 && (
        <>
          <p style={mutedLine}>{w.step_goal ? `a day on average · ${short(w.steps_total)} in all` : `in all · ${avg !== null ? fmt(avg) : 0} a day`}</p>
          <p style={{ ...mutedLine, fontSize: 'var(--text-xs)' }}>Goal met {w.steps_goal_met} of {w.steps_days} {w.steps_days === 1 ? 'day' : 'days'}</p>
        </>
      )}
    </Card>
  )
}

/** The week's sleep: the average a night, and the nights that met the goal. */
function WeekSleepCard({ w }: { w: WellnessWeek }) {
  const avg = w.sleep_average_minutes
  const goal = w.sleep_goal_minutes
  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <Title>Sleep this week</Title>
      <div style={body}>
        {avg === null ? (
          <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>None recorded yet</span>
        ) : goal ? (
          <ProgressRing value={avg} max={goal} size={RING_SIZE} strokeWidth={RING_STROKE} display={hoursAndMinutes(avg)} hideMax />
        ) : (
          <span style={bigNumber}>{hoursAndMinutes(avg)}</span>
        )}
      </div>
      {avg !== null && (
        <>
          <p style={mutedLine}>a night on average{goal ? ` · goal ${hoursAndMinutes(goal)}` : ''}</p>
          <p style={{ ...mutedLine, fontSize: 'var(--text-xs)' }}>
            {goal ? `Goal met ${w.sleep_goal_met} of ${w.sleep_nights} ${w.sleep_nights === 1 ? 'night' : 'nights'}` : `${w.sleep_nights} ${w.sleep_nights === 1 ? 'night' : 'nights'} recorded`}
          </p>
        </>
      )}
    </Card>
  )
}
