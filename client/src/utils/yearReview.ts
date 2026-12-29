import type { ExternalYear, ServiceValues, YearSummary } from '../api/review'
import { fromKm, fromMiles, fromKg, formatWeight, formatLift, liftUnit } from './units'
import type { DistanceUnit, WeightUnit } from './units'

export type Theme = 'gold' | 'teal' | 'plum' | 'ember' | 'forest' | 'ink' | 'blue'

export interface Row { label: string; value: string; note?: string }

/** One topic of the year: shown as a card on the page and as a slide in the story. */
export interface Section {
  key: string
  title: string
  theme: Theme
  headline: { value: string; label: string }
  rows: Row[]
}

const nf = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 })
const num = (n: number) => nf.format(n)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthName = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym

function mmss(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/** "▲ 10% vs 2024", or nothing when there is no earlier figure to compare with. */
function vs(now: number, before: number | undefined, year: number | undefined): string | undefined {
  if (before === undefined || year === undefined || before <= 0) return undefined
  const pct = Math.round(((now - before) / before) * 100)
  if (pct === 0) return `same as ${year}`
  return `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% vs ${year}`
}

const numOf = (v: ServiceValues | undefined, key: string): number | undefined => {
  const x = v?.[key]
  return typeof x === 'number' ? x : undefined
}
const textOf = (v: ServiceValues | undefined, key: string): string | undefined => {
  const x = v?.[key]
  return typeof x === 'string' ? x : undefined
}
const linesOf = (v: ServiceValues | undefined, key: string): string[] => {
  const x = v?.[key]
  return Array.isArray(x) ? x : []
}
const ranked = (items: string[], label: string): Row[] => items.map((t, i) => ({ label: i === 0 ? label : '', value: `${i + 1}  ${t}` }))

/** Everything worth showing for the year, from your own logs first, then what was typed in from other apps. */
export function buildSections(
  year: number, s: YearSummary | null, ext: ExternalYear | null, extPrev: ExternalYear | null,
  units: { distance: DistanceUnit; weight: WeightUnit } = { distance: 'mi', weight: 'kg' },
): Section[] {
  // Distances here are in miles and weights in kg: written in the chosen units
  const mi = (miles: number) => `${num(fromMiles(miles, units.distance))} ${units.distance}`
  const wt = (kg: number) => (units.weight === 'st' ? formatWeight(kg, 'st') : `${num(fromKg(kg, units.weight))} ${units.weight}`)
  const out: Section[] = []

  if (s) {
    const m = s.movement
    const p = s.previous
    if (m.active_days > 0 || m.miles_total > 0) {
      out.push({
        key: 'movement', title: 'On the move', theme: 'teal',
        headline: { value: `${mi(m.miles_total)}`, label: 'run and walked' },
        rows: [
          { label: 'Days active', value: String(m.active_days), note: vs(m.active_days, p?.active_days, p?.year) },
          { label: 'Distance', value: `${mi(m.miles_total)}`, note: vs(m.miles_total, p?.miles_total, p?.year) },
          { label: 'Runs', value: `${m.runs} (${mi(m.miles_run)})` },
          { label: 'Walks', value: `${m.walks} (${mi(m.miles_walked)})` },
          ...(m.hours > 0 ? [{ label: 'Time moving', value: `${num(m.hours)} hrs` }] : []),
          ...(m.longest_run_miles > 0 ? [{ label: 'Longest run', value: `${mi(m.longest_run_miles)}` }] : []),
          ...(m.fastest_5k ? [{ label: 'Fastest 5K', value: mmss(m.fastest_5k.seconds) }] : []),
          ...(m.best_month ? [{ label: 'Biggest month', value: `${monthName(m.best_month.month)} (${mi(m.best_month.miles)})` }] : []),
        ],
      })
    }

    const w = s.weights
    if (w.sets > 0 || w.sessions > 0) {
      out.push({
        key: 'weights', title: 'In the gym', theme: 'ember',
        headline: { value: String(w.sessions || w.sets), label: w.sessions ? (w.sessions === 1 ? 'weights session' : 'weights sessions') : 'sets logged' },
        rows: [
          ...(w.sessions ? [{ label: 'Sessions', value: String(w.sessions), note: vs(w.sessions, p?.weights_sessions, p?.year) }] : []),
          { label: 'Sets logged', value: String(w.sets) },
          ...(w.volume_kg > 0 ? [{ label: 'Total lifted', value: liftUnit(units.weight) === 'kg' ? `${num(w.volume_kg / 1000)} tonnes` : `${num(Math.round(fromKg(w.volume_kg, 'lb')))} lb` }] : []),
          ...(w.heaviest ? [{ label: 'Heaviest set', value: `${w.heaviest.exercise}, ${formatLift(w.heaviest.kg, units.weight)} × ${w.heaviest.reps}` }] : []),
          ...ranked(w.top_exercises.map((e) => `${e.exercise} (${e.sets} sets)`), 'Most done'),
        ],
      })
    }

    const h = s.habits
    if (h.pressups_total > 0 || h.water_litres > 0) {
      out.push({
        key: 'habits', title: 'Daily habits', theme: 'blue',
        headline: h.pressups_total > 0
          ? { value: num(h.pressups_total), label: 'press-ups' }
          : { value: `${num(h.water_litres)} L`, label: 'of water' },
        rows: [
          ...(h.pressups_total > 0 ? [{ label: 'Press-ups', value: num(h.pressups_total) }, { label: 'Days with press-ups', value: String(h.pressups_days) }] : []),
          ...(h.water_litres > 0 ? [{ label: 'Water', value: `${num(h.water_litres)} L` }, { label: 'Days with water logged', value: String(h.water_days) }] : []),
        ],
      })
    }

    const a = s.alcohol
    if (a.units > 0 || a.drink_free_days > 0) {
      const top = a.units_by_month.reduce((best, u, i) => (u > best.u ? { u, i } : best), { u: 0, i: -1 })
      out.push({
        key: 'alcohol', title: 'Drinking less', theme: 'forest',
        headline: { value: `${num(a.units)}`, label: a.target ? `units, against your goal of ${num(a.target)}` : 'units' },
        rows: [
          { label: 'Units', value: num(a.units), note: vs(a.units, p?.alcohol_units, p?.year) },
          { label: 'Drinks', value: String(a.drinks) },
          { label: 'Drink-free days', value: String(a.drink_free_days), note: vs(a.drink_free_days, p?.drink_free_days, p?.year) },
          ...(a.longest_drink_free_streak > 1 ? [{ label: 'Longest drink-free streak', value: `${a.longest_drink_free_streak} days` }] : []),
          ...(top.i >= 0 ? [{ label: 'Heaviest month', value: `${MONTHS[top.i]} (${num(top.u)} units)` }] : []),
        ],
      })
    }

    const f = s.food
    if (f.days_logged > 0) {
      out.push({
        key: 'food', title: 'What you ate', theme: 'gold',
        headline: { value: num(f.avg_kcal), label: 'calories on an average logged day' },
        rows: [
          { label: 'Average protein', value: `${num(f.avg_protein)} g` },
          { label: 'Days logged', value: String(f.days_logged) },
          ...ranked(f.top_foods.map((x) => `${x.name} (${x.times}×)`), 'Most logged'),
        ],
      })
    }

    const b = s.books
    if (b.finished > 0) {
      out.push({
        key: 'books', title: 'Reading', theme: 'plum',
        headline: { value: String(b.finished), label: b.finished === 1 ? 'book finished' : 'books finished' },
        rows: [
          ...(b.audiobooks > 0 ? [{ label: 'Audiobooks', value: `${b.audiobooks} of ${b.finished}` }] : []),
          ...(p ? [{ label: 'Books', value: String(b.finished), note: vs(b.finished, p.books, p.year) }] : []),
          ...b.list.slice(0, 8).map((x, i) => ({ label: i === 0 ? 'Finished' : '', value: x.author ? `${x.title}, ${x.author}` : x.title })),
          ...(b.list.length > 8 ? [{ label: '', value: `and ${b.list.length - 8} more` }] : []),
        ],
      })
    }

    const pk = s.parkruns
    if (pk.trelai + pk.tourist > 0) {
      out.push({
        key: 'parkruns', title: 'Parkruns', theme: 'ink',
        headline: { value: String(pk.trelai + pk.tourist), label: pk.trelai + pk.tourist === 1 ? 'parkrun' : 'parkruns' },
        rows: [
          { label: 'Trelai', value: String(pk.trelai) },
          { label: 'Tourist', value: String(pk.tourist) },
          ...(pk.fastest ? [{ label: 'Fastest', value: `${pk.fastest.time}${pk.fastest.event ? ` at ${pk.fastest.event}` : ''}` }] : []),
          ...pk.events.map((e, i) => ({ label: i === 0 ? 'Visited' : '', value: e })),
        ],
      })
    }

    const fit = s.fitness_goals ?? []
    if (fit.length > 0) {
      const perName = { day: 'days', week: 'weeks', month: 'months', year: 'year' } as const
      const rows: Row[] = fit.flatMap((g) => g.measures.map((m, i) => {
        const target = m.measure === 'distance' ? `${num(fromKm(m.target, units.distance))} ${units.distance}` : `${m.target} ${m.target === 1 ? 'session' : 'sessions'}`
        const label = i === 0 ? g.label : ''
        if (m.period === 'year') {
          const got = m.total ?? 0
          const shown = m.measure === 'distance' ? `${num(fromKm(got, units.distance))} of ${target}` : `${got} of ${target}`
          return { label, value: shown, note: `a year, ${got >= m.target ? 'met' : 'not met'}` }
        }
        return { label, value: `${m.met_periods} of ${m.total_periods} ${perName[m.period]}`, note: `${target} a ${m.period}` }
      }))
      out.push({
        key: 'fitness', title: 'Run and walk goals', theme: 'teal',
        headline: { value: String(fit.length), label: fit.length === 1 ? 'goal tracked' : 'goals tracked' },
        rows,
      })
    }
    const mine = s.custom_goals ?? []
    if (mine.length > 0) {
      const per = { day: 'days', week: 'weeks', month: 'months', year: 'year' } as const
      const noun = (g: (typeof mine)[number]) => (g.unit ? ` ${g.unit}` : '')
      const rows: Row[] = mine.map((g): Row => {
        if (g.input_type === 'quit') return { label: g.label, value: `${g.quit_days ?? 0} days`, note: `best run ${Math.max(g.best_days ?? 0, g.quit_days ?? 0)} days, goal ${num(g.target)}` }
        if (g.input_type === 'mood') return { label: g.label, value: `${num(g.average ?? 0)} out of 5`, note: `${g.days_logged ?? 0} days logged` }
        if (g.input_type === 'weight') {
          const from = g.weight_start != null ? `${wt(g.weight_start)} → ` : ''
          return { label: g.label, value: `${from}${wt(g.weight_end ?? 0)}`, note: `goal ${wt(g.target)}` }
        }
        const both = g.input_type === 'both'
        const amountUnit = g.amount_unit ? ` ${g.amount_unit}` : ''
        const total = both
          ? `${num(g.total ?? 0)} ${g.unit || 'sessions'}, ${num(g.amount_total ?? 0)}${amountUnit}`
          : g.input_type === 'toggle' ? `${num(g.total ?? 0)} ${(g.total ?? 0) === 1 ? 'day' : 'days'}` : `${num(g.total ?? 0)}${noun(g)}`
        const limit = g.direction === 'below'
        if (g.period === 'year') {
          const target = both ? `${num(g.target)} ${g.unit || 'sessions'}, ${num(g.amount_target ?? 0)}${amountUnit}` : `${num(g.target)}${noun(g)}`
          return { label: g.label, value: total, note: `${limit ? 'limit' : 'goal'} ${target}, ${g.met ? (limit ? 'kept' : 'met') : (limit ? 'passed' : 'not met')}` }
        }
        const periods = g.total_periods ?? 0
        return {
          label: g.label, value: total,
          note: periods > 0 ? `${limit ? 'under the limit' : 'goal met'} in ${g.met_periods ?? 0} of ${periods} ${per[g.period]}` : undefined,
        }
      })
      out.push({
        key: 'goals', title: 'Your goals', theme: 'plum',
        headline: { value: String(mine.length), label: mine.length === 1 ? 'goal tracked' : 'goals tracked' },
        rows,
      })
    }
    const bd = s.body
    if (bd.weight_start !== null && bd.weight_end !== null && bd.weight_start !== bd.weight_end) {
      const diff = Math.round((bd.weight_end - bd.weight_start) * 10) / 10
      out.push({
        key: 'body', title: 'Body', theme: 'gold',
        headline: { value: `${diff > 0 ? '+' : '−'}${wt(Math.abs(diff))}`, label: 'over the year' },
        rows: [
          { label: 'Weight', value: `${wt(bd.weight_start)} → ${wt(bd.weight_end)}` },
          ...(bd.body_fat_start !== null && bd.body_fat_end !== null ? [{ label: 'Body fat', value: `${num(bd.body_fat_start)} → ${num(bd.body_fat_end)} %` }] : []),
        ],
      })
    }
  }

  // ── From other apps ──
  const sp = ext?.spotify?.values
  if (sp) {
    const minutes = numOf(sp, 'minutes_listened')
    const prev = numOf(extPrev?.spotify?.values, 'minutes_listened')
    out.push({
      key: 'spotify', title: 'Spotify', theme: 'forest',
      headline: minutes !== undefined ? { value: num(minutes), label: 'minutes listened' } : { value: textOf(sp, 'top_genre') ?? '', label: 'top genre' },
      rows: [
        ...(minutes !== undefined ? [{ label: 'Minutes listened', value: num(minutes), note: vs(minutes, prev, year - 1) }] : []),
        ...(textOf(sp, 'top_genre') ? [{ label: 'Top genre', value: textOf(sp, 'top_genre') as string }] : []),
        ...ranked(linesOf(sp, 'top_artists'), 'Top artists'),
        ...ranked(linesOf(sp, 'top_songs'), 'Top songs'),
      ],
    })
  }

  const st = ext?.strava?.values
  if (st) {
    const pv = extPrev?.strava?.values
    const dist = numOf(st, 'distance_mi')
    out.push({
      key: 'strava', title: 'Strava', theme: 'ember',
      headline: dist !== undefined ? { value: `${mi(dist)}`, label: 'total distance' } : { value: textOf(st, 'top_sport') ?? '', label: 'top sport' },
      rows: [
        ...(numOf(st, 'days_active') !== undefined ? [{ label: 'Days active', value: String(numOf(st, 'days_active')), note: vs(numOf(st, 'days_active') as number, numOf(pv, 'days_active'), year - 1) }] : []),
        ...(dist !== undefined ? [{ label: 'Distance', value: `${mi(dist)}`, note: vs(dist, numOf(pv, 'distance_mi'), year - 1) }] : []),
        ...(numOf(st, 'time_hours') !== undefined ? [{ label: 'Time', value: `${num(numOf(st, 'time_hours') as number)} hrs`, note: vs(numOf(st, 'time_hours') as number, numOf(pv, 'time_hours'), year - 1) }] : []),
        ...(numOf(st, 'elevation_ft') !== undefined ? [{ label: 'Elevation', value: `${num(numOf(st, 'elevation_ft') as number)} ft`, note: vs(numOf(st, 'elevation_ft') as number, numOf(pv, 'elevation_ft'), year - 1) }] : []),
        ...(textOf(st, 'top_sport') ? [{ label: 'Top sport', value: textOf(st, 'top_sport') as string }] : []),
        ...ranked(linesOf(st, 'top_sports'), 'Top sports'),
      ],
    })
  }

  const du = ext?.duolingo?.values
  if (du) {
    const rank = numOf(du, 'rank_percent')
    const streak = numOf(du, 'longest_streak')
    out.push({
      key: 'duolingo', title: 'Duolingo', theme: 'blue',
      headline: rank !== undefined ? { value: `Top ${num(rank)}%`, label: 'of learners' } : streak !== undefined ? { value: num(streak), label: 'day longest streak' } : { value: '', label: '' },
      rows: [
        ...(streak !== undefined ? [{ label: 'Longest streak', value: `${num(streak)} days`, note: vs(streak, numOf(extPrev?.duolingo?.values, 'longest_streak'), year - 1) }] : []),
        ...(numOf(du, 'total_xp') !== undefined ? [{ label: 'Total XP', value: num(numOf(du, 'total_xp') as number) }] : []),
        ...(numOf(du, 'minutes_spent') !== undefined ? [{ label: 'Minutes spent', value: num(numOf(du, 'minutes_spent') as number) }] : []),
        ...(textOf(du, 'stats_as_of') ? [{ label: 'Stats as of', value: textOf(du, 'stats_as_of') as string }] : []),
      ],
    })
  }

  const ot = linesOf(ext?.other?.values, 'highlights')
  if (ot.length) {
    out.push({
      key: 'other', title: 'Highlights', theme: 'plum',
      headline: { value: String(ot.length), label: ot.length === 1 ? 'highlight' : 'highlights' },
      rows: ot.map((t) => ({ label: '', value: t })),
    })
  }

  return out
}
