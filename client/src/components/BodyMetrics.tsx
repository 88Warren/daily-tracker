import React, { useEffect, useState } from 'react'
import { Card } from './Card'
import { ServerNotice } from './CardGrid'
import type { CardItem } from './CardGrid'
import { getMetricsHistory, logMetric } from '../api/metrics'
import { btnGold, cardTitle } from '../styles/buttons'
import { format, parseISO, startOfMonth, endOfMonth } from 'date-fns'
import type { BodyMetric } from '../types'
import {
  LineChart, Line, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid,
} from 'recharts'

/** The Month page shows this month's readings only. The full history is on the History page. */
export function useBodyMetrics() {
  const [latest, setLatest]     = useState<BodyMetric | null>(null)
  const [latestBF, setLatestBF] = useState<BodyMetric | null>(null)
  const [history, setHistory]   = useState<BodyMetric[]>([])
  const [loading, setLoading]   = useState(true)
  const [error, setError]       = useState(false)

  const refresh = () => {
    const now = new Date()
    return getMetricsHistory(format(startOfMonth(now), 'yyyy-MM-dd'), format(endOfMonth(now), 'yyyy-MM-dd'))
      .then((hist) => {
        const rows = [...hist.metrics].sort((a, b) => a.date.localeCompare(b.date))
        setHistory(rows)
        setLatest([...rows].reverse().find((r) => r.weight_kg != null) ?? null)
        setLatestBF([...rows].reverse().find((r) => r.body_fat_pct != null) ?? null)
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => { refresh() }, [])

  return { latest, latestBF, history, loading, error, refresh }
}

export type BodyMetricsState = ReturnType<typeof useBodyMetrics>

export function bodyItems(m: BodyMetricsState): CardItem[] {
  if (m.error) return [{ id: 'body:error', size: 'full', node: <ServerNotice /> }]

  const weightPoints = m.history
    .filter((r) => r.weight_kg != null)
    .map((r) => ({ date: format(parseISO(r.date), 'd MMM'), value: r.weight_kg as number }))
  const bfPoints = m.history
    .filter((r) => r.body_fat_pct != null)
    .map((r) => ({ date: format(parseISO(r.date), 'd MMM'), value: r.body_fat_pct as number }))

  const items: CardItem[] = [
    {
      id: 'body:weight',
      node: (
        <MetricCard
          label="Weight"
          unit="kg"
          latestValue={m.latest?.weight_kg ?? null}
          latestDate={m.latest?.date ?? null}
          placeholder="kg, e.g. 80.5"
          onSave={(val) => logMetric({ weight_kg: val }).then(m.refresh)}
        />
      ),
    },
    {
      id: 'body:fat',
      node: (
        <MetricCard
          label="Body fat"
          unit="%"
          latestValue={m.latestBF?.body_fat_pct ?? null}
          latestDate={m.latestBF?.date ?? null}
          placeholder="e.g. 18.5"
          onSave={(val) => logMetric({ body_fat_pct: val }).then(m.refresh)}
        />
      ),
    },
  ]

  if (weightPoints.length > 1) {
    items.push({
      id: 'body:weight_chart',
      size: 'full',
      node: (
        <Card>
          <div style={{ padding: '10px 0 12px', ...cardTitle }}>Weight history</div>
          <MetricChart points={weightPoints} unit="kg" color="var(--color-accent)" />
        </Card>
      ),
    })
  }
  if (bfPoints.length > 1) {
    items.push({
      id: 'body:fat_chart',
      size: 'full',
      node: (
        <Card>
          <div style={{ padding: '10px 0 12px', ...cardTitle }}>Body fat history</div>
          <MetricChart points={bfPoints} unit="%" color="#f59e0b" />
        </Card>
      ),
    })
  }
  return items
}

// ── Metric card ───────────────────────────────────────────────────────────────

function MetricCard({ label, unit, latestValue, latestDate, placeholder, onSave }: {
  label: string
  unit: string
  latestValue: number | null
  latestDate: string | null
  placeholder: string
  onSave: (val: number) => Promise<void>
}) {
  const [input, setInput] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSave() {
    const val = parseFloat(input)
    if (isNaN(val) || val <= 0) return
    setSaving(true)
    await onSave(val)
    setInput('')
    setSaving(false)
  }

  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '10px 0 4px', ...cardTitle }}>{label}</div>

      <div style={{ flex: 1, padding: '8px 0' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, fontVariantNumeric: 'tabular-nums' }}>
          <span style={{ fontSize: 'var(--text-2xl)', fontWeight: 700, lineHeight: 1 }}>
            {latestValue != null ? `${latestValue}` : '—'}
          </span>
          {latestValue != null && (
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>{unit}</span>
          )}
        </div>
        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 4 }}>
          {latestDate ? format(parseISO(latestDate), 'd MMM yyyy') : 'Not logged this month'}
        </div>
      </div>

      <input
        type="number"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && handleSave()}
        placeholder={placeholder}
        disabled={saving}
        style={inputStyle}
        onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }}
        onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }}
      />
      <button
        onClick={handleSave}
        disabled={saving || !input}
        style={{ ...btnGold, marginTop: 8, opacity: input && !saving ? 1 : 0.5, cursor: input && !saving ? 'pointer' : 'not-allowed' }}
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
    </Card>
  )
}

// ── Chart ─────────────────────────────────────────────────────────────────────

function MetricChart({ points, unit, color }: {
  points: Array<{ date: string; value: number }>
  unit: string
  color: string
}) {
  return (
    <ResponsiveContainer width="100%" height={160}>
      <LineChart data={points} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
        <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} interval="preserveStartEnd" />
        <YAxis tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} domain={['auto', 'auto']} />
        <Tooltip
          contentStyle={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, fontSize: 13 }}
          formatter={(v: number) => [`${v} ${unit}`]}
        />
        <Line
          type="monotone"
          dataKey="value"
          stroke={color}
          strokeWidth={2.5}
          dot={points.length <= 30 ? { r: 3, fill: color, strokeWidth: 0 } : false}
          activeDot={{ r: 5 }}
          connectNulls
        />
      </LineChart>
    </ResponsiveContainer>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '8px 10px',
  border: '1.5px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-sm)',
  backgroundColor: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  outline: 'none',
  transition: 'border-color var(--transition-fast)',
  fontFamily: 'var(--font-sans)',
}
