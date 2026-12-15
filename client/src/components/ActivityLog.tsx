import React, { useEffect, useState } from 'react'
import { Card } from './Card'
import { Modal } from './Modal'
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

  /** Removes the most recent entry of this type for the day */
  async function removeLatest(type: ActivityType) {
    if (pending.has(type)) return
    const latest = [...entries].reverse().find((e) => e.type === type)
    if (latest) await remove(latest.id)
  }

  /** Logs one run or walk. minutes is how long it took (0 when not given). */
  async function add(type: ActivityType, miles: number, minutes = 0) {
    if (pending.has(type) || !(miles > 0)) return
    const km = parseFloat((miles * MILES_TO_KM).toFixed(3))
    const optimistic: ActivityEntry = {
      id: -Date.now(), date, type, km, minutes,
      created_at: new Date().toISOString(),
    }
    setEntries((prev) => [...prev, optimistic])
    setPending((s) => new Set(s).add(type))
    try {
      const saved = await addActivity({ date, type, km, minutes })
      setEntries((prev) => prev.map((e) => (e.id === optimistic.id ? saved : e)))
    } catch {
      setEntries((prev) => prev.filter((e) => e.id !== optimistic.id))
    } finally {
      setPending((s) => { const n = new Set(s); n.delete(type); return n })
    }
  }

  return { entries, pending, add, removeLatest }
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
        onAdd={(miles, minutes) => a.add(type, miles, minutes)}
        onRemoveLatest={() => a.removeLatest(type)}
      />
    ),
  }))
}

/** "25:57" or "1:02:30" to minutes; blank gives 0, anything else null. */
function parseTime(raw: string): number | null {
  const t = raw.trim()
  if (!t) return 0
  const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/)
  if (!m || Number(m[3]) > 59 || (m[1] !== undefined && Number(m[2]) > 59)) return null
  return Number(m[1] ?? 0) * 60 + Number(m[2]) + Number(m[3]) / 60
}

const fieldStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  boxSizing: 'border-box',
  marginTop: 4,
  padding: '10px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  background: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  fontSize: 'var(--text-base)',
  fontFamily: 'var(--font-sans)',
}
const fieldLabel: React.CSSProperties = { display: 'block', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }

/** Form for one run or walk: decimal miles, plus the time for a run. */
function AddActivityModal({ type, open, onClose, onSave }: {
  type: ActivityType
  open: boolean
  onClose: () => void
  onSave: (miles: number, minutes: number) => void
}) {
  const [miles, setMiles] = useState('')
  const [time, setTime] = useState('')
  const milesNum = parseFloat(miles)
  const minutes = type === 'Run' ? parseTime(time) : 0
  const milesOk = Number.isFinite(milesNum) && milesNum > 0 && milesNum <= 100
  const canSave = milesOk && minutes !== null

  function close() {
    setMiles('')
    setTime('')
    onClose()
  }
  function save() {
    if (!canSave) return
    onSave(Math.round(milesNum * 100) / 100, minutes ?? 0)
    close()
  }

  return (
    <Modal open={open} onClose={close} title={`Add a ${type.toLowerCase()}`}>
      <label style={fieldLabel}>
        Miles
        <input
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={miles}
          onChange={(e) => setMiles(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') save() }}
          placeholder="e.g. 3.1"
          style={fieldStyle}
          autoFocus
        />
      </label>
      {type === 'Run' && (
        <label style={fieldLabel}>
          Time (optional)
          <input
            value={time}
            onChange={(e) => setTime(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') save() }}
            placeholder="25:57"
            style={fieldStyle}
          />
        </label>
      )}
      {minutes === null && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>Write the time as 25:57 or 1:02:30.</p>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 4 }}>
        <button onClick={close} style={btnGoldOutline}>Cancel</button>
        <button
          onClick={save}
          disabled={!canSave}
          style={{ ...btnGold, opacity: canSave ? 1 : 0.5, cursor: canSave ? 'pointer' : 'not-allowed' }}
        >
          Save {type.toLowerCase()}
        </button>
      </div>
    </Modal>
  )
}

function ActivityCard({ type, miles, isPending, onAdd, onRemoveLatest }: {
  type: ActivityType
  miles: number
  isPending: boolean
  onAdd: (miles: number, minutes: number) => void
  onRemoveLatest: () => void
}) {
  const [adding, setAdding] = useState(false)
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
          onClick={onRemoveLatest}
          disabled={cantDecrease}
          style={{ ...btnGoldOutline, opacity: cantDecrease ? 0.4 : 1, cursor: cantDecrease ? 'not-allowed' : 'pointer' }}
          aria-label={`Remove the last ${type.toLowerCase()} logged today`}
        >
          Remove
        </button>
        <button
          onClick={() => setAdding(true)}
          disabled={isPending}
          style={{ ...btnGold, opacity: isPending ? 0.65 : 1, cursor: isPending ? 'not-allowed' : 'pointer' }}
          aria-label={`Add a ${type.toLowerCase()}`}
        >
          + Add
        </button>
      </div>
      <AddActivityModal type={type} open={adding} onClose={() => setAdding(false)} onSave={onAdd} />
    </Card>
  )
}
