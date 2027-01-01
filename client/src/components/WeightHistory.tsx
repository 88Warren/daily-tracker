import { useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Card } from './Card'
import { useUnits } from './UnitsContext'
import { getMetricsHistory } from '../api/metrics'
import { cardTitle } from '../styles/buttons'
import { formatWeight, formatWeightDiff } from '../utils/units'
import type { CustomGoal } from '../types'

/** Under this, two weights count as the same (kg) */
const SAME = 0.05

/**
 * Every weigh-in between two dates for a body weight goal, each with the change since the one before.
 * Green is a move towards the goal and amber a move away, so the weeks you put weight on stand out.
 * refreshKey changes whenever a weight is logged, so the list reloads.
 */
export function WeightHistoryCard({ goal, start, end, subtitle, refreshKey = 0 }: {
  goal: CustomGoal
  start: string
  end: string
  subtitle?: string
  refreshKey?: number
}) {
  const { weight: unit } = useUnits()
  const [rows, setRows] = useState<Array<{ date: string; kg: number }> | null>(null)
  useEffect(() => {
    let live = true
    // All of the history, so the first weigh-in in the range can be compared with the one before it
    getMetricsHistory()
      .then((r) => {
        if (!live) return
        setRows(r.metrics.filter((m) => m.weight_kg != null).map((m) => ({ date: m.date, kg: m.weight_kg as number })).sort((a, b) => a.date.localeCompare(b.date)))
      })
      .catch(() => { if (live) setRows([]) })
    return () => { live = false }
  }, [refreshKey, goal.latest_weight])

  const entries = (rows ?? [])
    .map((r, i, all) => ({ ...r, change: i > 0 ? r.kg - all[i - 1].kg : null }))
    .filter((r) => r.date >= start && r.date <= end)
  const net = entries.length > 1 ? entries[entries.length - 1].kg - entries[0].kg : null
  const towards = (change: number) => (goal.direction === 'below' ? change < 0 : change > 0)
  const colour = (change: number) => (Math.abs(change) < SAME ? 'var(--color-text-muted)' : towards(change) ? 'var(--color-accent-dark)' : 'var(--color-warning)')
  const words = (change: number) => (Math.abs(change) < SAME ? 'no change' : `${change < 0 ? 'down' : 'up'} ${formatWeightDiff(change, unit)}`)

  return (
    <Card>
      <div style={{ padding: '10px 0 8px' }}>
        <div style={cardTitle}>{goal.label}: weigh-ins</div>
        {subtitle && <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{subtitle}</div>}
      </div>
      {rows === null ? null : entries.length === 0 ? (
        <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', padding: '4px 0 8px' }}>No weigh-ins in this period.</div>
      ) : (
        <>
          {net !== null && (
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, color: colour(net), marginBottom: 8 }}>
              {words(net)} over this period
            </div>
          )}
          <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            {[...entries].reverse().map((e) => (
              <div key={e.date} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderTop: '1px solid var(--color-border)', fontSize: 'var(--text-sm)', fontVariantNumeric: 'tabular-nums' }}>
                <span style={{ color: 'var(--color-text-secondary)' }}>{format(parseISO(e.date), 'EEE d MMM')}</span>
                <span style={{ fontWeight: 600 }}>{formatWeight(e.kg, unit)}</span>
                <span style={{ minWidth: 92, textAlign: 'right', color: e.change === null ? 'var(--color-text-muted)' : colour(e.change) }}>
                  {e.change === null ? 'first' : words(e.change)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  )
}
