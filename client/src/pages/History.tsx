import React, { useEffect, useState, useCallback } from 'react'
import {
  LineChart, Line, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer,
} from 'recharts'
import { format, startOfMonth, endOfMonth, startOfYear, endOfYear, addMonths, addYears, subMonths, subYears } from 'date-fns'
import { Card } from '../components/Card'
import { PastData } from '../components/PastData'
import { getTrends } from '../api/trends'
import { getYearlyGoals } from '../api/goals'
import type { TrendsResponse, TrendPoint, LiftPoint, YearlyGoal } from '../types'

type RangeMode = 'month' | 'year'

function getRangeBounds(mode: RangeMode, ref: Date): { start: string; end: string; label: string } {
  if (mode === 'month') {
    return {
      start: format(startOfMonth(ref), 'yyyy-MM-dd'),
      end:   format(endOfMonth(ref),   'yyyy-MM-dd'),
      label: format(ref, 'MMMM yyyy'),
    }
  }
  return {
    start: format(startOfYear(ref),  'yyyy-MM-dd'),
    end:   format(endOfYear(ref),    'yyyy-MM-dd'),
    label: format(ref, 'yyyy'),
  }
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function History() {
  const [mode, setMode]       = useState<RangeMode>('month')
  const [ref, setRef]         = useState(new Date())
  const [data, setData]       = useState<TrendsResponse | null>(null)
  const [yearly, setYearly]   = useState<YearlyGoal[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(false)
  const [liftEx, setLiftEx]   = useState('')
  const [pastOpen, setPastOpen] = useState(false)

  const { start, end, label } = getRangeBounds(mode, ref)
  const isAtPresent = mode === 'month'
    ? ref >= startOfMonth(new Date())
    : ref.getFullYear() >= new Date().getFullYear()

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const [trends, goals] = await Promise.all([
        getTrends(start, end),
        getYearlyGoals(new Date().getFullYear()),
      ])
      setData(trends)
      setYearly(goals.goals)
      if (!liftEx && trends.lift_exercises.length) setLiftEx(trends.lift_exercises[0])
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [start, end])  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load() }, [load])

  function navigate(dir: -1 | 1) {
    setRef((r) => mode === 'month' ? (dir === 1 ? addMonths(r, 1) : subMonths(r, 1))
                                   : (dir === 1 ? addYears(r, 1)  : subYears(r, 1)))
  }

  // Bucket daily points into weeks or months for bar charts
  function bucketPoints(points: TrendPoint[]): Array<{ label: string; value: number }> {
    if (mode === 'month') {
      // bucket by day-of-month groups of 7
      const days = Array.from({ length: endOfMonth(ref).getDate() }, (_, i) => {
        const d = format(new Date(ref.getFullYear(), ref.getMonth(), i + 1), 'yyyy-MM-dd')
        const pt = points.find((p) => p.date === d)
        return { label: i % 7 === 0 ? String(i + 1) : '', value: pt?.value ?? 0 }
      })
      return days
    }
    // year → bucket by month
    return Array.from({ length: 12 }, (_, i) => {
      const monthStr = format(new Date(ref.getFullYear(), i, 1), 'yyyy-MM')
      const total = points
        .filter((p) => p.date.startsWith(monthStr))
        .reduce((s, p) => s + p.value, 0)
      return { label: 'JFMAMJJASOND'[i], value: total }
    })
  }

  // For line charts — format date label
  function fmtDate(d: string) {
    return format(new Date(d + 'T12:00'), mode === 'month' ? 'd MMM' : 'MMM yy')
  }

  const liftPoints: Array<{ date: string; value: number; reps: number }> =
    data?.lift_points
      .filter((p) => p.exercise === liftEx)
      .map((p) => ({ date: fmtDate(p.date), value: p.value, reps: p.reps })) ?? []

  const bestLift: LiftPoint | null =
    data?.lift_points
      .filter((p) => p.exercise === liftEx)
      .reduce<LiftPoint | null>((best, p) => (!best || p.value > best.value ? p : best), null) ?? null

  return (
    <main style={layoutStyle}>
      {/* ── Period selector ── */}
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0 4px' }}>
          <div style={chipRowStyle}>
            {(['month', 'year'] as RangeMode[]).map((m) => (
              <button key={m} onClick={() => { setMode(m); setRef(new Date()) }}
                style={m === mode ? selectedChipStyle : chipStyle}>
                {m.charAt(0).toUpperCase() + m.slice(1)}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={() => navigate(-1)} style={navBtnStyle}>‹</button>
            <button onClick={() => navigate(1)} disabled={isAtPresent} style={{ ...navBtnStyle, opacity: isAtPresent ? 0.35 : 1, cursor: isAtPresent ? 'default' : 'pointer' }}>›</button>
          </div>
        </div>
        <div style={{ fontSize: 'var(--text-xl)', fontWeight: 700, paddingBottom: 6 }}>{label}</div>
      </Card>

      {loading ? (
        <SkeletonCards />
      ) : error ? (
        <ErrorMsg />
      ) : data ? (
        <>
      {/* ── Add past data ── */}
          <div>
            <button
              onClick={() => setPastOpen((o) => !o)}
              style={outlineBtnStyle}
            >
              {pastOpen ? 'Hide past data' : 'Add past data'}
            </button>
            {pastOpen && (
              <div style={{ marginTop: 'var(--space-4)' }}>
                <PastData />
              </div>
            )}
          </div>

          {/* ── Summary ── */}
          <Card>
            <PanelHeader title="Summary" />
            <div style={summaryGridStyle}>
              {[
                { value: data.summary.workout_days,                                   label: 'workout days' },
                { value: data.summary.total_km.toFixed(1),                            label: 'km walked or run' },
                { value: data.summary.total_units.toFixed(1),                         label: 'alcohol units' },
                { value: data.summary.drink_free_days,                                label: 'drink-free days' },
                { value: data.summary.avg_protein != null ? Math.round(data.summary.avg_protein) : '–', label: 'avg protein (g)' },
                { value: data.summary.avg_calories != null ? Math.round(data.summary.avg_calories) : '–', label: 'avg calories' },
              ].map((s) => (
                <div key={s.label}>
                  <b style={{ display: 'block', fontSize: 'var(--text-2xl)', fontWeight: 700, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>
                    {s.value}
                  </b>
                  <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)' }}>{s.label}</span>
                </div>
              ))}
            </div>
          </Card>

          {/* ── Weight ── */}
          <Card>
            <PanelHeader title="Weight" />
            <LineChartPanel
              points={data.weight_points.map((p) => ({ ...p, date: fmtDate(p.date) }))}
              unit="kg"
              color="var(--color-accent)"
              emptyMsg="No weight entries in this period."
            />
          </Card>

          {/* ── Body fat ── */}
          <Card>
            <PanelHeader title="Body fat" />
            <LineChartPanel
              points={data.body_fat_points.map((p) => ({ ...p, date: fmtDate(p.date) }))}
              unit="%"
              color="#f59e0b"
              emptyMsg="No body fat entries in this period."
            />
          </Card>

          {/* ── Lifts ── */}
          <Card>
            <PanelHeader title="Lifts" />
            {data.lift_exercises.length === 0 ? (
              <EmptyMsg msg="Log some sets to see lift progress." />
            ) : (
              <>
                <select
                  value={liftEx}
                  onChange={(e) => setLiftEx(e.target.value)}
                  style={selectStyle}
                >
                  {data.lift_exercises.map((ex) => (
                    <option key={ex} value={ex}>{ex}</option>
                  ))}
                </select>
                <div style={{ marginTop: 10 }}>
                  <LineChartPanel
                    points={liftPoints}
                    unit="kg"
                    color="var(--color-accent)"
                    emptyMsg="No sets logged for this exercise in this period."
                  />
                </div>
                {bestLift && (
                  <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 6 }}>
                    Heaviest: {bestLift.value} kg × {bestLift.reps} on {format(new Date(bestLift.date + 'T12:00'), 'd MMM yyyy')}
                  </p>
                )}
              </>
            )}
          </Card>

          {/* ── Alcohol ── */}
          <Card>
            <PanelHeader title="Alcohol units" />
            <BarChartPanel
              buckets={bucketPoints(data.alcohol_daily)}
              color="var(--color-warning)"
              emptyMsg="No drinks logged in this period."
            />
            <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 6 }}>
              {data.summary.total_units.toFixed(1)} units, {data.summary.drink_free_days} drink-free {data.summary.drink_free_days === 1 ? 'day' : 'days'}
            </p>
          </Card>

          {/* ── Distance ── */}
          <Card>
            <PanelHeader title="Distance walked or run (km)" />
            <BarChartPanel
              buckets={bucketPoints(data.distance_daily)}
              color="var(--color-accent)"
              emptyMsg="No activities logged in this period."
            />
          </Card>

          {/* ── Yearly goals ── */}
          {yearly.length > 0 && (
            <Card>
              <PanelHeader title={`${new Date().getFullYear()} Goals`} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)', paddingTop: 'var(--space-2)' }}>
                {yearly.map((g) => {
                  const pct = Math.min(g.current / g.target, 1)
                  const done = g.direction === 'above' ? g.current >= g.target : g.current <= g.target
                  return (
                    <div key={g.goal_key}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>{g.label}</span>
                        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                          {g.current} / {g.target} {g.unit}
                        </span>
                      </div>
                      <div style={{ height: 8, borderRadius: 4, backgroundColor: 'var(--color-border)', overflow: 'hidden' }}>
                        <div style={{
                          height: '100%',
                          width: `${pct * 100}%`,
                          backgroundColor: done ? 'var(--color-success)' : 'var(--color-accent)',
                          borderRadius: 4,
                          transition: 'width var(--transition-base)',
                        }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </Card>
          )}
        </>
      ) : null}
    </main>
  )
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function PanelHeader({ title }: { title: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', padding: '10px 0 4px' }}>
      <h2 style={{ margin: 0, fontSize: 'var(--text-base)', fontWeight: 700 }}>{title}</h2>
    </div>
  )
}

function EmptyMsg({ msg }: { msg: string }) {
  return <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', padding: '6px 0 2px' }}>{msg}</p>
}

function ErrorMsg() {
  return <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)' }}>Server not reachable — start the server and refresh.</p>
}

function SkeletonCards() {
  return (
    <>
      {[180, 220, 220, 180, 180].map((h, i) => (
        <div key={i} style={{
          height: h,
          backgroundColor: 'var(--color-surface)',
          borderRadius: 'var(--radius-xl)',
          border: '1px solid var(--color-border)',
          animation: 'pulse 1.5s ease-in-out infinite',
        }} />
      ))}
    </>
  )
}

interface LineChartPanelProps {
  points: Array<{ date: string; value: number }>
  unit: string
  color: string
  emptyMsg: string
}

function LineChartPanel({ points, unit, color, emptyMsg }: LineChartPanelProps) {
  if (points.length === 0) return <EmptyMsg msg={emptyMsg} />

  const first = points[0]
  const last = points[points.length - 1]
  const change = last.value - first.value

  return (
    <>
      <ResponsiveContainer width="100%" height={160}>
        <LineChart data={points} margin={{ top: 5, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
          <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} interval="preserveStartEnd" />
          <YAxis tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} domain={['auto', 'auto']} />
          <Tooltip
            contentStyle={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, fontSize: 13 }}
            formatter={(v: number) => [`${v} ${unit}`]}
          />
          <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2.5}
            dot={points.length <= 45 ? { r: 3, fill: color, strokeWidth: 0 } : false}
            activeDot={{ r: 5 }} connectNulls />
        </LineChart>
      </ResponsiveContainer>
      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', marginTop: 4 }}>
        <span>{first.date}: {first.value.toFixed(1)} {unit}</span>
        <span>{last.date}: {last.value.toFixed(1)} {unit}</span>
      </div>
      {points.length > 1 && (
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', marginTop: 4 }}>
          {change > 0 ? '+' : ''}{change.toFixed(1)} {unit} over the period
        </p>
      )}
    </>
  )
}

interface BarChartPanelProps {
  buckets: Array<{ label: string; value: number }>
  color: string
  emptyMsg: string
}

function BarChartPanel({ buckets, color, emptyMsg }: BarChartPanelProps) {
  const hasData = buckets.some((b) => b.value > 0)
  if (!hasData) return <EmptyMsg msg={emptyMsg} />

  return (
    <ResponsiveContainer width="100%" height={120}>
      <BarChart data={buckets} margin={{ top: 5, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} />
        <YAxis tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} />
        <Tooltip
          contentStyle={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, fontSize: 13 }}
          formatter={(v: number) => [v.toFixed(1)]}
        />
        <Bar dataKey="value" fill={color} radius={[2, 2, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const layoutStyle: React.CSSProperties = {
  maxWidth: 520,
  margin: '0 auto',
  padding: '16px 16px 24px',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
}

const summaryGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr 1fr',
  gap: '16px 10px',
  padding: '10px 0 4px',
}

const chipRowStyle: React.CSSProperties = {
  display: 'flex',
  gap: 8,
}

const chipStyle: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  borderRadius: 'var(--radius-full)',
  padding: '6px 14px',
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
  color: 'var(--color-text-primary)',
}

const selectedChipStyle: React.CSSProperties = {
  ...chipStyle,
  background: 'var(--color-accent-light)',
  borderColor: 'var(--color-accent)',
  color: 'var(--color-accent-dark)',
  fontWeight: 600,
}

const navBtnStyle: React.CSSProperties = {
  width: 36,
  height: 36,
  borderRadius: '50%',
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  cursor: 'pointer',
  fontSize: 18,
  display: 'grid',
  placeItems: 'center',
  color: 'var(--color-text-secondary)',
}

const selectStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-sm)',
  backgroundColor: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  outline: 'none',
  marginTop: 4,
}

const outlineBtnStyle: React.CSSProperties = {
  border: '1.5px solid var(--color-accent)',
  borderRadius: 'var(--radius-xl)',
  background: 'none',
  color: 'var(--color-accent-dark)',
  padding: '10px 20px',
  fontWeight: 500,
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
}
