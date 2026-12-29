/**
 * Every built-in card id. A new user starts with all of them hidden, so their screens are empty
 * until they add their own goals (or switch built-in cards back on in Settings).
 * Keep in step with BUILT_IN_CARDS in client/src/cardCatalog.ts (blankUser.test.ts checks this).
 */
export const BLANK_USER_HIDDEN_CARDS: string[] = [
  'day:pressups', 'day:calories', 'day:protein', 'day:alcohol', 'day:weights', 'day:run', 'day:walk', 'day:steps', 'day:sleep',
  'week:run_miles', 'week:walk_miles', 'week:weights_sessions', 'week:alcohol', 'week:drink_free', 'week:steps', 'week:sleep',
  'body:weight', 'body:fat', 'body:weight_chart', 'body:fat_chart',
  'month:trelai_parkrun', 'month:tourist_parkrun', 'month:alcohol', 'month:books', 'month:audiobooks',
]
