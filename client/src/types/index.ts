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
  grams_qty: number | null
  created_at: string
}

export interface FoodResponse {
  date: string
  entries: FoodEntry[]
}

export interface FoodAllResponse {
  entries: FoodEntry[]
}

// ── Drinks ────────────────────────────────────────────────────────────────────

export interface DrinkEntry {
  id: number
  date: string
  name: string
  ml: number
  abv: number
  units: number
  created_at: string
}

export interface DrinksResponse {
  date: string
  entries: DrinkEntry[]
  week_start: string
  week_end: string
  weekly_units: number
  drink_free_days: number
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
  created_at: string
}

export interface WorkoutsResponse {
  date?: string
  exercise?: string
  sets: WorkoutSet[]
}

export interface WorkoutsRangeResponse {
  start: string
  end: string
  sets: WorkoutSet[]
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

export type GoalPeriod = 'day' | 'week' | 'year'
export type GoalInputType = 'counter' | 'toggle' | 'value'
export type GoalDisplay = 'ring' | 'bar' | 'number'
export type GoalDirection = 'above' | 'below'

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
  sort_order: number
  /** Value logged on the requested date. */
  today_value: number
  /** Day: today. Week: this week's total. Year: this year's total (including any feeder goal). */
  current: number
  /** Day goals only. */
  week_total?: number
  week_target?: number
  /** Year goals only. */
  month_total?: number
  fed_by_label?: string | null
}

export interface CustomGoalInput {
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
  q1?: number | null
  q2?: number | null
  q3?: number | null
  q4?: number | null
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
  water_target: number
  pressups_target: number
  alcohol_weekly_target: number
  theme: 'light' | 'dark'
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
  workout_days: number
  total_km: number
  total_units: number
  drink_free_days: number
  avg_protein: number | null
  avg_calories: number | null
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
}

// ── API response shapes ───────────────────────────────────────────────────────

export interface DailyLogsResponse {
  date: string
  logs: HabitLog[]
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

export interface MetricsLatestResponse {
  latest: BodyMetric | null
  latest_body_fat: BodyMetric | null
}

export interface MetricsHistoryResponse {
  metrics: BodyMetric[]
}

