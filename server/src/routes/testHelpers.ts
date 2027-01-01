import { getDb } from '../db/database'
/**
 * A fresh test database only gets goal targets for the current year. Tests that use fixed dates in
 * another year call this to copy the current year's targets into it.
 */
export function seedTargetsForYear(year: number): void {
  const db = getDb()
  const now = new Date().getFullYear()
  if (year === now) return
  db.prepare(`INSERT OR IGNORE INTO goal_targets (year, goal_key, target, direction, label, unit, q1, q2, q3, q4)
    SELECT ?, goal_key, target, direction, label, unit, q1, q2, q3, q4 FROM goal_targets WHERE year = ?`).run(year, now)
  db.prepare(`INSERT OR IGNORE INTO weekly_goal_targets (year, goal_key, target, label, unit)
    SELECT ?, goal_key, target, label, unit FROM weekly_goal_targets WHERE year = ?`).run(year, now)
}
