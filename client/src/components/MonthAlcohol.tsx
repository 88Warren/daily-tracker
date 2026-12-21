import React, { useEffect, useState } from 'react'
import { addMonths, format } from 'date-fns'
import { Card } from './Card'
import { ProgressBar } from './ProgressBar'
import { getDrinkMonth } from '../api/drinks'
import { cardTitle } from '../styles/buttons'
import type { DrinkMonthResponse } from '../types'

const iso = (d: Date) => format(d, 'yyyy-MM-dd')
const parse = (s: string) => new Date(s + 'T12:00:00')
const units1 = (n: number) => (Math.round(n * 10) / 10).toString()
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

/**
 * Alcohol for a month: totals against last month, the year so far against the yearly goal,
 * a calendar of units per day, and a row per week with its change on the week before.
 */
export function MonthAlcohol() {
  const thisMonth = format(new Date(), 'yyyy-MM')
  const today = iso(new Date())
  const [month, setMonth] = useState(thisMonth)
  const [data, setData] = useState<DrinkMonthResponse | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    getDrinkMonth(month)
      .then((d) => { if (!cancelled) { setData(d); setError(false) } })
      .catch(() => { if (!cancelled) setError(true) })
    return () => { cancelled = true }
  }, [month])

  if (error && !data) {
    return (
      <Card>
        <div style={{ padding: '10px 0 4px' }}><h2 style={cardTitle}>Alcohol</h2></div>
        <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: '12px 0 4px' }}>
          Server not reachable — start the server and refresh.
        </p>
      </Card>
    )
  }
  if (!data) {
    return (
      <Card>
        <div style={{ padding: '10px 0 4px' }}><h2 style={cardTitle}>Alcohol</h2></div>
        <div style={{ height: 220, animation: 'pulse 1.5s ease-in-out infinite' }} />
      </Card>
    )
  }

  const isCurrentMonth = month >= thisMonth
  const monthDate = parse(data.month_start)
  const step = (n: number) => setMonth(format(addMonths(monthDate, n), 'yyyy-MM'))

  const { year } = data
  const diffFromPace = year.units - year.pace_units
  const paceText = diffFromPace <= 0
    ? `${units1(-diffFromPace)} units under pace`
    : `${units1(diffFromPace)} units over pace`

  const leadingBlanks = (parse(data.month_start).getDay() + 6) % 7
  const weeks = data.weeks.filter((w) => w.week_start <= today)

  return (
    <Card>
      {/* Header with month picker */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0 12px' }}>
        <h2 style={cardTitle}>Alcohol</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button onClick={() => step(-1)} aria-label="Previous month" style={navBtnStyle}>‹</button>
          <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', minWidth: 96, textAlign: 'center' }}>
            {format(monthDate, 'MMM yyyy')}
          </span>
          <button
            onClick={() => step(1)}
            disabled={isCurrentMonth}
            aria-label="Next month"
            style={{ ...navBtnStyle, opacity: isCurrentMonth ? 0.3 : 1, cursor: isCurrentMonth ? 'default' : 'pointer' }}
          >›</button>
        </div>
      </div>

      {/* Month totals, units compared with last month */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        <Stat value={String(data.drinks)} label="Drinks" />
        <Stat value={units1(data.units)} label="Units" change={isCurrentMonth ? undefined : compare(data.units, data.previous.units)} />
        <Stat value={String(data.drink_free_days)} label="Drink-free days" />
      </div>
      <div style={{ marginTop: 6, fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
        Last month ({format(parse(data.previous.month + '-01'), 'MMM')}): {units1(data.previous.units)} units,{' '}
        {data.previous.drinks} drinks, {data.previous.drink_free_days} drink-free days
      </div>

      {/* Year so far against the yearly goal */}
      <div style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8, fontSize: 'var(--text-sm)' }}>
          <span style={{ fontWeight: 600 }}>{year.year} so far</span>
          <span style={{ color: 'var(--color-text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
            {units1(year.units)} of {units1(year.target)} units
          </span>
        </div>
        <ProgressBar
          value={year.units}
          max={year.target}
          direction="below"
          markers={[{ value: year.pace_units, label: 'Pace' }]}
        />
        <div style={{ marginTop: 6, fontSize: 'var(--text-xs)', color: diffFromPace > 0 ? 'var(--color-danger)' : 'var(--color-text-muted)' }}>
          {paceText} ({units1(year.pace_units)} units is an even spread of the goal so far)
        </div>
      </div>

      {/* Calendar of units per day */}
      <div style={{ marginTop: 18, display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
        {WEEKDAYS.map((d, i) => (
          <div key={i} style={{ textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>{d}</div>
        ))}
        {Array.from({ length: leadingBlanks }, (_, i) => <div key={`b${i}`} />)}
        {data.days.map((day) => (
          <DayCell key={day.date} day={day} future={day.date > today} isToday={day.date === today} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 12, marginTop: 8, fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
        <Key color="var(--color-on-track)" label="Drink-free day" />
        <Key color="var(--color-accent-light)" label="Units drunk" />
      </div>

      {/* Weekly breakdown */}
      <div style={{ marginTop: 18 }}>
        <div style={{ ...weekRow, color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', paddingBottom: 6 }}>
          <span style={{ width: 4 }} />
          <span style={{ flex: 1 }}>Week</span>
          <span style={numCol}>DFD</span>
          <span style={numCol}>Drinks</span>
          <span style={{ ...numCol, width: 64 }}>Units</span>
        </div>
        {weeks.map((w) => {
          const inProgress = w.week_end >= today
          const over = w.units > data.weekly_target
          return (
            <div key={w.week_start} style={{ ...weekRow, borderTop: '1px solid var(--color-border)', padding: '10px 0' }}>
              <span style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: inProgress ? 'var(--color-border)' : over ? 'var(--color-danger)' : 'var(--color-on-track)' }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 'var(--text-sm)', fontWeight: 600 }}>{format(parse(w.week_start), 'd MMM')}</span>
                {inProgress && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>In progress</span>}
              </span>
              <span style={numCol}>{w.drink_free_days}</span>
              <span style={numCol}>{w.drinks}</span>
              <span style={{ ...numCol, width: 64, fontWeight: 600 }}>
                {units1(w.units)}
                {!inProgress && <Arrow change={w.change} />}
              </span>
            </div>
          )
        })}
        <p style={{ margin: '8px 0 0', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
          Weeks run Monday to Sunday and are shown whole, so the first and last may include days from the next or previous month.
          A red bar means more than your {units1(data.weekly_target)} unit weekly limit.
        </p>
      </div>
    </Card>
  )
}

function compare(now: number, before: number): 'up' | 'down' | 'same' {
  return now > before ? 'up' : now < before ? 'down' : 'same'
}

/** Less drinking is good, so down is green and up is red. */
function Arrow({ change }: { change: 'up' | 'down' | 'same' }) {
  if (change === 'same') return null
  return (
    <span aria-label={change === 'up' ? 'more than the week before' : 'less than the week before'} style={{ marginLeft: 4, color: change === 'up' ? 'var(--color-danger)' : 'var(--color-on-track)' }}>
      {change === 'up' ? '↑' : '↓'}
    </span>
  )
}

function Stat({ value, label, change }: { value: string; label: string; change?: 'up' | 'down' | 'same' }) {
  return (
    <div style={{ backgroundColor: 'var(--color-bg)', borderRadius: 'var(--radius-md)', padding: '10px 4px', textAlign: 'center', minWidth: 0 }}>
      <div style={{ fontSize: 'var(--text-xl)', fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
        {value}{change && <Arrow change={change} />}
      </div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>{label}</div>
    </div>
  )
}

function Key({ color, label }: { color: string; label: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <span style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color, border: '1px solid var(--color-border)' }} />
      {label}
    </span>
  )
}

function DayCell({ day, future, isToday }: {
  day: { date: string; drinks: number; units: number; drink_free: boolean }
  future: boolean
  isToday: boolean
}) {
  const hasDrinks = day.units > 0 || day.drinks > 0
  const bg = day.drink_free ? 'var(--color-on-track)' : hasDrinks ? 'var(--color-accent-light)' : 'transparent'
  const color = day.drink_free ? '#fff' : hasDrinks ? 'var(--color-accent-dark)' : 'var(--color-text-muted)'
  const date = parse(day.date)
  return (
    <div
      title={`${format(date, 'EEEE d MMMM')}: ${day.drink_free ? 'drink-free day' : hasDrinks ? `${units1(day.units)} units` : 'nothing logged'}`}
      style={{
        boxSizing: 'border-box',
        height: 44,
        borderRadius: 'var(--radius-md)',
        border: `1.5px solid ${isToday ? 'var(--color-accent)' : day.drink_free ? 'var(--color-on-track)' : 'var(--color-border)'}`,
        backgroundColor: bg,
        color,
        opacity: future ? 0.4 : 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        lineHeight: 1.15,
        minWidth: 0,
      }}
    >
      <span style={{ fontSize: 10, opacity: 0.8 }}>{format(date, 'd')}</span>
      <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
        {day.drink_free ? 'DFD' : hasDrinks ? units1(day.units) : ''}
      </span>
    </div>
  )
}

const weekRow: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8 }
const numCol: React.CSSProperties = {
  width: 44, textAlign: 'right', fontSize: 'var(--text-sm)', fontVariantNumeric: 'tabular-nums',
}
const navBtnStyle: React.CSSProperties = {
  border: 0, background: 'none', fontSize: 24, lineHeight: 1, padding: '0 8px',
  color: 'var(--color-accent-dark)', cursor: 'pointer', fontFamily: 'var(--font-sans)',
}
