import { getDb, initDb } from './database'

describe('initDb migrations', () => {
  it('upgrades the first version of the meals tables, keeping their rows', () => {
    const db = getDb()
    db.exec(`
      CREATE TABLE meals (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL DEFAULT 'meal', name TEXT NOT NULL,
        servings REAL NOT NULL DEFAULT 1, method TEXT NOT NULL DEFAULT '', source_url TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE meal_ingredients (id INTEGER PRIMARY KEY AUTOINCREMENT, meal_id INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
        position INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, grams REAL NOT NULL,
        kcal_per_100g REAL NOT NULL DEFAULT 0, protein_per_100g REAL NOT NULL DEFAULT 0);
      CREATE TABLE ingredient_library (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        kcal_per_100g REAL NOT NULL DEFAULT 0, protein_per_100g REAL NOT NULL DEFAULT 0);
      INSERT INTO meals (name, servings) VALUES ('Old meal', 2);
      INSERT INTO meal_ingredients (meal_id, name, grams, kcal_per_100g, protein_per_100g) VALUES (1, 'Flour', 200, 364, 10);
      INSERT INTO ingredient_library (name, kcal_per_100g, protein_per_100g) VALUES ('Flour', 364, 10);
    `)

    initDb()
    initDb() // running it again changes nothing

    expect(db.prepare('SELECT name, amount, unit, kcal, protein FROM meal_ingredients').all())
      .toEqual([{ name: 'Flour', amount: 200, unit: 'g', kcal: 364, protein: 10 }])
    expect(db.prepare('SELECT name, unit, kcal, protein FROM ingredient_library').all())
      .toEqual([{ name: 'Flour', unit: 'g', kcal: 364, protein: 10 }])
  })
})
