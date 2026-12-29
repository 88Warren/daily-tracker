/**
 * Every built-in card that can be moved or hidden, grouped by the Settings card
 * it is switched on and off from. Your own goals use ids like "custom:4".
 */
export type CatalogGroup = 'day' | 'week' | 'month'

export interface CatalogCard {
  id: string
  label: string
  group: CatalogGroup
}

export const BUILT_IN_CARDS: CatalogCard[] = [
  // Today
  { id: 'day:pressups', label: 'Press-ups',        group: 'day' },
  { id: 'day:calories', label: 'Calories',         group: 'day' },
  { id: 'day:protein',  label: 'Protein',          group: 'day' },
  { id: 'day:alcohol',  label: 'Alcohol',          group: 'day' },
  { id: 'day:weights',  label: 'Weights session',  group: 'day' },
  { id: 'day:run',      label: 'Run',              group: 'day' },
  { id: 'day:walk',     label: 'Walk',             group: 'day' },
  { id: 'day:steps',    label: 'Steps (Garmin)',   group: 'day' },
  { id: 'day:sleep',    label: 'Sleep (Garmin)',   group: 'day' },

  // Week
  { id: 'week:run_miles',        label: 'Run miles',        group: 'week' },
  { id: 'week:walk_miles',       label: 'Walk miles',       group: 'week' },
  { id: 'week:weights_sessions', label: 'Weights sessions', group: 'week' },
  { id: 'week:alcohol',           label: 'Alcohol week log', group: 'week' },
  { id: 'week:drink_free',       label: 'Drink-free days',  group: 'week' },
  { id: 'week:steps',            label: 'Steps (Garmin)',   group: 'week' },
  { id: 'week:sleep',            label: 'Sleep (Garmin)',   group: 'week' },

  // Month
  { id: 'body:weight',         label: 'Weight',            group: 'month' },
  { id: 'body:fat',            label: 'Body fat',          group: 'month' },
  { id: 'body:weight_chart',   label: 'Weight history',    group: 'month' },
  { id: 'body:fat_chart',      label: 'Body fat history',  group: 'month' },
  { id: 'month:trelai_parkrun',  label: 'Trelai parkruns',  group: 'month' },
  { id: 'month:tourist_parkrun', label: 'Tourist parkruns', group: 'month' },
  { id: 'month:alcohol',        label: 'Alcohol',           group: 'month' },
  { id: 'month:books',         label: 'Books',             group: 'month' },
  { id: 'month:audiobooks',    label: 'Audiobooks',        group: 'month' },

]

export const cardsFor = (group: CatalogGroup) => BUILT_IN_CARDS.filter((c) => c.group === group)
