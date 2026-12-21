/**
 * A rough calorie count for a drink from its size and strength: the alcohol alone, at 7 calories a gram.
 * Beer, cider and wine also have calories from sugars, so a figure typed in by hand is usually higher.
 */
export function estimateDrinkKcal(ml: number, abv: number): number {
  if (!(ml > 0) || !(abv > 0)) return 0
  const ethanolGrams = ml * (abv / 100) * 0.789
  return Math.round(ethanolGrams * 7)
}
