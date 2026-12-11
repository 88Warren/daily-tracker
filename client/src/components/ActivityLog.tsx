import { useEffect, useState } from 'react'
import { Card } from './Card'
import { RING_SIZE } from './ProgressRing'
import type { CardItem } from './CardGrid'
import { getActivities, addActivity, deleteActivity } from '../api/activities'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { ActivityEntry } from '../types'

const MILES_TO_KM = 1.60934

type ActivityType = 'Run' | 'Walk'

export function useActivities(date: string) {
  const [entries, setEntries] = useState<ActivityEntry[]>([])
  const [pending, setPending] = useState<Set<string>>(new Set())

  useEffect(() => {
    getActivities(date)
      .then((r) => setEntries(r.entries))
      .catch(() => {})
  }, [date])

  async function remove(id: number) {
    setEntries((prev) => prev.filter((e) => e.id !== id))
    try {
      await deleteActivity(id)
    } catch {
      getActivities(date).then((r) => setEntries(r.entries)).catch(() => {})
    }
  }

  async function add(type: ActivityType, miles: number) {
    if (pending.has(type)) return

    // Negative miles = remove the most recent entry of this type
    if (miles < 0) {
      const latest = [...entries].reverse().find((e) => e.type === type)
      if (latest) await remove(latest.id)
      return
    }

    const km = parseFloat((miles * MILES_TO_KM).toFixed(3))
    const optimistic: ActivityEntry = {
      id: -Date.now(), date, type, km, minutes: 0,
      created_at: new Date().toISOString(),
    }
    setEntries((prev) => [...prev, optimistic])
    setPending((s) => new Set(s).add(type))
    try {
      const saved = await addActivity({ date, type, km, minutes: 0 })
      setEntries((prev) => prev.map((e) => (e.id === optimistic.id ? saved : e)))
    } catch {
      setEntries((prev) => prev.filter((e) => e.id !== optimistic.id))
    } finally {
      setPending((s) => { const n = new Set(s); n.delete(type); return n })
    }
  }

  return { entries, pending, add }
}

export type ActivitiesState = ReturnType<typeof useActivities>

export function activityItems(a: ActivitiesState): CardItem[] {
  return (['Run', 'Walk'] as const).map((type) => ({
    id: type === 'Run' ? 'day:run' : 'day:walk',
    node: (
      <ActivityCard
        type={type}
        miles={a.entries.filter((e) => e.type === type).reduce((s, e) => s + e.km / MILES_TO_KM, 0)}
        isPending={a.pending.has(type)}
        onAdd={(m) => a.add(type, m)}
      />
    ),
  }))
}

function ActivityCard({ type, miles, isPending, onAdd }: {
  type: ActivityType
  miles: number
  isPending: boolean
  onAdd: (miles: number) => void
}) {
  const cantDecrease = isPending || miles === 0
  return (
    <Card style={{ display: 'flex', flexDirection: 'column', opacity: isPending ? 0.65 : 1, transition: 'opacity var(--transition-fast)' }}>
      <div style={{ padding: '10px 0 12px' }}>
        <span style={cardTitle}>{type}</span>
      </div>

      {/* Run and walk goals are weekly, so today just shows the miles logged.
          Same height as a progress ring, with the number scaled to match it. */}
      <div style={{ height: RING_SIZE, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
        <span style={{ fontSize: Math.round(RING_SIZE * 0.55), fontWeight: 700, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
          {parseFloat(miles.toFixed(1))}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
        <button
          onClick={() => onAdd(-1)}
          disabled={cantDecrease}
          style={{ ...btnGoldOutline, opacity: cantDecrease ? 0.4 : 1, cursor: cantDecrease ? 'not-allowed' : 'pointer' }}
          aria-label={`Remove 1 mile ${type}`}
        >
          −1 mi
        </button>
        <button
          onClick={() => onAdd(1)}
          disabled={isPending}
          style={{ ...btnGold, opacity: isPending ? 0.65 : 1, cursor: isPending ? 'not-allowed' : 'pointer' }}
          aria-label={`Add 1 mile ${type}`}
        >
          +1 mi
        </button>
      </div>
    </Card>
  )
}
