import type { GoalPeriod } from '../types'

// Weekdays are stored 0 (Sunday) to 6 (Saturday), shown Monday first
const WEEKDAYS: Array<{ n: number; short: string; long: string }> = [
  { n: 1, short: 'Mon', long: 'Monday' }, { n: 2, short: 'Tue', long: 'Tuesday' }, { n: 3, short: 'Wed', long: 'Wednesday' },
  { n: 4, short: 'Thu', long: 'Thursday' }, { n: 5, short: 'Fri', long: 'Friday' }, { n: 6, short: 'Sat', long: 'Saturday' },
  { n: 0, short: 'Sun', long: 'Sunday' },
]

export interface ReminderValue { time: string | null; days: string | null }

/** A sensible starting point for a goal's reminder: evenings for daily goals, Sundays, or the 1st. */
export function defaultReminder(period: GoalPeriod): ReminderValue {
  if (period === 'week') return { time: '18:00', days: '0' }
  if (period === 'month' || period === 'year') return { time: '18:00', days: '1' }
  return { time: '18:00', days: null }
}

/**
 * Remind me: a time, and the days it applies to. Daily goals pick weekdays (none picked means every day),
 * weekly goals pick one weekday, monthly and yearly goals pick a day of the month.
 */
export function ReminderFields({ period, value, onChange }: {
  period: GoalPeriod
  value: ReminderValue
  onChange: (next: ReminderValue) => void
}) {
  const on = value.time !== null
  // A daily reminder starts on every day: untick a day to skip it. No days saved means every day.
  const picked = new Set(value.days === null ? WEEKDAYS.map((d) => String(d.n)) : value.days.split(',').filter(Boolean))

  function toggleDay(n: number) {
    const next = new Set(picked)
    if (next.has(String(n))) next.delete(String(n)); else next.add(String(n))
    if (next.size === 0) return // at least one day, or turn the reminder off
    onChange({ ...value, days: next.size === WEEKDAYS.length ? null : [...next].sort().join(',') })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, cursor: 'pointer' }}>
        <span style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>Remind me</span>
        <input
          type="checkbox" role="switch" checked={on} aria-label="Remind me"
          onChange={(e) => onChange(e.target.checked ? defaultReminder(period) : { time: null, days: null })}
          style={{ width: 20, height: 20, accentColor: 'var(--color-accent)' }}
        />
      </label>
      {on && (
        <>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 'var(--text-sm)' }}>
            Time
            <input
              type="time" value={value.time ?? ''} aria-label="Reminder time"
              onChange={(e) => e.target.value && onChange({ ...value, time: e.target.value })}
              style={control}
            />
          </label>
          {period === 'day' && (
            <div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 6 }}>
                {value.days === null ? 'Every day. Tap a day to leave it out.' : 'On these days'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
                {WEEKDAYS.map((d) => (
                  <button
                    key={d.n} type="button" onClick={() => toggleDay(d.n)} aria-pressed={picked.has(String(d.n))} aria-label={d.long}
                    style={{ ...chip, ...(picked.has(String(d.n)) ? chipOn : null) }}
                  >
                    {d.short.slice(0, 2)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {period === 'week' && (
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 'var(--text-sm)' }}>
              On
              <select value={value.days ?? '0'} onChange={(e) => onChange({ ...value, days: e.target.value })} style={control} aria-label="Reminder day">
                {WEEKDAYS.map((d) => <option key={d.n} value={d.n}>{d.long}</option>)}
              </select>
            </label>
          )}
          {(period === 'month' || period === 'year') && (
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 'var(--text-sm)' }}>
              {period === 'year' ? 'Each month, on day' : 'On day'}
              <select value={value.days ?? '1'} onChange={(e) => onChange({ ...value, days: e.target.value })} style={control} aria-label="Reminder day of the month">
                {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          )}
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
            It arrives as a notification on devices where you have turned notifications on (Settings, Notifications), and is skipped once the goal is done.
          </div>
        </>
      )}
    </div>
  )
}

const control: React.CSSProperties = {
  padding: '8px 10px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-base)',
  backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)',
}
const chip: React.CSSProperties = {
  padding: '8px 0', borderRadius: 'var(--radius-full)', border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)',
  color: 'var(--color-text-primary)', fontSize: 'var(--text-xs)', fontFamily: 'var(--font-sans)', cursor: 'pointer',
}
const chipOn: React.CSSProperties = { backgroundColor: 'var(--color-accent-light)', borderColor: 'var(--color-accent)', color: 'var(--color-accent-dark)', fontWeight: 700 }
