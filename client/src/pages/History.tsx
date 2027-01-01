import React, { useEffect, useState, useCallback } from 'react'
import {
  LineChart, Line, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer,
} from 'recharts'
import {
  format, startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear, endOfYear,
  addMonths, addQuarters, addYears, addDays, subMonths, subQuarters, subYears,
  differenceInCalendarDays, getQuarter,
} from 'date-fns'
import { Card } from '../components/Card'
import { PastData } from '../components/PastData'
import { getTrends } from '../api/trends'
import { getYearlyGoals, getParkruns } from '../api/goals'
import { getWorkoutDays } from '../api/workouts'
import { deleteSession, getSessionsInRange } from '../api/workoutSessions'
import { SessionEditor, WeightsDayRow, WorkoutHistory } from '../components/WorkoutSessions'
import { getBooks } from '../api/books'
import { getCustomGoals, getCustomGoalHistory } from '../api/customGoals'
import { getFitnessHistory } from '../api/fitnessGoals'
import type { CustomGoalHistory } from '../api/customGoals'
import { useAuth } from '../components/AuthContext'
import { useUnits } from '../components/UnitsContext'
import { hoursAndMinutes } from '../components/WellnessCards'
import { fromKm, fromMiles, isMilesUnit, distanceLabel, distanceWord, distanceShort, weightScale, liftScale, formatLift, trim } from '../utils/units'
import type { FitnessGoalHistory, FitnessMeasureHistory, TrendsResponse, TrendPoint, LiftPoint, YearlyGoal, WorkoutDay, WorkoutSession, WorkoutSet, ParkrunEntry, Book } from '../types'

type RangeMode = 'month' | 'quarter' | 'year'

function getRangeBounds(mode: RangeMode, ref: Date): { start: string; end: string; label: string } {
  if (mode === 'month') {
    return {
      start: format(startOfMonth(ref), 'yyyy-MM-dd'),
      end:   format(endOfMonth(ref),   'yyyy-MM-dd'),
      label: format(ref, 'MMMM yyyy'),
    }
  }
  if (mode === 'quarter') {
    return {
      start: format(startOfQuarter(ref), 'yyyy-MM-dd'),
      end:   format(endOfQuarter(ref),   'yyyy-MM-dd'),
      label: `Q${getQuarter(ref)} ${format(ref, 'yyyy')} (${format(startOfQuarter(ref), 'MMM')} to ${format(endOfQuarter(ref), 'MMM')})`,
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
  return <HistoryView />
}

/**
 * The History page. With `fixedMode` it becomes a single-period view (the Year dashboard uses
 * fixedMode="year"): no period selector or past-data import, and `header` is shown at the top.
 */
export function HistoryView({ fixedMode, header }: { fixedMode?: RangeMode; header?: React.ReactNode }) {
  const units = useUnits()
  /** A run or walk goal (kept in miles) with its amounts and label in the chosen distance unit. */
  const toDistance = (g: YearlyGoal): YearlyGoal => {
    const c = (v: number | null) => (v === null ? null : Math.round(fromMiles(v, units.distance) * 10) / 10)
    return {
      ...g, label: distanceLabel(g.label, units.distance), unit: distanceShort(units.distance) === 'mi' ? g.unit : 'km',
      target: c(g.target) as number, current: c(g.current) as number, q1: c(g.q1), q2: c(g.q2), q3: c(g.q3), q4: c(g.q4),
    }
  }
  const [mode, setMode]       = useState<RangeMode>(fixedMode ?? 'month')
  const [ref, setRef]         = useState(new Date())
  const [data, setData]       = useState<TrendsResponse | null>(null)
  const [yearly, setYearly]   = useState<YearlyGoal[]>([])
  const [workoutDays, setWorkoutDays] = useState<WorkoutDay[]>([])
  const [sessions, setSessions] = useState<WorkoutSession[]>([])
  const [weightsDays, setWeightsDays] = useState<string[]>([])
  const [editingSession, setEditingSession] = useState<WorkoutSession | null>(null)
  const [parkruns, setParkruns] = useState<ParkrunEntry[]>([])
  const [books, setBooks] = useState<Book[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(false)
  const [liftEx, setLiftEx]   = useState('')
  const [pastOpen, setPastOpen] = useState(false)
  const [myGoals, setMyGoals] = useState<CustomGoalHistory[]>([])
  const [fitness, setFitness] = useState<FitnessGoalHistory[]>([])
  // The original account sees every chart. A new account only sees what it has data for, plus its own goals.
  const { user } = useAuth()
  const isNew = !!user && !user.isOwner

  const { start, end, label } = getRangeBounds(mode, ref)
  const isAtPresent = mode === 'month'
    ? ref >= startOfMonth(new Date())
    : mode === 'quarter'
      ? ref >= startOfQuarter(new Date())
      : ref.getFullYear() >= new Date().getFullYear()

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const [trends, goals, wDays, sessionList, pRuns, bookList, mine, fit] = await Promise.all([
        getTrends(start, end),
        getYearlyGoals(ref.getFullYear(), { start, end }),
        getWorkoutDays(start, end).catch(() => ({ days: [] as WorkoutDay[] })),
        getSessionsInRange(start, end).catch(() => ({ sessions: [] as WorkoutSession[], weightsDays: [] as string[] })),
        getParkruns({ start, end }).catch(() => ({ parkruns: [] as ParkrunEntry[] })),
        getBooks().catch(() => ({ books: [] as Book[] })),
        !fixedMode ? getCustomGoalHistory(start, end).catch(() => [] as CustomGoalHistory[]) : Promise.resolve([] as CustomGoalHistory[]),
        getFitnessHistory(start, end).catch(() => [] as FitnessGoalHistory[]),
      ])
      setMyGoals(mine)
      setFitness(fit)
      setData(trends)
      setWorkoutDays(wDays.days)
      setSessions(sessionList.sessions)
      setWeightsDays(sessionList.weightsDays)
      setParkruns(pRuns.parkruns)
      setBooks(bookList.books.filter((b) => b.status === 'Finished'))
      let list = goals.goals
      if (mode === 'year' && ref.getFullYear() === new Date().getFullYear()) {
        const custom = await getCustomGoals().catch(() => null)
        const mine = (custom?.goals ?? []).filter((g) => g.period === 'year' && g.input_type !== 'weight' && (g.stopped_year == null || ref.getFullYear() < g.stopped_year)).map((g) => ({
          id: g.id, year: ref.getFullYear(), goal_key: `custom_${g.id}`, target: g.target, direction: g.direction,
          label: g.label, unit: g.unit, q1: g.q1, q2: g.q2, q3: g.q3, q4: g.q4, current: g.current,
        }) as YearlyGoal)
        // A count and amount goal has two yearly figures: the sessions and the amount
        const amounts = (custom?.goals ?? []).filter((g) => g.period === 'year' && g.input_type === 'both' && (g.stopped_year == null || ref.getFullYear() < g.stopped_year)).map((g) => ({
          id: g.id, year: ref.getFullYear(), goal_key: `custom_${g.id}_amount`, target: g.amount_target ?? 0, direction: 'above' as const,
          label: `${g.label} (${g.amount_unit || 'amount'})`, unit: g.amount_unit ?? '', q1: null, q2: null, q3: null, q4: null, current: g.amount_current ?? 0,
        }) as YearlyGoal)
        list = [...list, ...mine, ...amounts]
      }
      setYearly(list)
      if (!liftEx && trends.lift_exercises.length) setLiftEx(trends.lift_exercises[0])
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [start, end, isNew, fixedMode])  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load() }, [load])

  function navigate(dir: -1 | 1) {
    setRef((r) => mode === 'month' ? (dir === 1 ? addMonths(r, 1) : subMonths(r, 1))
                : mode === 'quarter' ? (dir === 1 ? addQuarters(r, 1) : subQuarters(r, 1))
                : (dir === 1 ? addYears(r, 1) : subYears(r, 1)))
  }

  // Bucket daily points into weeks or months for bar charts
  /** Like bucketPoints, but each bar is the average a day over the days that have data (steps), not the total. */
  function averagePoints(points: TrendPoint[]): Array<{ label: string; value: number }> {
    const counts = bucketPoints(points.map((p) => ({ ...p, value: 1 })))
    return bucketPoints(points).map((b, i) => ({ ...b, value: counts[i].value ? Math.round(b.value / counts[i].value) : 0 }))
  }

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
    if (mode === 'quarter') {
      // quarter -> one bar per week, labelled where a new month starts
      const qs = startOfQuarter(ref)
      const weeks = Math.ceil((differenceInCalendarDays(endOfQuarter(ref), qs) + 1) / 7)
      return Array.from({ length: weeks }, (_, i) => {
        const ws = addDays(qs, i * 7)
        const from = format(ws, 'yyyy-MM-dd')
        const to = format(addDays(ws, 6), 'yyyy-MM-dd')
        const total = points.filter((p) => p.date >= from && p.date <= to).reduce((s, p) => s + p.value, 0)
        return { label: ws.getDate() <= 7 ? format(ws, 'MMM') : '', value: total }
      })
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
    return format(new Date(d + 'T12:00'), mode === 'year' ? 'MMM yy' : 'd MMM')
  }

  const liftPoints: Array<{ date: string; value: number; reps: number }> =
    data?.lift_points
      .filter((p) => p.exercise === liftEx)
      .map((p) => ({ date: fmtDate(p.date), value: p.value, reps: p.reps })) ?? []

  const bestLift: LiftPoint | null =
    data?.lift_points
      .filter((p) => p.exercise === liftEx)
      .reduce<LiftPoint | null>((best, p) => (!best || p.value > best.value ? p : best), null) ?? null

  // New accounts: leave out a chart until the account has data for it
  const show = (k: keyof NonNullable<TrendsResponse['has']>) => !isNew || !data?.has || data.has[k]
  const anything = !isNew || sessions.length > 0 || weightsDays.length > 0 || myGoals.length > 0 || fitness.length > 0 || yearly.length > 0 || parkruns.length > 0 || books.length > 0
    || (!!data?.has && Object.values(data.has).some(Boolean))
  return (
    <main style={layoutStyle}>
      {header}
      {/* ── Period selector ── */}
      {!fixedMode && (
      <Card>
        {/* Wraps on a very small phone, so the arrows drop below the buttons instead of going off the edge */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, padding: '8px 0 4px' }}>
          <div style={chipRowStyle}>
            {(['month', 'quarter', 'year'] as RangeMode[]).map((m) => (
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
      )}
      {loading ? (
        <SkeletonCards />
      ) : error ? (
        <ErrorMsg />
      ) : data ? (
        <>
          {/* ── Yearly goals ── */}
          {yearly.length > 0 && (
            <Card>
              <PanelHeader title={mode === 'year' ? `${ref.getFullYear()} Goals` : mode === 'quarter' ? `Goals, Q${getQuarter(ref)} ${ref.getFullYear()}` : `Goals, ${label}`} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)', paddingTop: 'var(--space-2)' }}>
                {yearly.map((raw) => {
                  // Run and walk goals are kept in miles: show them in the chosen distance unit
                  const g = isMilesUnit(raw.unit) ? toDistance(raw) : raw
                  // Year: the year target. Quarter: that quarter's share of it. Month: no target, just the amount.
                  const rawTarget = targetFor(g, mode, getQuarter(ref))
                  const target = rawTarget === null ? null : Math.round(rawTarget * 10) / 10
                  if (target === null) {
                    return (
                      <div key={g.goal_key} style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>{g.label}</span>
                        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>{g.current} {g.unit}</span>
                      </div>
                    )
                  }
                  const pct = Math.min(g.current / target, 1)
                  // Reach goals: brand grey while working towards the goal, brand gold once it is reached.
                  // Stay-under goals (alcohol): gold while under the limit and within pace, or once the period
                  // ends under it; grey when above pace; the warning colour once the limit is passed.
                  const under = g.direction === 'below' ? stayUnderStatus(g.current, target, elapsedShare(start, end)) : null
                  const barColor = under
                    ? under.color
                    : g.current >= target ? 'var(--color-accent)' : 'var(--color-text-muted)'
                  return (
                    <div key={g.goal_key}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>{g.label}</span>
                        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                          {g.current} / {target} {g.unit}
                        </span>
                      </div>
                      <div style={{ height: 8, borderRadius: 4, backgroundColor: 'var(--color-border)', overflow: 'hidden' }}>
                        <div style={{
                          height: '100%',
                          width: `${pct * 100}%`,
                          backgroundColor: barColor,
                          borderRadius: 4,
                          transition: 'width var(--transition-base)',
                        }} />
                      </div>
                      {under && (
                        <div style={{ fontSize: 'var(--text-xs)', marginTop: 4, color: under.status === 'over' ? 'var(--color-warning)' : 'var(--color-text-muted)' }}>
                          {under.text}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </Card>
          )}
      {/* ── Add past data ── */}
          {!fixedMode && (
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
          )}

          {/* ── Your own daily, weekly and monthly goals ── */}
          {myGoals.map((g) => g.input_type === 'both' ? (
            <Card key={g.id}>
              <PanelHeader title={g.label} />
              <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>{g.unit || 'Sessions'}</div>
              <BarChartPanel buckets={bucketPoints(g.points)} color="var(--color-accent)" emptyMsg={`No ${g.label.toLowerCase()} sessions in this period.`} whole />
              <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, marginTop: 'var(--space-3)' }}>{g.amount_unit || 'Amount'}</div>
              <BarChartPanel buckets={bucketPoints(g.amount_points ?? [])} color="var(--color-accent)" emptyMsg={`No ${g.amount_unit || 'amount'} logged for ${g.label.toLowerCase()} in this period.`} />
              <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 6 }}>
                {`${g.total} ${g.total === 1 ? 'session' : 'sessions'}, ${Math.round((g.amount_total ?? 0) * 10) / 10}${g.amount_unit ? ` ${g.amount_unit}` : ''} in total`}
                {g.days_logged ? ` over ${g.days_logged} ${g.days_logged === 1 ? 'day' : 'days'}` : ''}
              </p>
              <SessionDetails goal={g} />
            </Card>
          ) : (
            <Card key={g.id}>
              <PanelHeader title={g.label} />
              {g.input_type === 'mood' ? (
                <LineChartPanel
                  points={g.points.map((p) => ({ date: fmtDate(p.date), value: p.value }))}
                  unit="/ 5"
                  color="var(--color-accent)"
                  emptyMsg="No moods logged in this period."
                />
              ) : (
                <BarChartPanel
                  buckets={bucketPoints(g.points)}
                  color={g.direction === 'below' ? 'var(--color-warning)' : 'var(--color-accent)'}
                  emptyMsg={`Nothing logged for ${g.label.toLowerCase()} in this period.`}
                />
              )}
              <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 6 }}>
                {g.input_type === 'mood'
                  ? (g.days_logged ? `Average ${Math.round((g.total / g.days_logged) * 10) / 10} out of 5 over ${g.days_logged} ${g.days_logged === 1 ? 'day' : 'days'}` : '')
                  : g.input_type === 'toggle'
                    ? `${g.days_logged} ${g.days_logged === 1 ? 'day' : 'days'} done`
                    : `${Math.round(g.total * 10) / 10}${g.unit ? ` ${g.unit}` : ''} in total, ${g.days_logged} ${g.days_logged === 1 ? 'day' : 'days'} logged`}
              </p>
            </Card>
          ))}
          {/* ── Run and walk goals: how each target did in this period ── */}
          {fitness.map((g) => (
            <Card key={`fitness-${g.id}`}>
              <PanelHeader title={g.label} />
              {g.measures.map((m) => <FitnessMeasureHistoryRow key={m.id} m={m} mode={mode} />)}
            </Card>
          ))}
          {isNew && !anything && (
            <Card>
              <PanelHeader title="Nothing here yet" />
              <EmptyMsg msg={fixedMode ? 'Add a yearly goal in Settings and it will show up here.' : 'Add a goal in Settings, or add past data above, and your history will build up here.'} />
            </Card>
          )}
          {/* ── Workouts: weights days and classes, circuits and home workouts (including Apple Health and Garmin), counted and listed together ── */}
          {(show('workouts') || sessions.length > 0 || weightsDays.length > 0) && (
            <Card>
              <PanelHeader title="Workouts" />
              {sessions.length === 0 && weightsDays.length === 0 && workoutDays.length === 0 ? (
                <EmptyMsg msg="No workouts in this period." />
              ) : (
                <WorkoutHistory
                  sessions={sessions}
                  // A day saved in the workout builder shows its sets. A day only ticked as done is a plain line.
                  weightsDays={[...new Set([...weightsDays, ...workoutDays.filter((d) => d.sets.length > 0).map((d) => d.date)])]}
                  renderWeightsDay={(date) => {
                    const day = workoutDays.find((d) => d.date === date)
                    return day ? <WorkoutDayRow day={day} /> : <WeightsDayRow date={date} />
                  }}
                  onEditSession={setEditingSession}
                  onDeleteSession={async (s) => {
                    if (!window.confirm(`Delete ${s.name || 'this session'} on ${format(new Date(s.date + 'T12:00'), 'd MMM')}?`)) return
                    try { await deleteSession(s.id); await load() } catch { window.alert("Couldn't delete the session. Try again.") }
                  }}
                />
              )}
            </Card>
          )}
          {editingSession && <SessionEditor session={editingSession} onClose={() => setEditingSession(null)} onSaved={load} />}
          {/* ── Weight ── */}
          {show('weight') && (
            <Card>
              <PanelHeader title="Weight" />
              <LineChartPanel
                points={data.weight_points.map((p) => ({ ...p, date: fmtDate(p.date), value: weightScale(units.weight).toValue(p.value) }))}
                unit=""
                format={weightScale(units.weight).format}
                color="var(--color-accent)"
                emptyMsg="No weight entries in this period."
              />
            </Card>
          )}

          {/* ── Body fat ── */}
          {show('body_fat') && (
            <Card>
              <PanelHeader title="Body fat" />
              <LineChartPanel
                points={data.body_fat_points.map((p) => ({ ...p, date: fmtDate(p.date) }))}
                unit="%"
                color="#f59e0b"
                emptyMsg="No body fat entries in this period."
              />
            </Card>
          )}

          {/* ── Lifts ── */}
          {show('lifts') && (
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
                      points={liftPoints.map((p) => ({ ...p, value: liftScale(units.weight).toValue(p.value) }))}
                      unit=""
                      format={liftScale(units.weight).format}
                      color="var(--color-accent)"
                      emptyMsg="No sets logged for this exercise in this period."
                    />
                  </div>
                  {bestLift && (
                    <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 6 }}>
                      Heaviest: {formatLift(bestLift.value, units.weight)} × {bestLift.reps} on {format(new Date(bestLift.date + 'T12:00'), 'd MMM yyyy')}
                    </p>
                  )}
                </>
              )}
            </Card>
          )}

          {/* ── Alcohol ── */}
          {show('alcohol') && (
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
          )}

          {/* ── Distance ── */}
          {show('distance') && (
            <Card>
              <PanelHeader title={`Distance walked or run (${distanceWord(units.distance)})`} />
              <BarChartPanel
                buckets={bucketPoints(data.distance_daily.map((p) => ({ ...p, value: fromKm(p.value, units.distance) })))}
                color="var(--color-accent)"
                emptyMsg="No activities logged in this period."
              />
            </Card>
          )}

          {/* ── Steps and sleep (from the watch) ── */}
          {data.has?.steps && (
            <Card>
              <PanelHeader title={mode === 'month' ? 'Steps a day' : 'Steps, average a day'} />
              <BarChartPanel
                buckets={averagePoints(data.steps_daily ?? [])}
                color="var(--color-accent)"
                emptyMsg="No steps synced in this period."
                whole
              />
              {(data.steps_daily ?? []).length > 0 && (
                <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 6 }}>
                  {Math.round((data.steps_daily ?? []).reduce((s, p) => s + p.value, 0) / (data.steps_daily ?? []).length).toLocaleString('en-GB')} a day on average,{' '}
                  {(data.steps_daily ?? []).reduce((s, p) => s + p.value, 0).toLocaleString('en-GB')} in all
                </p>
              )}
            </Card>
          )}
          {data.has?.sleep && (
            <Card>
              <PanelHeader title="Sleep" />
              <LineChartPanel
                points={(data.sleep_daily ?? []).map((p) => ({ ...p, date: fmtDate(p.date) }))}
                unit=""
                format={(h) => hoursAndMinutes(Math.abs(h) * 60)}
                color="var(--color-accent)"
                emptyMsg="No sleep recorded in this period."
              />
              {(data.sleep_daily ?? []).length > 0 && (
                <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 6 }}>
                  {hoursAndMinutes(((data.sleep_daily ?? []).reduce((s, p) => s + p.value, 0) / (data.sleep_daily ?? []).length) * 60)} a night on average
                </p>
              )}
            </Card>
          )}

          {/* ── 5K times ── */}
          {show('five_k') && (
            <Card>
              <PanelHeader title="5K run times" />
              <FiveKPanel points={(data.run_5k_points ?? []).map((p) => ({ ...p, label: fmtDate(p.date) }))} />
            </Card>
          )}
          {/* ── Parkruns in the period being viewed ── */}
          {parkruns.length > 0 && <ParkrunCard title={`Parkruns, ${label}`} runs={parkruns} />}
          {/* ── Books and audiobooks finished in the period ── */}
          <BookListCard title={`Books, ${label}`} books={books} kind="Book" start={start} end={end} />
          <BookListCard title={`Audiobooks, ${label}`} books={books} kind="Audiobook" start={start} end={end} />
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
  /** Writes a value with its unit, e.g. "12 st 9 lb". Without it, the value and unit are shown to 1 decimal place. */
  format?: (value: number) => string
  color: string
  emptyMsg: string
}

function LineChartPanel({ points, unit, format: fmt, color, emptyMsg }: LineChartPanelProps) {
  if (points.length === 0) return <EmptyMsg msg={emptyMsg} />
  const show = fmt ?? ((v: number) => `${trim(Math.abs(v))} ${unit}`)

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
            formatter={(v) => [show(Number(v))]}
          />
          <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2.5}
            dot={points.length <= 45 ? { r: 3, fill: color, strokeWidth: 0 } : false}
            activeDot={{ r: 5 }} connectNulls />
        </LineChart>
      </ResponsiveContainer>
      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', marginTop: 4 }}>
        <span>{first.date}: {show(first.value)}</span>
        <span>{last.date}: {show(last.value)}</span>
      </div>
      {points.length > 1 && (
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', marginTop: 4 }}>
          {change > 0 ? '+' : change < 0 ? '−' : ''}{show(change)} over the period
        </p>
      )}
    </>
  )
}

/** Minutes to "25:57" */
function mmss(minutes: number): string {
  const total = Math.round(minutes * 60)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** 5K times over the period. Lower is faster, so the change line says faster or slower. */
function FiveKPanel({ points }: { points: Array<{ date: string; label: string; km: number; value: number }> }) {
  if (points.length === 0) return <EmptyMsg msg="No timed runs of about 5 km in this period." />
  const first = points[0]
  const last = points[points.length - 1]
  const best = points.reduce((b, p) => (p.value < b.value ? p : b))
  const change = last.value - first.value
  return (
    <>
      <ResponsiveContainer width="100%" height={160}>
        <LineChart data={points} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} interval="preserveStartEnd" />
          <YAxis tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} domain={['auto', 'auto']} tickFormatter={(v) => mmss(Number(v))} />
          <Tooltip
            contentStyle={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, fontSize: 13 }}
            formatter={(v, _n, item) => [`${mmss(Number(v))} (${(item.payload as { km: number }).km} km run)`]}
          />
          <Line type="monotone" dataKey="value" stroke="var(--color-success)" strokeWidth={2.5}
            dot={points.length <= 45 ? { r: 3, fill: 'var(--color-success)', strokeWidth: 0 } : false}
            activeDot={{ r: 5 }} connectNulls />
        </LineChart>
      </ResponsiveContainer>
      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', marginTop: 4 }}>
        <span>Best: {mmss(best.value)} on {format(new Date(best.date + 'T12:00'), 'd MMM yyyy')}</span>
        <span>{points.length} {points.length === 1 ? 'run' : 'runs'}</span>
      </div>
      {points.length > 1 && Math.round(Math.abs(change) * 60) > 0 && (
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', marginTop: 4 }}>
          {mmss(Math.abs(change))} {change < 0 ? 'faster' : 'slower'} at the end of the period than at the start
        </p>
      )}
      <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', marginTop: 4 }}>
        Runs of 4.8 to 5.3 km, each time scaled to exactly 5 km.
      </p>
    </>
  )
}

interface BarChartPanelProps {
  buckets: Array<{ label: string; value: number }>
  color: string
  emptyMsg: string
  /** Whole numbers with thousands separators (steps), instead of one decimal place */
  whole?: boolean
}

function BarChartPanel({ buckets, color, emptyMsg, whole = false }: BarChartPanelProps) {
  const hasData = buckets.some((b) => b.value > 0)
  if (!hasData) return <EmptyMsg msg={emptyMsg} />

  return (
    <ResponsiveContainer width="100%" height={120}>
      <BarChart data={buckets} margin={{ top: 5, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} />
        <YAxis tick={{ fontSize: 10, fill: 'var(--color-text-muted)' }} tickFormatter={whole ? (v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v)) : undefined} />
        <Tooltip
          contentStyle={{ backgroundColor: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 10, fontSize: 13 }}
          formatter={(v) => [whole ? Math.round(Number(v)).toLocaleString('en-GB') : Number(v).toFixed(1)]}
        />
        <Bar dataKey="value" fill={color} radius={[2, 2, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** The target to measure against for the period, or null when none applies (a single month). */
/** How much of the period has gone, from 0 (not started) to 1 (finished). */
function elapsedShare(start: string, end: string): number {
  const day = 24 * 60 * 60 * 1000
  const from = new Date(start + 'T00:00').getTime()
  const to = new Date(end + 'T00:00').getTime() + day
  return Math.min(Math.max((Date.now() - from) / (to - from), 0), 1)
}

/**
 * A stay-under goal (e.g. under 400 alcohol units) is achieved when the period ends under the limit.
 * While it runs, it is on track if no more than the limit's share for the time gone has been used.
 */
function stayUnderStatus(current: number, limit: number, elapsed: number): {
  status: 'achieved' | 'on-track' | 'above-pace' | 'over'
  color: string
  text: string
} {
  const fmt = (n: number) => String(Math.round(n * 10) / 10)
  if (current > limit) return { status: 'over', color: 'var(--color-warning)', text: `Over the limit by ${fmt(current - limit)}` }
  const left = fmt(limit - current)
  if (elapsed >= 1) return { status: 'achieved', color: 'var(--color-accent)', text: `Achieved, ${left} under the limit` }
  if (current <= limit * elapsed) return { status: 'on-track', color: 'var(--color-accent)', text: `On track, ${left} left` }
  return { status: 'above-pace', color: 'var(--color-text-muted)', text: `${left} left, above the pace for the limit` }
}

function targetFor(g: YearlyGoal, mode: RangeMode, quarter: number): number | null {
  if (mode === 'year') return g.target
  if (mode === 'month') return null
  // q1..q4 are running totals, so a quarter's own share is the step from the one before
  const qs = [g.q1, g.q2, g.q3, g.q4]
  const cur = qs[quarter - 1]
  if (cur === null || cur === undefined) return Math.round((g.target / 4) * 10) / 10
  const prev = quarter > 1 ? qs[quarter - 2] ?? 0 : 0
  return Math.round((cur - prev) * 10) / 10
}

function BookListCard({ title, books, kind, start, end }: {
  title: string
  books: Book[]
  kind: 'Book' | 'Audiobook'
  start: string
  end: string
}) {
  const list = books
    .filter((b) => b.format === kind && b.finished_at && b.finished_at >= start && b.finished_at <= end)
    .sort((a, b) => (b.finished_at ?? '').localeCompare(a.finished_at ?? '') || a.title.localeCompare(b.title))
  if (list.length === 0) return null
  return (
    <Card>
      <PanelHeader title={`${title} (${list.length})`} />
      <div style={{ maxHeight: 360, overflowY: 'auto' }}>
        {list.map((b) => (
          <div key={b.id} style={{ borderTop: '1px solid var(--color-border)', padding: '8px 0', fontSize: 'var(--text-sm)' }}>
            <div style={{ fontWeight: 600 }}>{b.title}</div>
            <div style={{ color: 'var(--color-text-muted)', marginTop: 1 }}>
              {[b.author, b.finished_at ? format(new Date(b.finished_at + 'T12:00'), 'd MMM yyyy') : null].filter(Boolean).join(' · ')}
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

function timeToSeconds(t: string): number {
  const p = t.split(':').map(Number)
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]
}

function ParkrunCard({ title, runs }: { title: string; runs: ParkrunEntry[] }) {
  const trelai = runs.filter((r) => r.kind === 'trelai').length
  const tourist = runs.length - trelai
  const timed = runs.filter((r) => r.time)
  const best = timed.reduce<ParkrunEntry | null>(
    (b, r) => (!b || timeToSeconds(r.time!) < timeToSeconds(b.time!) ? r : b),
    null,
  )
  return (
    <Card>
      <PanelHeader title={title} />
      <p style={{ margin: '0 0 8px', fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>
        {runs.length} {runs.length === 1 ? 'parkrun' : 'parkruns'}: {trelai} at Trelai, {tourist} tourist
        {best ? `. Fastest ${best.time} at ${best.event}` : ''}
      </p>
      <div style={{ maxHeight: 320, overflowY: 'auto' }}>
        {runs.map((r, i) => (
          <div
            key={i}
            style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderTop: '1px solid var(--color-border)', padding: '8px 0', fontSize: 'var(--text-sm)' }}
          >
            <span>
              <span style={{ color: 'var(--color-text-muted)' }}>{format(new Date(r.date + 'T12:00'), 'd MMM')}</span>{' '}
              {r.event ?? (r.kind === 'trelai' ? 'Trelai Park' : 'Tourist parkrun')}
              {r.kind === 'tourist' && <span style={{ color: 'var(--color-accent-dark)', fontWeight: 600 }}> · tourist</span>}
            </span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{r.time ?? ''}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}

function WorkoutDayRow({ day }: { day: WorkoutDay }) {
  const { weight } = useUnits()
  const byExercise = new Map<string, WorkoutSet[]>()
  day.sets.forEach((s) => {
    byExercise.set(s.exercise, [...(byExercise.get(s.exercise) ?? []), s])
  })
  return (
    <div style={{ borderTop: '1px solid var(--color-border)', padding: '10px 0', fontSize: 'var(--text-sm)' }}>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>{format(new Date(day.date + 'T12:00'), 'EEE d MMM')}</div>
      {day.sets.length === 0 && <div style={{ color: 'var(--color-text-muted)' }}>No sets logged</div>}
      {Array.from(byExercise.entries()).map(([name, list]) => {
        const partners = new Map<string, WorkoutSet[]>()
        list.forEach((s) => {
          if (s.superset_with) partners.set(s.superset_with, [...(partners.get(s.superset_with) ?? []), s])
        })
        return (
          <div key={name} style={{ color: 'var(--color-text-muted)', marginBottom: 2 }}>
            <span style={{ color: 'var(--color-text-primary)' }}>{name}</span>
            {': '}
            {list.map((s) => `${s.kg != null ? formatLift(s.kg, weight) : 'BW'} × ${s.reps}${s.single_leg ? ' (single leg)' : ''}`).join(', ')}
            {Array.from(partners.entries()).map(([partner, ps]) => (
              <div key={partner} style={{ paddingLeft: 12 }}>
                superset {partner}: {ps.map((s) => `${s.superset_kg != null ? formatLift(s.superset_kg, weight) : 'BW'} × ${s.superset_reps ?? s.reps}`).join(', ')}
              </div>
            ))}
          </div>
        )
      })}
      {day.note && <div style={{ marginTop: 4, fontStyle: 'italic' }}>{day.note}</div>}
    </div>
  )
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const layoutStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  maxWidth: 520,
  margin: '0 auto',
  padding: '16px 16px 24px',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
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

const PERIOD_WORD = { day: 'day', week: 'week', month: 'month', year: 'year' } as const

/** One target of a run or walk goal: a bar for each day, week, month or year in the range, and how many met it. */
function FitnessMeasureHistoryRow({ m, mode }: { m: FitnessMeasureHistory; mode: RangeMode }) {
  const { distance } = useUnits()
  const km = m.measure === 'distance'
  const shown = (v: number) => (km ? Math.round(fromKm(v, distance) * 10) / 10 : v)
  const noun = km ? distanceWord(distance) : m.target === 1 ? 'session' : 'sessions'
  const word = PERIOD_WORD[m.period]
  const buckets = m.periods.map((p, i) => ({
    // label only some bars so they stay readable
    label: m.periods.length <= 12 || i % Math.ceil(m.periods.length / 8) === 0 ? format(new Date(p.start + 'T12:00'), m.period === 'month' || mode === 'year' ? 'MMM' : 'd MMM') : '',
    value: shown(p.value),
  }))
  const summary = m.period === 'year'
    ? `${shown(m.periods[0]?.value ?? 0)} of ${shown(m.target)} ${noun} this year`
    : m.total_periods === 0
      ? 'No finished periods in this range yet.'
      : `Met in ${m.met_periods} of ${m.total_periods} ${word}s`
  return (
    <div style={{ marginBottom: 'var(--space-3)' }}>
      <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>{shown(m.target)} {noun} a {word}</div>
      <BarChartPanel buckets={buckets} color="var(--color-accent)" emptyMsg={`Nothing logged for this target in this period.`} />
      <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 6 }}>{summary}</p>
    </div>
  )
}

/** Sessions of a count and amount goal with their notes and choices, and which option of each choice was used most. */
function SessionDetails({ goal }: { goal: CustomGoalHistory }) {
  const [all, setAll] = useState(false)
  const sessions = goal.sessions ?? []
  const detailed = sessions.some((s) => s.note || Object.keys(s.choices).length > 0 || s.times > 1)
  if (!detailed) return null
  const shown = all ? sessions : sessions.slice(0, 8)
  const unit = goal.amount_unit ? ` ${goal.amount_unit}` : ''
  const small: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)' }
  return (
    <div style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 6 }}>
      {(goal.choice_counts ?? []).map((c) => (
        <div key={c.label} style={{ fontSize: 'var(--text-sm)' }}>
          <span style={{ fontWeight: 600 }}>{c.label}: </span>
          {c.options.map((o) => `${o.option} ${o.count}`).join(', ')}
        </div>
      ))}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {shown.map((s) => (
          <li key={s.id} style={{ fontSize: 'var(--text-sm)', overflowWrap: 'anywhere' }}>
            <span style={small}>{format(new Date(s.date + 'T12:00'), 'd MMM')}</span>{' '}
            {[`${Math.round(s.amount * 10) / 10}${unit}`, s.times > 1 ? `${s.times} times` : '', ...Object.values(s.choices), s.note ? `"${s.note}"` : ''].filter(Boolean).join(' · ')}
          </li>
        ))}
      </ul>
      {sessions.length > 8 && (
        <button type="button" onClick={() => setAll((a) => !a)} style={{ ...small, background: 'none', border: 0, padding: 0, textDecoration: 'underline', cursor: 'pointer', textAlign: 'left', fontFamily: 'var(--font-sans)' }}>
          {all ? 'Show fewer' : `Show all ${sessions.length} sessions`}
        </button>
      )}
    </div>
  )
}
