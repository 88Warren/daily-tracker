/**
 * Features that are already built out as their own cards (runs and walks with distance and time, books,
 * alcohol, water, calories...). A new account starts with all of them switched off. Choosing one of them
 * in "Add goal" turns its cards on and sets its targets, instead of making a plain goal.
 */
export type TargetWhere =
  | { type: 'weekly'; goal_key: string; label: string; unit: string }
  | { type: 'yearly'; goal_key: string; label: string; unit: string; direction: 'above' | 'below' }
  | { type: 'setting'; key: string }

export interface BuiltInTarget {
  id: string
  label: string
  unit: string
  where: TargetWhere
  /** What is used when none is given. null means there is no goal until one is set. */
  default: number | null
  /** May be left blank (no goal) */
  optional?: boolean
}

export interface BuiltInFeature {
  key: string
  label: string
  blurb: string
  /** The dashboard cards this switches on */
  cards: string[]
  /** Optional trackers (Settings > Trackers) this needs */
  trackers?: Array<'food' | 'water' | 'workouts'>
  targets: BuiltInTarget[]
  /** What a reminder says, and the page it opens */
  reminder: { title: string; body: string; url: string }
}

export const BUILT_IN_FEATURES: BuiltInFeature[] = [
  {
    key: 'run', label: 'Run', blurb: 'Log runs with distance and time. Shows on Today, the week, and your 5K times.',
    cards: ['day:run', 'week:run_miles'],
    targets: [
      { id: 'weekly', label: 'Miles a week', unit: 'miles', default: 6, where: { type: 'weekly', goal_key: 'run_miles', label: 'Run Miles', unit: 'miles' } },
      { id: 'yearly', label: 'Miles a year', unit: 'miles', default: 280, optional: true, where: { type: 'yearly', goal_key: 'running_miles', label: 'Running', unit: 'miles', direction: 'above' } },
    ],
    reminder: { title: 'Log your run', body: 'A run, with distance and time.', url: '/' },
  },
  {
    key: 'walk', label: 'Walk', blurb: 'Log walks with distance and time. Shows on Today and the week.',
    cards: ['day:walk', 'week:walk_miles'],
    targets: [
      { id: 'weekly', label: 'Miles a week', unit: 'miles', default: 10, where: { type: 'weekly', goal_key: 'walk_miles', label: 'Walk Miles', unit: 'miles' } },
    ],
    reminder: { title: 'Log your walk', body: 'A walk, with distance and time.', url: '/' },
  },
  {
    key: 'weights', label: 'Lift weights', blurb: 'Tick off each weights session and count them through the week.',
    cards: ['day:weights', 'week:weights_sessions'],
    targets: [
      { id: 'weekly', label: 'Sessions a week', unit: 'sessions', default: 3, where: { type: 'weekly', goal_key: 'weights_sessions', label: 'Weights Sessions', unit: 'sessions' } },
    ],
    reminder: { title: 'Weights session', body: 'Tick it off once you have trained.', url: '/' },
  },
  {
    key: 'pressups', label: 'Press-ups', blurb: 'Count your press-ups each day.',
    cards: ['day:pressups'],
    targets: [{ id: 'daily', label: 'Press-ups a day', unit: 'reps', default: 50, where: { type: 'setting', key: 'pressups_target' } }],
    reminder: { title: 'Do your press-ups', body: 'Then log them.', url: '/' },
  },
  {
    key: 'books', label: 'Read books', blurb: 'Keep a list of the books you finish.',
    cards: ['month:books'],
    targets: [
      { id: 'yearly', label: 'Books a year', unit: 'books', default: 12, optional: true, where: { type: 'yearly', goal_key: 'books', label: 'Books', unit: 'books', direction: 'above' } },
    ],
    reminder: { title: 'Finished a book?', body: 'Add it to your list.', url: '/month' },
  },
  {
    key: 'audiobooks', label: 'Listen to audiobooks', blurb: 'Keep a list of the audiobooks you finish.',
    cards: ['month:audiobooks'],
    targets: [
      { id: 'yearly', label: 'Audiobooks a year', unit: 'books', default: 6, optional: true, where: { type: 'yearly', goal_key: 'audiobooks', label: 'Audiobooks', unit: 'books', direction: 'above' } },
    ],
    reminder: { title: 'Finished an audiobook?', body: 'Add it to your list.', url: '/month' },
  },
  {
    key: 'alcohol', label: 'Less alcohol', blurb: 'Log drinks (units and calories) and drink-free days, with a weekly limit.',
    cards: ['day:alcohol', 'week:alcohol', 'week:drink_free', 'month:alcohol'],
    targets: [
      { id: 'weekly', label: 'Units a week (limit)', unit: 'units', default: 14, where: { type: 'setting', key: 'alcohol_weekly_target' } },
      { id: 'yearly', label: 'Units a year (limit)', unit: 'units', default: 400, optional: true, where: { type: 'yearly', goal_key: 'alcohol_units', label: 'Alcohol Units', unit: 'units', direction: 'below' } },
    ],
    reminder: { title: "Log today's alcohol", body: 'Add your drinks, or mark a drink-free day.', url: '/' },
  },
  {
    key: 'water', label: 'Drink water', blurb: 'Count your water in the Food tab.',
    cards: [], trackers: ['water'],
    targets: [{ id: 'daily', label: 'Water a day', unit: 'ml', default: 2000, optional: true, where: { type: 'setting', key: 'water_target' } }],
    reminder: { title: 'Log your water', body: 'Water for today.', url: '/food' },
  },
  {
    key: 'calories', label: 'Calorie intake', blurb: 'Log food in the Food tab and see your calories on Today.',
    cards: ['day:calories'], trackers: ['food'],
    targets: [{ id: 'daily', label: 'Calories a day', unit: 'kcal', default: 2000, where: { type: 'setting', key: 'kcal_target' } }],
    reminder: { title: 'Log your food', body: 'Calories for today.', url: '/food' },
  },
  {
    key: 'protein', label: 'Protein', blurb: 'Log food in the Food tab and see your protein on Today.',
    cards: ['day:protein'], trackers: ['food'],
    targets: [{ id: 'daily', label: 'Protein a day', unit: 'g', default: 120, where: { type: 'setting', key: 'protein_target' } }],
    reminder: { title: 'Log your food', body: 'Protein for today.', url: '/food' },
  },
]

export const featureByKey = (key: string) => BUILT_IN_FEATURES.find((f) => f.key === key)
