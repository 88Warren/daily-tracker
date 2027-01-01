// ── Yearly goals ─────────────────────────────────────────────────────────────

export interface YearlyGoal {
  id: number
  year: number
  goal_key: string
  target: number
  direction: 'above' | 'below'
  label: string
  unit: string
  q1: number | null
  q2: number | null
  q3: number | null
  q4: number | null
  current: number
  drink_free_days?: number
}

// ── Weekly goals ──────────────────────────────────────────────────────────────

export interface WeeklyGoal {
  id: number
  year: number
  goal_key: string
  target: number
  label: string
  unit: string
  current: number
}

// ── Habit logs ────────────────────────────────────────────────────────────────

export interface HabitLog {
  id: number
  date: string
  habit_key: string
  value: number
  note?: string
  created_at: string
}

export type HabitKey =
  | 'drink_free'
  | 'alcohol_units'
  | 'weights_session'
  | 'run_miles'
  | 'walk_miles'
  | 'protein_g'
  | 'calories'
  | 'water_ml'
  | 'pressups'

// ── Body metrics ──────────────────────────────────────────────────────────────

export interface BodyMetric {
  id: number
  date: string
  weight_kg: number | null
  body_fat_pct: number | null
  created_at: string
}

// ── Food ──────────────────────────────────────────────────────────────────────

export interface FoodEntry {
  id: number
  date: string
  name: string
  kcal: number
  protein_g: number
  /** Grams. Null when not recorded (older entries, or a meal). */
  fat_g?: number | null
  carbs_g?: number | null
  grams_qty: number | null
  created_at: string
}

export interface FoodResponse {
  date: string
  entries: FoodEntry[]
  confirmed: boolean
}

/** Remembered values used to pre-fill a food. Not part of any day's log. */
export interface FoodLibraryItem {
  id: number
  name: string
  kcal: number
  protein_g: number
  fat_g?: number | null
  carbs_g?: number | null
  grams_qty: number | null
}

export interface FoodLibraryResponse {
  entries: FoodLibraryItem[]
}

// ── Saved meals and recipes ───────────────────────────────────────────────────

export type MealKind = 'meal' | 'recipe'

/** Grams, millilitres, or single items (1 egg). */
export type IngredientUnit = 'g' | 'ml' | 'each'

export interface MealIngredient {
  id?: number
  name: string
  amount: number
  unit: IngredientUnit
  /** Calories and protein per 100 g or 100 ml, or per single item when the unit is 'each'. */
  kcal: number
  protein: number
}

export interface MealSummary {
  id: number
  kind: MealKind
  name: string
  servings: number
  ingredient_count: number
  kcal_per_serving: number
  protein_per_serving: number
  created_at: string
}

export interface Meal {
  id: number
  kind: MealKind
  name: string
  servings: number
  method: string
  source_url: string | null
  ingredients: MealIngredient[]
  kcal_total: number
  protein_total: number
  kcal_per_serving: number
  protein_per_serving: number
}

export interface MealInput {
  kind: MealKind
  name: string
  servings: number
  method: string
  source_url: string
  ingredients: MealIngredient[]
}

/** Remembered values used to pre-fill an ingredient. */
export interface IngredientSuggestion {
  name: string
  unit: IngredientUnit
  kcal: number
  protein: number
}

/** A product found by barcode, per 100 g (or 100 ml). Values are null when it has no nutrition data. */
export interface ScannedProduct {
  barcode: string
  name: string
  brand?: string | null
  kcal_per_100g: number | null
  protein_per_100g: number | null
  fat_per_100g?: number | null
  carbs_per_100g?: number | null
  serving_g: number | null
}

// ── Drinks ────────────────────────────────────────────────────────────────────

export interface DrinkEntry {
  id: number
  date: string
  name: string
  ml: number
  abv: number
  units: number
  /** Calories in this drink. Null when none were recorded, which counts as 0. */
  kcal: number | null
  created_at: string
}

/** A drink you have logged before, kept so it can be picked again. */
export interface SavedDrink {
  id: number
  name: string
  ml: number
  abv: number
  kcal: number | null
}

export interface DrinksResponse {
  date: string
  entries: DrinkEntry[]
  /** Calories in the day's drinks, counted in the day's calories. */
  kcal_total: number
  week_start: string
  week_end: string
  weekly_units: number
  drink_free_days: number
}

export interface DrinkWeekDay {
  date: string
  entries: DrinkEntry[]
  drinks: number
  units: number
  /** Units from the old daily habit, which have no individual drinks to show. */
  legacy_units: number
  drink_free: boolean
}

export interface DrinkWeekResponse {
  week_start: string
  week_end: string
  days: DrinkWeekDay[]
  total_drinks: number
  total_units: number
  drink_free_days: number
  weekly_target: number
}

export interface DrinkMonthWeek {
  week_start: string
  week_end: string
  drinks: number
  units: number
  drink_free_days: number
  /** Units compared with the week before. */
  change: 'up' | 'down' | 'same'
}

export interface DrinkMonthResponse {
  month: string
  month_start: string
  month_end: string
  days: Array<{ date: string; drinks: number; units: number; drink_free: boolean }>
  weeks: DrinkMonthWeek[]
  drinks: number
  units: number
  drink_free_days: number
  previous: { month: string; drinks: number; units: number; drink_free_days: number }
  year: { year: number; units: number; drinks: number; drink_free_days: number; target: number; pace_units: number }
  weekly_target: number
}

// ── Activities ────────────────────────────────────────────────────────────────

export interface ActivityEntry {
  id: number
  date: string
  type: string
  km: number
  minutes: number
  created_at: string
}

export interface ActivitiesResponse {
  date: string
  entries: ActivityEntry[]
}

export interface ActivitiesRangeResponse {
  start: string
  end: string
  entries: ActivityEntry[]
}

// ── Workouts ──────────────────────────────────────────────────────────────────

export interface WorkoutSet {
  id: number
  date: string
  exercise: string
  kg: number | null
  reps: number
  superset_with: string | null
  superset_kg: number | null
  superset_reps: number | null
  single_leg: number
  created_at: string
}

export interface WorkoutsResponse {
  date?: string
  exercise?: string
  sets: WorkoutSet[]
  note?: string
  confirmed?: boolean
}

export interface WorkoutDay {
  date: string
  note: string
  sets: WorkoutSet[]
}

export interface WorkoutDaysResponse {
  start: string
  end: string
  days: WorkoutDay[]
}

// ── Books ─────────────────────────────────────────────────────────────────────

export type BookFormat = 'Book' | 'Audiobook'
export type BookStatus = 'Reading' | 'Finished' | 'Dropped'

export interface Book {
  id: number
  title: string
  author: string | null
  format: BookFormat
  status: BookStatus
  started_at: string | null
  finished_at: string | null
  sort_order: number
  created_at: string
}

export interface BooksResponse {
  books: Book[]
}

// ── Custom goals ──────────────────────────────────────────────────────────────

export type GoalPeriod = 'day' | 'week' | 'month' | 'year'
/**
 * counter, toggle and value add up amounts. quit counts days since stopping, mood is 1 to 5, weight follows body weight.
 * both counts sessions and adds up an amount, each session with its own amount (yoga: 3 sessions and 90 minutes).
 */
export type GoalInputType = 'counter' | 'toggle' | 'value' | 'quit' | 'mood' | 'weight' | 'both'
export type GoalDisplay = 'ring' | 'bar' | 'number'
export type GoalDirection = 'above' | 'below'

/** Details a count and amount goal asks for with each session: an optional note and up to two drop-down choices. */
export interface GoalChoice { label: string; options: string[] }
export interface GoalExtras { note: boolean; choices: GoalChoice[] }
export interface GoalSession { id: number; amount: number; times: number; note: string | null; choices: Record<string, string> }

export interface CustomGoal {
  id: number
  period: GoalPeriod
  label: string
  unit: string
  target: number
  input_type: GoalInputType
  step: number
  direction: GoalDirection
  display: GoalDisplay
  rollup: boolean
  fed_by_id: number | null
  q1: number | null
  q2: number | null
  q3: number | null
  q4: number | null
  /** Yearly goals: first year it is no longer tracked (its logs are kept). */
  stopped_year: number | null
  sort_order: number
  /** Value logged on the requested date. */
  today_value: number
  /** Day: today. Week: this week's total. Year: this year's total (including any feeder goal). */
  current: number
  /** Quit goals: the day the habit was stopped, days since, and the longest run. */
  quit_since?: string | null
  quit_days?: number
  best_days?: number
  /** Body weight goals: the weight when the goal began and the latest weight logged. */
  start_value?: number | null
  latest_weight?: number | null
  /** Reminder time (18:30) and days: weekdays 0 to 6 for daily and weekly goals, a day of the month for the rest. */
  remind_time?: string | null
  remind_days?: string | null
  /** Count and amount goals: target is the number of sessions, so these are the amount to reach and what has been added up. */
  amount_target?: number | null
  amount_unit?: string
  amount_current?: number
  today_amount?: number
  /** What each session asks for, and today's sessions with those details. */
  extras?: GoalExtras | null
  today_sessions?: GoalSession[]
  /** Amount goals fed by the watch: the source key and name, and whether today's number came from it. */
  source?: string | null
  source_label?: string | null
  source_today?: boolean
  /** Day goals only. */
  week_total?: number
  week_target?: number
  week_amount?: number
  week_amount_target?: number
  /** Year goals only. */
  month_total?: number
  month_amount?: number
  fed_by_label?: string | null
}

export interface CustomGoalInput {
  quit_since?: string
  remind_time?: string | null
  remind_days?: string | null
  period?: GoalPeriod
  label?: string
  unit?: string
  target?: number
  input_type?: GoalInputType
  step?: number
  direction?: GoalDirection
  display?: GoalDisplay
  rollup?: boolean
  fed_by_id?: number | null
  stopped_year?: number | null
  q1?: number | null
  q2?: number | null
  q3?: number | null
  q4?: number | null
  amount_target?: number
  amount_unit?: string
  extras?: GoalExtras
  source?: string | null
}

export interface CustomGoalsResponse {
  date: string
  week_start: string
  week_end: string
  goals: CustomGoal[]
}

// ── App settings ──────────────────────────────────────────────────────────────

export interface AppSettings {
  kcal_target: number
  protein_target: number
  /** Optional: a new account has no water goal until one is set */
  water_target?: number
  pressups_target: number
  alcohol_weekly_target: number
  theme: 'light' | 'dark'
  /** Accent colour (see utils/accents.ts). Not set means gold. */
  accent?: string
  /** The colour used when accent is 'custom', as #RRGGBB */
  accent_custom?: string
  /** Optional trackers, 1 on or 0 off. Not set means on. */
  track_food?: number
  track_water?: number
  track_workouts?: number
  track_weights?: number
  /** How distances and weights are shown. Not set means miles and kg. */
  distance_unit?: 'mi' | 'km'
  weight_unit?: 'kg' | 'lb' | 'st'
  /** Your goals for the watch's steps (a day) and sleep (hours a night). Not set means none of your own. */
  steps_target?: number
  sleep_target?: number
}

export interface AppSettingsResponse {
  settings: AppSettings
}

// ── Trends ────────────────────────────────────────────────────────────────────

export interface TrendPoint {
  date: string
  value: number
}

export interface LiftPoint {
  date: string
  exercise: string
  value: number
  reps: number
}

export interface TrendsSummary {
  total_units: number
  drink_free_days: number
}

export interface TrendsResponse {
  start: string
  end: string
  summary: TrendsSummary
  weight_points: TrendPoint[]
  body_fat_points: TrendPoint[]
  alcohol_daily: TrendPoint[]
  distance_daily: TrendPoint[]
  lift_exercises: string[]
  lift_points: LiftPoint[]
  /** Timed runs of 4.8 to 5.3 km; value is the time in minutes scaled to exactly 5 km */
  run_5k_points: Array<{ date: string; km: number; minutes: number; value: number }>
  /** From the watch: steps a day, and sleep in hours a night */
  steps_daily?: TrendPoint[]
  sleep_daily?: TrendPoint[]
  /** What the account has ever logged, so charts with no data at all can be left out */
  has?: { workouts: boolean; weight: boolean; body_fat: boolean; lifts: boolean; alcohol: boolean; distance: boolean; five_k: boolean; steps?: boolean; sleep?: boolean }
}

// ── API response shapes ───────────────────────────────────────────────────────

export interface DailyLogsResponse {
  date: string
  logs: HabitLog[]
}

export interface ParkrunEntry {
  id: number
  date: string
  kind: 'trelai' | 'tourist'
  event: string | null
  time: string | null
}

export interface ParkrunsResponse {
  start: string
  end: string
  parkruns: ParkrunEntry[]
}

export interface YearlyGoalsResponse {
  year: number
  goals: YearlyGoal[]
}

export interface WeeklyGoalsResponse {
  week_start: string
  week_end: string
  goals: WeeklyGoal[]
}

export interface MetricsHistoryResponse {
  metrics: BodyMetric[]
}


// ── Workout programmes ────────────────────────────────────────────────────────

export interface ProgrammeDay {
  name: string
  exercises: string[]
}

export interface Programme {
  id: number
  name: string
  active: boolean
  days: ProgrammeDay[]
}

export type ExerciseUnit = 'reps' | 'seconds'

export interface CustomExercise {
  id: number
  name: string
  sets: number
  reps: number
  kg: number | null
  /** What the "reps" number counts: repetitions or seconds (e.g. dead hangs). */
  unit: ExerciseUnit
}

/** An exercise name seen in logged sets or programmes, with its most recent set. */
export interface UsedExercise {
  name: string
  count: number
  last_date: string | null
  last_kg: number | null
  last_reps: number | null
}

// ── Fitness goals (run and walk: distance, sessions, or both) ─────────────────
export type FitnessActivity = 'Run' | 'Walk'
export type FitnessMeasureKind = 'distance' | 'sessions'

export interface FitnessMeasure {
  id: number
  measure: FitnessMeasureKind
  period: GoalPeriod
  /** distance in km, sessions as a whole number */
  target: number
  current: number
  met: boolean
}

export interface FitnessGoal {
  id: number
  label: string
  activities: FitnessActivity[]
  min_km: number | null
  min_minutes: number | null
  remind_time: string | null
  remind_days: string | null
  measures: FitnessMeasure[]
  /** every measure is met */
  met: boolean
}

export interface FitnessGoalInput {
  label: string
  activities: FitnessActivity[]
  min_km?: number | null
  min_minutes?: number | null
  remind_time?: string | null
  remind_days?: string | null
  measures: Array<{ measure: FitnessMeasureKind; period: GoalPeriod; target: number }>
}

export interface FitnessHistoryPeriod { start: string; end: string; value: number; met: boolean; complete: boolean }
export interface FitnessMeasureHistory {
  id: number
  measure: FitnessMeasureKind
  period: GoalPeriod
  target: number
  periods: FitnessHistoryPeriod[]
  met_periods: number
  total_periods: number
}
export interface FitnessGoalHistory { id: number; label: string; activities: FitnessActivity[]; measures: FitnessMeasureHistory[] }

/** A workout that is not a weights day: a class, circuit, Hyrox, a DVD at home and so on */
export type SessionKind = 'circuit' | 'class' | 'hiit' | 'hyrox' | 'home' | 'yoga' | 'pilates' | 'swim' | 'cycle' | 'other'
/** One round, station or move in a session, with how long it took */
export interface SessionPart { label: string; seconds: number | null; detail: string }
export interface WorkoutSession {
  id: number
  date: string
  kind: SessionKind
  name: string
  minutes: number | null
  avg_hr: number | null
  max_hr: number | null
  /** 1 (rough) to 5 (great) */
  feeling: number | null
  note: string | null
  /** Where a synced session came from. Not set for one you logged yourself. */
  source?: 'apple_health' | 'garmin' | null
  parts: SessionPart[]
}
export type WorkoutSessionInput = Omit<WorkoutSession, 'id' | 'source'>
/** How many workouts the week holds: weights days and sessions together */
export interface WorkoutWeek { start: string; end: string; weights: number; sessions: number; total: number }
