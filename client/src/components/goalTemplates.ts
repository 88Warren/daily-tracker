import type { GoalInputType, GoalPeriod } from '../types'

/** A ready-made goal to start from. Everything can still be changed before it is added. */
export interface GoalTemplate {
  label: string
  period: GoalPeriod
  input_type: GoalInputType
  target: number
  unit: string
  /** Amount added by each tap, for goals logged with a counter */
  step: number
  /** below means a limit to stay under, such as less coffee. Default: reach at least. */
  direction?: 'above' | 'below'
  /** Set when the app already has this built out (runs, books, alcohol...): it switches that feature on instead of making a plain goal. */
  builtin?: string
  /** Set for a run or walk goal with distance and/or session targets: opens the fitness goal form (key of FITNESS_SUGGESTIONS). */
  fitness?: 'run' | 'walk' | 'both'
  /** Count and amount goals (input_type 'both'): the amount to reach and its unit. target is then the number of sessions. */
  amount_target?: number
  amount_unit?: string
  /** What fills the goal in: a watch source for an amount goal, or workouts ("sessions:yoga", "sessions:any"). Used when that source is available on the account */
  source?: string
}

export interface TemplateCategory {
  name: string
  /** Chip colour, a tint that works on the light and dark themes */
  colour: string
  goals: GoalTemplate[]
}

const t = (label: string, period: GoalPeriod, input_type: GoalInputType, target: number, unit: string, step = 1): GoalTemplate =>
  ({ label, period, input_type, target, unit, step })
/**
 * Which ways of logging a suggestion offers. Body weight and mood suggestions only make sense one way, and the quit
 * option is only for quit and reduce goals, so every other goal is just count, amount, count and amount or yes/no.
 */
export function typesFor(t: GoalTemplate | undefined): GoalInputType[] {
  if (t?.input_type === 'weight') return ['weight']
  if (t?.input_type === 'mood') return ['mood']
  if (t?.input_type === 'quit' || t?.direction === 'below') return ['counter', 'value', 'toggle', 'quit']
  return ['counter', 'value', 'both', 'toggle']
}

/** Something the app already tracks with its own cards. The numbers here are only for display; the real ones come from the server. */
const built = (label: string, builtin: string): GoalTemplate => ({ label, period: 'day', input_type: 'counter', target: 1, unit: '', step: 1, builtin })
/** A run or walk goal with distance and/or session targets over their own timescales */
const fit = (label: string, fitness: 'run' | 'walk' | 'both'): GoalTemplate => ({ label, period: 'week', input_type: 'counter', target: 1, unit: '', step: 1, fitness })
/** A goal counted in sessions with an amount that differs each time, such as yoga: 3 sessions and 90 minutes a week */
const both = (label: string, period: GoalPeriod, sessions: number, sessionUnit: string, amount: number, amountUnit: string): GoalTemplate =>
  ({ label, period, input_type: 'both', target: sessions, unit: sessionUnit, step: 1, amount_target: amount, amount_unit: amountUnit })
/** A limit to stay under */
const less = (label: string, period: GoalPeriod, input_type: GoalInputType, target: number, unit: string, step = 1): GoalTemplate =>
  ({ label, period, input_type, target, unit, step, direction: 'below' })
/** Days since you stopped something */
const quit = (label: string): GoalTemplate => ({ label, period: 'day', input_type: 'quit', target: 30, unit: 'days', step: 1 })

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  {
    name: 'Fitness',
    colour: '#F2C879',
    goals: [
      { ...both('Work out', 'week', 3, 'sessions', 120, 'minutes'), source: 'sessions:any' },
      { ...both('Cardio', 'week', 3, 'sessions', 90, 'minutes'), source: 'sessions:any' },
      built('Lift weights', 'weights'),
      built('Press-ups', 'pressups'),
      { ...t('Exercise', 'day', 'value', 30, 'minutes'), source: 'sessions:any' },
      fit('Run', 'run'),
      fit('Walk', 'walk'),
      fit('Run or walk', 'both'),
      t('Cycle', 'week', 'value', 20, 'miles'),
      { ...both('Swim', 'week', 1, 'swims', 30, 'minutes'), source: 'sessions:swim' },
      t('Stretch', 'day', 'toggle', 1, ''),
      { ...both('Yoga', 'week', 2, 'sessions', 60, 'minutes'), source: 'sessions:yoga' },
      { ...both('Pilates', 'week', 2, 'sessions', 60, 'minutes'), source: 'sessions:pilates' },
      both('Dance', 'week', 1, 'sessions', 45, 'minutes'),
      both('Play sport', 'week', 1, 'games', 60, 'minutes'),
    ],
  },
  {
    name: 'Health',
    colour: '#A8D8D0',
    goals: [
      t('Wake up early', 'day', 'toggle', 1, ''),
      t('Go to bed early', 'day', 'toggle', 1, ''),
      { ...t('Sleep', 'day', 'value', 8, 'hours'), source: 'garmin_sleep' },
      t('Eat breakfast', 'day', 'toggle', 1, ''),
      built('Drink water', 'water'),
      t('Eat fruit and veg', 'day', 'counter', 5, 'portions'),
      t('Cook at home', 'week', 'counter', 5, 'meals'),
      built('Calorie intake', 'calories'),
      built('Protein', 'protein'),
      t('Calories burnt', 'day', 'value', 500, 'kcal'),
      { ...t('Steps', 'day', 'value', 10000, 'steps'), source: 'garmin_steps' },
      built('Walk', 'walk'),
      t('Move distance', 'day', 'value', 3, 'miles'),
      t('Climb flights', 'day', 'counter', 10, 'flights'),
      t('Take vitamins', 'day', 'toggle', 1, ''),
      t('Shower', 'day', 'toggle', 1, ''),
      t('Brush teeth', 'day', 'counter', 2, 'times'),
      t('Floss', 'day', 'toggle', 1, ''),
    ],
  },
  {
    name: 'Mind',
    colour: '#C9B6E4',
    goals: [
      t('Meditate', 'day', 'value', 10, 'minutes'),
      t('Deep breathing', 'day', 'value', 5, 'minutes'),
      t('Read', 'day', 'value', 20, 'minutes'),
      t('Study', 'day', 'value', 60, 'minutes'),
      t('Learn', 'day', 'value', 30, 'minutes'),
      t('Practise a language', 'day', 'value', 15, 'minutes'),
      t('Journal', 'day', 'toggle', 1, ''),
      t('Self reflection', 'day', 'toggle', 1, ''),
      t('Gratitude', 'day', 'toggle', 1, ''),
      built('Read books', 'books'),
      built('Listen to audiobooks', 'audiobooks'),
    ],
  },
  {
    name: 'Reduce',
    colour: '#E8A0A0',
    goals: [
      less('Less coffee', 'day', 'counter', 2, 'cups'),
      built('Less alcohol', 'alcohol'),
      less('Less smoking', 'day', 'counter', 5, 'cigarettes'),
      less('Less junk food', 'week', 'counter', 2, 'times'),
      less('Less fast food', 'week', 'counter', 1, 'times'),
      less('Less eating out', 'week', 'counter', 2, 'meals'),
      less('Less shopping', 'week', 'counter', 2, 'trips'),
      less('Less gambling', 'week', 'value', 20, '£'),
      less('Less social media', 'day', 'value', 60, 'minutes'),
      less('Less sugar', 'day', 'counter', 3, 'treats'),
      less('Less screen time', 'day', 'value', 180, 'minutes'),
    ],
  },
  {
    name: 'Quit',
    colour: '#9DB4C0',
    goals: [
      quit('Quit smoking'), quit('Quit drinking'), quit('Quit vaping'), quit('Quit social media'),
      quit('Quit sugar'), quit('Quit caffeine'), quit('Quit junk food'), quit('Quit nail biting'), quit('Quit gambling'),
    ],
  },
  {
    name: 'Mood',
    colour: '#B9B5E8',
    goals: [{ label: 'Mood', period: 'day', input_type: 'mood', target: 1, unit: '', step: 1 }],
  },
  {
    name: 'Body weight',
    colour: '#F4A583',
    goals: [
      { label: 'Lose weight', period: 'day', input_type: 'weight', target: 0, unit: 'kg', step: 1, direction: 'below' },
      { label: 'Gain weight', period: 'day', input_type: 'weight', target: 0, unit: 'kg', step: 1, direction: 'above' },
    ],
  },
  {
    name: 'Chores',
    colour: '#B9C6CC',
    goals: [
      t('Make bed', 'day', 'toggle', 1, ''),
      t('Wash dishes', 'day', 'toggle', 1, ''),
      t('Clean', 'week', 'counter', 2, 'times'),
      t('Vacuum', 'week', 'counter', 2, 'times'),
      t('Dust', 'week', 'counter', 1, 'times'),
      t('Laundry', 'week', 'counter', 2, 'loads'),
      t('Water plants', 'week', 'counter', 2, 'times'),
      t('Feed pet', 'day', 'counter', 2, 'meals'),
      t('Take out bins', 'week', 'counter', 2, 'times'),
      t('Grocery shop', 'week', 'counter', 1, 'trips'),
      t('Pay bills', 'month', 'counter', 1, 'times'),
    ],
  },
  {
    name: 'Money and work',
    colour: '#EFA89A',
    goals: [
      t('Save money', 'month', 'value', 200, '£'),
      t('Deep work', 'day', 'value', 120, 'minutes'),
      t('Tidy inbox', 'week', 'counter', 2, 'times'),
    ],
  },
]
