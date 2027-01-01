import { useEffect, useState } from 'react'
import { TEMPLATE_CATEGORIES, typesFor } from './goalTemplates'
import type { GoalTemplate } from './goalTemplates'
import { useAuth } from './AuthContext'
import { enableBuiltInGoal, getBuiltInGoals } from '../api/builtinGoals'
import { getGoalSources } from '../api/customGoals'
import type { GoalSource } from '../api/customGoals'
import type { BuiltInFeature } from '../api/builtinGoals'
import { ReminderFields, defaultReminder } from './ReminderFields'
import type { ReminderValue } from './ReminderFields'
import { btnGold, btnGoldOutline } from '../styles/buttons'
import type { CustomGoal, CustomGoalInput, GoalDirection, GoalExtras, GoalInputType, GoalPeriod } from '../types'
import { useUnits } from './UnitsContext'
import { useWeightEntry } from './WeightInput'
import { ExtrasFields, NO_EXTRAS, extrasValid } from './GoalExtras'
import { AddFitnessGoal, FITNESS_SUGGESTIONS } from './FitnessGoals'
import { fromMiles, toMiles, isMilesUnit, distanceLabel } from '../utils/units'

type Create = (input: CustomGoalInput & { period: GoalPeriod; label: string; target: number }) => Promise<{ id: number }>

const PERIODS: Array<{ value: GoalPeriod; label: string; per: string }> = [
  { value: 'day', label: 'Daily', per: 'day' },
  { value: 'week', label: 'Weekly', per: 'week' },
  { value: 'month', label: 'Monthly', per: 'month' },
  { value: 'year', label: 'Yearly', per: 'year' },
]

const TYPES: Array<{ value: GoalInputType; title: string; text: string }> = [
  { value: 'counter', title: 'Count', text: 'Tap + and − to add up how often you do it, e.g. glasses of water' },
  { value: 'value', title: 'Amount', text: 'Type in how much, e.g. minutes read, miles run, hours slept' },
  { value: 'both', title: 'Count and amount', text: 'Count each session and add up an amount that differs every time, e.g. yoga: 3 sessions and 90 minutes a week' },
  { value: 'toggle', title: 'Yes / no', text: 'Tick it off when it is done, e.g. Stretch, Take vitamins' },
  { value: 'quit', title: 'Quit', text: 'Count the days since you stopped a bad habit, e.g. Quit smoking' },
  { value: 'mood', title: 'Mood', text: 'Record how you feel each day and see it over time' },
  { value: 'weight', title: 'Body weight', text: 'Follow your weight towards a target, e.g. Lose weight, Bulk up' },
]
/** Ways of logging a goal you make yourself that most goals do not need: shown only when asked for */
const MORE_TYPES: GoalInputType[] = ['quit', 'mood', 'weight']

const PERIOD_NOUN: Record<GoalPeriod, string> = { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' }
const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Adding a goal in two steps: pick a suggestion (or start from nothing), then say how it is logged,
 * how often it repeats, what the goal is and whether to remind you.
 */
export function AddGoalFlow({ period, feeders, hasWeightGoal = false, onCreate, onDone, onCancel }: {
  /** The period of the card "Add goal" was pressed on. It starts selected and can be changed. */
  period: GoalPeriod
  feeders: CustomGoal[]
  /** There is only ever one body weight goal: edit it in Settings to change the target or switch between losing and gaining */
  hasWeightGoal?: boolean
  /** Creates one goal and returns it. Called more than once when a goal is broken down into shorter ones. */
  onCreate: Create
  /** Everything was created */
  onDone: () => void
  onCancel: () => void
}) {
  const [step, setStep] = useState<'pick' | 'setup'>('pick')
  // Things the app already tracks with their own cards (runs, books, alcohol, water, calories...).
  // The original account has all of them already, so this is for other accounts.
  const { user } = useAuth()
  const showBuiltIns = !!user && !user.isOwner
  const [features, setFeatures] = useState<BuiltInFeature[] | null>(null)
  const [builtinKey, setBuiltinKey] = useState<string | null>(null)
  const [fitnessKey, setFitnessKey] = useState<'run' | 'walk' | 'both' | null>(null)
  const [builtinValues, setBuiltinValues] = useState<Record<string, string>>({})
  const [builtinReminder, setBuiltinReminder] = useState<ReminderValue>({ time: null, days: null })
  useEffect(() => {
    if (showBuiltIns) getBuiltInGoals().then(setFeatures).catch(() => setFeatures([]))
  }, [showBuiltIns])
  const feature = builtinKey ? features?.find((f) => f.key === builtinKey) ?? null : null
  const [query, setQuery] = useState('')
  const [label, setLabel] = useState('')
  const [unit, setUnit] = useState('')
  const [chosenPeriod, setChosenPeriod] = useState<GoalPeriod>(period)
  const [inputType, setInputType] = useState<GoalInputType>('counter')
  const [direction, setDirection] = useState<GoalDirection>('above')
  const [target, setTarget] = useState('1')
  const [amountStep, setAmountStep] = useState('1')
  // Count and amount goals: the amount to reach and its unit (the goal's target is the number of sessions)
  const [amountTarget, setAmountTarget] = useState('')
  const [amountUnit, setAmountUnit] = useState('minutes')
  const [extras, setExtras] = useState<GoalExtras>(NO_EXTRAS)
  // Amount goals the watch can fill in: which sources this account has, and the one chosen ('' means typed in by hand)
  const [sources, setSources] = useState<GoalSource[]>([])
  const [source, setSource] = useState('')
  useEffect(() => { getGoalSources().then(setSources).catch(() => {}) }, [])
  // Which ways of logging this goal are offered. A suggestion offers only the ones that fit it.
  const [typeOptions, setTypeOptions] = useState<GoalInputType[]>(typesFor(undefined))
  const [custom, setCustom] = useState(false)
  const [moreTypes, setMoreTypes] = useState(false)
  const [quitSince, setQuitSince] = useState(todayIso())
  const [fedBy, setFedBy] = useState('')
  const [reminder, setReminder] = useState<ReminderValue>({ time: null, days: null })
  // Breaking a weekly or monthly goal down into shorter goals that fill it in. A null override uses the suggested amount.
  const [withWeekly, setWithWeekly] = useState(false)
  const [withDaily, setWithDaily] = useState(false)
  const [weeklyOverride, setWeeklyOverride] = useState<string | null>(null)
  const [dailyOverride, setDailyOverride] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  // Distances: built-in run and walk targets are kept in miles. Weights are kept in kg.
  const units = useUnits()
  const weightEntry = useWeightEntry()
  const km = units.distance === 'km'
  const shownTarget = (u: string, n: number) => (isMilesUnit(u) ? Math.round(fromMiles(n, units.distance) * 10) / 10 : n)
  const savedTarget = (u: string, n: number) => (isMilesUnit(u) ? toMiles(n, units.distance) : n)
  const shownUnit = (u: string) => (isMilesUnit(u) && km ? 'km' : u)
  function start(t?: GoalTemplate) {
    setBuiltinKey(null)
    setFitnessKey(t?.fitness ?? null)
    if (t?.fitness) { setStep('setup'); return }
    if (t?.builtin) {
      const f = features?.find((x) => x.key === t.builtin)
      if (!f) return
      setBuiltinKey(f.key)
      setBuiltinValues(Object.fromEntries(f.targets.map((x) => {
        const n = x.value ?? x.default
        return [x.id, n == null ? '' : String(shownTarget(x.unit, n))]
      })))
      setBuiltinReminder({ time: null, days: null })
      setFailed(false)
      setStep('setup')
      return
    }
    const type = t?.input_type ?? 'counter'
    setTypeOptions(typesFor(t))
    setCustom(!t)
    setMoreTypes(false)
    setAmountTarget(t?.amount_target ? String(t.amount_target) : '')
    setAmountUnit(t?.amount_unit ?? 'minutes')
    setExtras(NO_EXTRAS)
    setSource(t?.source && sources.some((s) => s.key === t.source) ? t.source : '')
    setLabel(t?.label ?? '')
    // A suggestion in miles ("Cycle 20 miles") becomes km for someone using km. Your own goals keep the unit you give them.
    const kmSuggestion = !!t && isMilesUnit(t.unit) && km
    setUnit(kmSuggestion ? 'km' : t?.unit ?? '')
    // A suggestion brings its own sensible repeat; a custom goal keeps the card's
    setChosenPeriod(t?.input_type === 'weight' ? period : t?.period ?? period)
    setInputType(type)
    setDirection(t?.direction ?? 'above')
    setTarget(t ? (t.target > 0 ? String(kmSuggestion ? Math.round(fromMiles(t.target, 'km')) : t.target) : '') : '1')
    weightEntry.clear()
    setAmountStep(String(t?.step ?? 1))
    setQuitSince(todayIso())
    setFedBy('')
    setReminder({ time: null, days: null })
    setWithWeekly(false); setWithDaily(false); setWeeklyOverride(null); setDailyOverride(null)
    setStep('setup')
  }

  // quit, mood and body weight have their own cards. Quit and mood are always tracked day by day; body weight can repeat daily, weekly, monthly or yearly.
  const special = inputType === 'quit' || inputType === 'mood' || inputType === 'weight'
  const dailyOnly = inputType === 'quit' || inputType === 'mood'
  const effectivePeriod: GoalPeriod = dailyOnly ? 'day' : chosenPeriod

  function chooseType(next: GoalInputType) {
    setInputType(next)
    // Workouts can fill in a goal that counts, ticks or adds up an amount. The watch fills in amounts only.
    if (source && !(next === 'value' || (source.startsWith('sessions:') && (next === 'counter' || next === 'toggle' || next === 'both')))) setSource('')
    if (next === 'quit') { setUnit('days'); setTarget('30') }
    else if (next === 'weight') { setUnit('kg'); setTarget(''); setDirection('below') }
    else if (next === 'mood') { setUnit('') }
    else if (next === 'both') { if (inputType === 'quit' || inputType === 'weight') setTarget('3'); if (unit.trim() === '') setUnit('sessions'); setDirection('above') }
    else { if (inputType === 'quit' || inputType === 'weight') { setUnit(''); setTarget('1') }; if (next === 'toggle') setDirection('above') }
    setReminder((r) => (r.time ? defaultReminder(next === 'quit' || next === 'mood' ? 'day' : chosenPeriod) : r))
  }

  function chooseRepeat(next: GoalPeriod) {
    setChosenPeriod(next)
    // The reminder's days mean different things for each repeat, so start them again
    setReminder((r) => (r.time ? defaultReminder(next) : r))
  }

  const q = query.trim().toLowerCase()
  const categories = TEMPLATE_CATEGORIES
    .map((c) => ({
      ...c,
      goals: c.goals
        .filter((g) => !g.builtin || (showBuiltIns && features?.some((f) => f.key === g.builtin)))
        .filter((g) => !(hasWeightGoal && g.input_type === 'weight'))
        .filter((g) => !q || g.label.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)),
    }))
    .filter((c) => c.goals.length > 0)

  const targetNum = inputType === 'weight' ? (weightEntry.kg ?? NaN) : parseFloat(target)
  const stepNum = parseFloat(amountStep)
  const fedGoal = !special && inputType !== 'both' && chosenPeriod === 'year' && fedBy !== ''
  // What the shorter goals would be, worked out from this one. Yes/no goals count days, so a daily one is 1.
  const round1 = (n: number) => Math.round(n * 10) / 10
  const canBreakDown = !special && inputType !== 'both' && !source && !fedGoal && (chosenPeriod === 'week' || chosenPeriod === 'month')
  const suggestedWeekly = targetNum > 0 ? Math.max(inputType === 'toggle' ? 1 : 0.1, round1(targetNum / 4.3)) : 0
  const suggestedDaily = inputType === 'toggle' ? 1 : targetNum > 0 ? Math.max(0.1, round1(targetNum / (chosenPeriod === 'week' ? 7 : 30))) : 0
  const weeklyTarget = parseFloat(weeklyOverride ?? String(suggestedWeekly))
  const dailyTarget = parseFloat(dailyOverride ?? String(suggestedDaily))
  const makeWeekly = canBreakDown && chosenPeriod === 'month' && withWeekly
  const makeDaily = canBreakDown && withDaily
  const breakDownOk = (!makeWeekly || weeklyTarget > 0) && (!makeDaily || dailyTarget > 0)
  const needsTarget = inputType !== 'mood'
  const canSave = label.trim() !== ''
    && (!needsTarget || targetNum > 0)
    && (fedGoal || inputType !== 'counter' || stepNum > 0)
    && (inputType !== 'quit' || /^\d{4}-\d{2}-\d{2}$/.test(quitSince))
    && (inputType !== 'both' || (Number.isInteger(targetNum) && parseFloat(amountTarget) > 0 && extrasValid(extras)))
    && breakDownOk
  const per = PERIODS.find((p) => p.value === effectivePeriod)!.per
  // What can fill this goal in: workouts (from Apple Health, Garmin or the Workout page) for goals that count, tick or add up an amount, and the watch for amounts
  const sourceChoices = sources.filter((s) => inputType === 'value' || s.key.startsWith('sessions:'))
  const sourceField = (['counter', 'toggle', 'value', 'both'] as GoalInputType[]).includes(inputType) && sourceChoices.length > 0 ? (
    <label style={fieldStyle}>
      <span style={fieldLabel}>Filled in by</span>
      <select
        value={source}
        onChange={(e) => {
          setSource(e.target.value)
          const picked = sources.find((s) => s.key === e.target.value)
          if (picked && inputType === 'value' && unit.trim() === '') setUnit(picked.unit)
        }}
        style={inputStyle}
      >
        <option value="">Nothing, I log it myself</option>
        {sourceChoices.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
      <span style={{ ...muted, fontSize: 'var(--text-xs)' }}>
        {source.startsWith('sessions:')
          ? 'Counts matching workouts from Apple Health, Garmin and the Workout page. A day with a workout uses the workout. Other days use what you log.'
          : source ? 'The watch figure is used for each day it has synced. Days it has not synced use what you type in.'
          : inputType === 'value' ? 'Or let a workout type or your Garmin watch fill it in.' : 'Or let your workouts fill it in.'}
      </span>
    </label>
  ) : null


  async function submit() {
    if (!canSave || saving) return
    setSaving(true); setFailed(false)
    try {
      const common = {
        period: effectivePeriod,
        label: label.trim(),
        ...(reminder.time ? { remind_time: reminder.time, remind_days: reminder.days } : {}),
      }
      if (inputType === 'quit') { await onCreate({ ...common, input_type: 'quit', unit: 'days', target: targetNum, quit_since: quitSince }); onDone() }
      else if (inputType === 'mood') { await onCreate({ ...common, input_type: 'mood', target: 1 }); onDone() }
      else if (inputType === 'weight') { await onCreate({ ...common, input_type: 'weight', unit: 'kg', target: targetNum, direction }); onDone() }
      else if (inputType === 'both') {
        await onCreate({
          ...common, input_type: 'both', unit: unit.trim() || 'sessions', target: targetNum,
          amount_target: parseFloat(amountTarget), amount_unit: amountUnit.trim(),
          ...(extras.note || extras.choices.length ? { extras } : {}),
          ...(source ? { source } : {}),
        })
        onDone()
      }
      else {
        const shared = {
          unit: unit.trim(),
          ...(source ? { source } : {}),
          input_type: inputType,
          step: inputType === 'counter' ? stepNum : 1,
          direction: (inputType === 'toggle' ? 'above' : direction) as GoalDirection,
        }
        // Shorter goals are made first, so this one can be filled in by them. They are the ones you log.
        let feeder: number | undefined
        if (makeDaily) {
          feeder = (await onCreate({ period: 'day', label: `${label.trim()} (daily)`, target: dailyTarget, rollup: false, ...shared })).id
        }
        if (makeWeekly) {
          feeder = (await onCreate({
            period: 'week', label: `${label.trim()} (weekly)`, target: weeklyTarget, ...shared, ...(feeder ? { fed_by_id: feeder } : {}),
          })).id
        }
        await onCreate({
          ...common,
          target: targetNum,
          ...(fedGoal ? { fed_by_id: Number(fedBy) } : feeder ? { ...shared, fed_by_id: feeder } : shared),
        })
        onDone()
      }
    } catch {
      setFailed(true)
      setSaving(false)
    }
  }

  if (step === 'pick') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <input
          type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search suggestions"
          aria-label="Search suggestions" style={inputStyle}
        />
        <div style={{ maxHeight: '48vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', paddingRight: 2 }}>
          {categories.length === 0 && <p style={muted}>No suggestion matches that. Use Custom goal to make your own.</p>}
          {categories.map((c) => (
            <section key={c.name}>
              <h3 style={{ margin: '0 0 8px', fontSize: 'var(--text-sm)', fontWeight: 700 }}>{c.name}</h3>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {c.goals.map((g) => {
                  const already = !!g.builtin && !!features?.find((f) => f.key === g.builtin)?.enabled
                  return (
                    <button
                      key={g.label} type="button" onClick={() => start(g)} disabled={already}
                      title={already ? 'Already added' : undefined}
                      style={{ border: 0, borderRadius: 'var(--radius-lg)', padding: '10px 14px', backgroundColor: c.colour, color: '#171717', fontFamily: 'var(--font-sans)', fontSize: 'var(--text-sm)', fontWeight: 500, cursor: already ? 'default' : 'pointer', opacity: already ? 0.55 : 1 }}
                    >
                      {g.label}{already ? ' ✓' : ''}
                    </button>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button onClick={onCancel} style={btnGoldOutline}>Cancel</button>
          <button onClick={() => start()} style={btnGold}>Custom goal ›</button>
        </div>
      </div>
    )
  }

  if (fitnessKey) {
    return <AddFitnessGoal start={FITNESS_SUGGESTIONS[fitnessKey]} onDone={onDone} onBack={() => { setFitnessKey(null); setStep('pick') }} />
  }
  if (feature) {
    const parsed = feature.targets.map((x) => {
      const raw = (builtinValues[x.id] ?? '').trim()
      return { target: x, raw, n: raw === '' ? null : Number(raw) }
    })
    const valid = parsed.every((p) => (p.n === null ? p.target.optional : Number.isFinite(p.n) && (p.n as number) > 0))
    async function addBuiltIn() {
      if (!valid || saving) return
      setSaving(true); setFailed(false)
      try {
        await enableBuiltInGoal(
          feature!.key,
          Object.fromEntries(parsed.map((p) => [p.target.id, p.n === null ? null : savedTarget(p.target.unit, p.n)])),
          builtinReminder.time ? { time: builtinReminder.time, days: builtinReminder.days } : undefined,
        )
        onDone()
      } catch {
        setFailed(true)
        setSaving(false)
      }
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', maxHeight: '70vh', overflowY: 'auto', paddingRight: 2 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 'var(--text-base)' }}>{feature.label}</div>
          <p style={{ ...muted, marginTop: 4, lineHeight: 1.5 }}>{feature.blurb}</p>
        </div>
        {parsed.map(({ target: x }) => (
          <label key={x.id} style={fieldStyle}>
            <span style={fieldLabel}>{isMilesUnit(x.unit) ? distanceLabel(x.label, units.distance) : x.label}{x.optional ? ' (optional)' : ''}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="number" value={builtinValues[x.id] ?? ''} min={0} inputMode="decimal" placeholder={x.optional ? 'No goal' : ''}
                aria-label={x.label} onChange={(e) => setBuiltinValues((v) => ({ ...v, [x.id]: e.target.value }))} style={inputStyle}
              />
              <span style={{ ...muted, flexShrink: 0 }}>{shownUnit(x.unit)}</span>
            </div>
          </label>
        ))}
        <ReminderFields period="day" value={builtinReminder} onChange={setBuiltinReminder} />
        {failed && <p role="alert" style={{ ...muted, color: 'var(--color-warning)' }}>Couldn't add it. Try again.</p>}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button onClick={() => { setBuiltinKey(null); setStep('pick') }} disabled={saving} style={btnGoldOutline}>‹ Back</button>
          <button onClick={addBuiltIn} disabled={!valid || saving} style={{ ...btnGold, opacity: valid && !saving ? 1 : 0.5, cursor: valid && !saving ? 'pointer' : 'not-allowed' }}>
            {saving ? 'Adding…' : 'Add'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', maxHeight: '70vh', overflowY: 'auto', paddingRight: 2 }}>
      <label style={fieldStyle}>
        <span style={fieldLabel}>Name</span>
        <input type="text" value={label} autoFocus maxLength={60} placeholder="e.g. Stretching" onChange={(e) => setLabel(e.target.value)} style={inputStyle} />
      </label>

      {(typeOptions.length > 1 || custom) && (
      <div style={fieldStyle}>
        <span style={fieldLabel}>What do you want to track?</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {TYPES.filter((o) => !(hasWeightGoal && o.value === 'weight')).filter((o) => typeOptions.includes(o.value) || (custom && moreTypes && MORE_TYPES.includes(o.value))).map((o) => (
            <button
              key={o.value} type="button" onClick={() => chooseType(o.value)} aria-pressed={o.value === inputType}
              style={{ ...typeCard, ...(o.value === inputType ? typeCardOn : null) }}
            >
              <span style={{ fontWeight: 700 }}>{o.title}</span>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: 2 }}>{o.text}</span>
            </button>
          ))}
        </div>
      {custom && (
          <button type="button" onClick={() => setMoreTypes((m) => !m)} aria-expanded={moreTypes} style={{ background: 'none', border: 0, padding: 0, color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)', textDecoration: 'underline', cursor: 'pointer', textAlign: 'left', fontFamily: 'var(--font-sans)' }}>
            {moreTypes ? 'Fewer types' : hasWeightGoal ? 'More types: quit, mood' : 'More types: quit, mood, body weight'}
          </button>
        )}
      </div>
      )}

      {!dailyOnly && (
        <div style={fieldStyle}>
          <span style={fieldLabel}>{inputType === 'weight' ? 'How often I weigh in' : 'Repeat'}</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {PERIODS.map((p) => (
              <button key={p.value} type="button" onClick={() => chooseRepeat(p.value)} style={p.value === chosenPeriod ? chipOn : chipOff}>{p.label}</button>
            ))}
          </div>
        </div>
      )}

      {(inputType === 'counter' || inputType === 'value') && (
        <div style={fieldStyle}>
          <span style={fieldLabel}>Aim to</span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button type="button" onClick={() => setDirection('above')} style={direction === 'above' ? chipOn : chipOff}>Reach at least</button>
            <button type="button" onClick={() => setDirection('below')} style={direction === 'below' ? chipOn : chipOff}>Stay under</button>
          </div>
        </div>
      )}

      {inputType === 'weight' && (
        <div style={fieldStyle}>
          <span style={fieldLabel}>I want to</span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button type="button" onClick={() => setDirection('below')} style={direction === 'below' ? chipOn : chipOff}>Lose weight</button>
            <button type="button" onClick={() => setDirection('above')} style={direction === 'above' ? chipOn : chipOff}>Gain weight</button>
          </div>
        </div>
      )}

      {inputType === 'weight' && (
        <label style={fieldStyle}>
          <span style={fieldLabel}>Target weight ({units.weight === 'st' ? 'st, lb' : units.weight})</span>
          {weightEntry.fields({ style: inputStyle, label: 'Target weight' })}
          <span style={{ ...muted, fontSize: 'var(--text-xs)' }}>Progress is measured from your latest logged weight. Log your weight on the goal card whenever you weigh in.</span>
        </label>
      )}

      {inputType === 'quit' && (
        <>
          <label style={fieldStyle}>
            <span style={fieldLabel}>I stopped on</span>
            <input type="date" value={quitSince} max={todayIso()} onChange={(e) => setQuitSince(e.target.value)} style={inputStyle} />
          </label>
          <label style={fieldStyle}>
            <span style={fieldLabel}>Goal (days in a row)</span>
            <input type="number" value={target} min={1} inputMode="numeric" onChange={(e) => setTarget(e.target.value)} style={inputStyle} />
          </label>
        </>
      )}

      {(inputType === 'counter' || inputType === 'toggle' || inputType === 'value') && (
        <label style={fieldStyle}>
          <span style={fieldLabel}>{direction === 'below' && inputType !== 'toggle' ? `Limit per ${per}` : `Goal per ${per}`}</span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input type="number" value={target} min={0} inputMode="decimal" aria-label={`Goal per ${per}`} onChange={(e) => setTarget(e.target.value)} style={inputStyle} />
            <input type="text" value={unit} maxLength={20} placeholder="Unit, e.g. min" aria-label="Unit" onChange={(e) => setUnit(e.target.value)} style={inputStyle} />
          </div>
        </label>
      )}

      {inputType !== 'both' && sourceField}
      {inputType === 'both' && (
        <>
          <label style={fieldStyle}>
            <span style={fieldLabel}>Sessions per {per}</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <input type="number" value={target} min={1} step={1} inputMode="numeric" aria-label={`Sessions per ${per}`} onChange={(e) => setTarget(e.target.value)} style={inputStyle} />
              <input type="text" value={unit} maxLength={20} placeholder="e.g. sessions" aria-label="What a session is called" onChange={(e) => setUnit(e.target.value)} style={inputStyle} />
            </div>
          </label>
          <label style={fieldStyle}>
            <span style={fieldLabel}>Total amount per {per}</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <input type="number" value={amountTarget} min={0} inputMode="decimal" aria-label={`Total amount per ${per}`} onChange={(e) => setAmountTarget(e.target.value)} style={inputStyle} />
              <input type="text" value={amountUnit} maxLength={20} placeholder="Unit, e.g. minutes" aria-label="Amount unit" onChange={(e) => setAmountUnit(e.target.value)} style={inputStyle} />
            </div>
            <span style={{ ...muted, fontSize: 'var(--text-xs)' }}>Each time you log a session you say how much it was, so every session can be different. The goal is met when both are reached.</span>
          </label>
          <ExtrasFields value={extras} onChange={setExtras} />
          {sourceField}
        </>
      )}
      {inputType === 'counter' && (
        <label style={fieldStyle}>
          <span style={fieldLabel}>Each tap adds</span>
          <input type="number" value={amountStep} min={0} inputMode="decimal" onChange={(e) => setAmountStep(e.target.value)} style={inputStyle} />
        </label>
      )}

      {!special && chosenPeriod === 'year' && feeders.length > 0 && (
        <label style={fieldStyle}>
          <span style={fieldLabel}>Filled in by</span>
          <select value={fedBy} onChange={(e) => setFedBy(e.target.value)} style={inputStyle}>
            <option value="">Nothing, I log it myself</option>
            {feeders.map((f) => <option key={f.id} value={f.id}>{f.label} ({PERIOD_NOUN[f.period]})</option>)}
          </select>
        </label>
      )}

      {canBreakDown && (
        <div style={{ ...fieldStyle, padding: 12, border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)' }}>
          <span style={fieldLabel}>Break it down</span>
          <span style={{ ...muted, fontSize: 'var(--text-xs)' }}>
            Add shorter goals to log day by day. This goal then adds up what you log on them.
          </span>
          {chosenPeriod === 'month' && (
            <BreakdownRow
              label="Weekly goal" on={withWeekly} onToggle={setWithWeekly}
              value={weeklyOverride ?? String(suggestedWeekly)} onValue={setWeeklyOverride} unit={unit} per="week"
            />
          )}
          <BreakdownRow
            label="Daily goal" on={withDaily} onToggle={setWithDaily}
            value={dailyOverride ?? String(suggestedDaily)} onValue={setDailyOverride} unit={unit} per="day" fixed={inputType === 'toggle'}
          />
        </div>
      )}

      <ReminderFields period={effectivePeriod} value={reminder} onChange={setReminder} />

      {failed && <p role="alert" style={{ ...muted, color: 'var(--color-warning)' }}>Couldn't add the goal. Try again.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={() => setStep('pick')} disabled={saving} style={btnGoldOutline}>‹ Back</button>
        <button onClick={submit} disabled={!canSave || saving} style={{ ...btnGold, opacity: canSave && !saving ? 1 : 0.5, cursor: canSave && !saving ? 'pointer' : 'not-allowed' }}>
          {saving ? 'Adding…' : 'Add goal'}
        </button>
      </div>
    </div>
  )
}

function BreakdownRow({ label, on, onToggle, value, onValue, unit, per, fixed = false }: {
  label: string
  on: boolean
  onToggle: (on: boolean) => void
  value: string
  onValue: (v: string) => void
  unit: string
  per: string
  /** Yes/no goals: the daily amount is always 1 */
  fixed?: boolean
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--text-sm)', cursor: 'pointer', flex: '1 1 140px' }}>
        <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--color-accent)' }} />
        {label}
      </label>
      {on && !fixed && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--text-sm)' }}>
          <input
            type="number" value={value} min={0} inputMode="decimal" aria-label={`${label} target`}
            onChange={(e) => onValue(e.target.value)}
            style={{ ...inputStyle, width: 84, padding: '8px 10px' }}
          />
          {unit ? `${unit} ` : ''}per {per}
        </span>
      )}
      {on && fixed && <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)' }}>Tick it each day</span>}
    </div>
  )
}

const muted: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0 }
const fieldStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 }
const fieldLabel: React.CSSProperties = { fontSize: 'var(--text-sm)', fontWeight: 600 }
const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)',
}
const chipBase: React.CSSProperties = {
  padding: '9px 4px', borderRadius: 'var(--radius-full)', fontSize: 'var(--text-sm)', fontFamily: 'var(--font-sans)', cursor: 'pointer', border: '1px solid var(--color-border)',
}
const chipOff: React.CSSProperties = { ...chipBase, backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)' }
const chipOn: React.CSSProperties = { ...chipBase, backgroundColor: 'var(--color-accent-light)', borderColor: 'var(--color-accent)', color: 'var(--color-accent-dark)', fontWeight: 600 }
const typeCard: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', padding: '10px 12px', borderRadius: 'var(--radius-lg)',
  border: '1px solid var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-text-primary)', fontFamily: 'var(--font-sans)', fontSize: 'var(--text-base)', cursor: 'pointer',
}
const typeCardOn: React.CSSProperties = { borderColor: 'var(--color-accent)', backgroundColor: 'var(--color-accent-light)' }
