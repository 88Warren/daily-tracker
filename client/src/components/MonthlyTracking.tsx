import React, { useEffect, useState } from 'react'
import { Card } from './Card'
import { ServerNotice } from './CardGrid'
import type { CardItem } from './CardGrid'
import { getParkruns, addParkrun, removeParkrun, getParkrunEvents } from '../api/goals'
import type { ParkrunKind } from '../api/goals'
import { Modal } from './Modal'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { ParkrunEntry } from '../types'
import { format, startOfMonth, endOfMonth } from 'date-fns'

/** This month's parkruns, shown as lists on the Month page. Year totals live on the Year and History pages. */
export function useMonthlyTracking() {
  const [runs, setRuns] = useState<ParkrunEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [adding, setAdding] = useState<ParkrunKind | null>(null)

  async function load() {
    const now = new Date()
    try {
      const data = await getParkruns({
        start: format(startOfMonth(now), 'yyyy-MM-dd'),
        end: format(endOfMonth(now), 'yyyy-MM-dd'),
      })
      setRuns(data.parkruns)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { load() }, [])

  async function remove(id: number) {
    setRuns((prev) => prev.filter((r) => r.id !== id))
    try {
      await removeParkrun(id)
    } catch {
      await load()
    }
  }

  async function save(details: { date: string; event?: string; time?: string }) {
    if (!adding) return
    await addParkrun({ kind: adding, ...details })
    setAdding(null)
    await load()
  }

  const modal = <ParkrunModal kind={adding} onClose={() => setAdding(null)} onSave={save} />

  return { runs, loading, error, openAdd: setAdding, remove, modal }
}

export type MonthlyTrackingState = ReturnType<typeof useMonthlyTracking>

export function trackingItems(t: MonthlyTrackingState): CardItem[] {
  if (t.error) return [{ id: 'month:tracking_error', size: 'full', node: <ServerNotice /> }]
  return (['tourist', 'trelai'] as const).map((kind) => ({
    id: kind === 'trelai' ? 'month:trelai_parkrun' : 'month:tourist_parkrun',
    size: 'full' as const,
    node: (
      <ParkrunListCard
        label={kind === 'trelai' ? 'Trelai Parkruns' : 'Tourist Parkruns'}
        runs={t.runs.filter((r) => r.kind === kind)}
        onAdd={() => t.openAdd(kind)}
        onRemove={t.remove}
      />
    ),
  }))
}

function ParkrunListCard({ label, runs, onAdd, onRemove }: {
  label: string
  runs: ParkrunEntry[]
  onAdd: () => void
  onRemove: (id: number) => void
}) {
  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '10px 0 8px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
        <span style={cardTitle}>{label}</span>
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
          {runs.length} this month
        </span>
      </div>
      <div style={{ maxHeight: 160, overflowY: 'auto' }}>
        {runs.length === 0 ? (
          <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', margin: '4px 0' }}>None logged this month</p>
        ) : (
          runs.map((r) => (
            <div
              key={r.id}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: '1px solid var(--color-border)' }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {r.event ?? (r.kind === 'trelai' ? 'Trelai Park' : 'Parkrun')}
                </div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                  {format(new Date(r.date + 'T12:00'), 'EEE d MMM')}
                </div>
              </div>
              <span style={{ fontSize: 'var(--text-sm)', fontVariantNumeric: 'tabular-nums' }}>{r.time ?? ''}</span>
              <button
                onClick={() => onRemove(r.id)}
                aria-label={`Remove ${r.event ?? 'parkrun'} on ${r.date}`}
                style={{ border: 0, background: 'none', color: 'var(--color-text-muted)', fontSize: 18, cursor: 'pointer', padding: '0 2px', lineHeight: 1, flexShrink: 0 }}
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>
      <button onClick={onAdd} style={{ ...btnGold, marginTop: 8 }}>+ Add</button>
    </Card>
  )
}

// ── Add a parkrun ─────────────────────────────────────────────────────────────

const fieldStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)',
  backgroundColor: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  marginTop: 4,
}
const fieldLabel: React.CSSProperties = { display: 'block', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }

function ParkrunModal({ kind, onClose, onSave }: {
  kind: ParkrunKind | null
  onClose: () => void
  onSave: (d: { date: string; event?: string; time?: string }) => Promise<void>
}) {
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [event, setEvent] = useState('')
  const [time, setTime] = useState('')
  const [events, setEvents] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!kind) return
    setDate(format(new Date(), 'yyyy-MM-dd'))
    setEvent('')
    setTime('')
    setError('')
    if (kind === 'tourist') getParkrunEvents().then(setEvents).catch(() => setEvents([]))
  }, [kind])

  const visited = kind === 'tourist' && events.some((e) => e.toLowerCase() === event.trim().toLowerCase())
  const canSave = !!date && (kind === 'trelai' || (event.trim() !== '' && !visited)) && !busy

  async function submit() {
    if (!canSave) return
    setBusy(true)
    setError('')
    try {
      await onSave({
        date,
        event: kind === 'tourist' ? event.trim() : undefined,
        time: time.trim() || undefined,
      })
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error
      setError(msg || 'Could not save. Check the server and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={kind !== null} onClose={onClose} title={kind === 'trelai' ? 'Trelai parkrun' : 'Tourist parkrun'}>
      <label style={fieldLabel}>
        Date
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={fieldStyle} />
      </label>
      {kind === 'tourist' && (
        <label style={fieldLabel}>
          Event
          <input
            list="parkrun-events"
            value={event}
            onChange={(e) => setEvent(e.target.value.charAt(0).toUpperCase() + e.target.value.slice(1))}
            placeholder="e.g. Newport"
            maxLength={80}
            style={fieldStyle}
            autoFocus
          />
          <datalist id="parkrun-events">
            {events.map((e) => <option key={e} value={e} />)}
          </datalist>
        </label>
      )}
      {visited && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
          You have already done {event.trim()}, so it will not be logged again.
        </p>
      )}
      <label style={fieldLabel}>
        Time
        <input value={time} onChange={(e) => setTime(e.target.value)} placeholder="25:57" style={fieldStyle} />
      </label>
      {error && <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 4 }}>
        <button onClick={onClose} style={btnGoldOutline}>Cancel</button>
        <button
          onClick={submit}
          disabled={!canSave}
          style={{ ...btnGold, opacity: canSave ? 1 : 0.5, cursor: canSave ? 'pointer' : 'not-allowed' }}
        >
          {busy ? 'Saving…' : 'Save parkrun'}
        </button>
      </div>
    </Modal>
  )
}
