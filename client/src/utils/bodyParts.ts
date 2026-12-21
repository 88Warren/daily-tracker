/** The muscle groups an exercise can be filed under, in the order they are shown. */
export const BODY_PARTS = [
  'Back', 'Chest', 'Abs', 'Delts', 'Rear delts', 'Biceps', 'Triceps', 'Glutes', 'Quads', 'Hamstrings', 'Calves',
] as const

export type BodyPart = (typeof BODY_PARTS)[number]

/** Exercises whose name the rules below would get wrong. */
const OVERRIDES: Record<string, BodyPart[]> = {
  'dragon flies': ['Abs'],
  'db sumo squat heel raise': ['Quads', 'Calves'],
  'iyt': ['Rear delts', 'Back'],
}

// First match wins, so the order matters: more specific names come before general ones.
const RULES: Array<[RegExp, BodyPart[]]> = [
  [/back extension/, ['Back', 'Glutes']],
  [/rear delt|rear lat raise|reverse fl|face pull|\biyt\b/, ['Rear delts']],
  [/\brdl\b|romanian|good morning/, ['Hamstrings', 'Glutes']],
  [/deadlift/, ['Hamstrings', 'Glutes', 'Back']],
  [/hamstring|leg curl/, ['Hamstrings']],
  [/calf|calves|heel raise/, ['Calves']],
  [/lat raise|front raise|upright row|shoulder press|overhead press|\bohp\b|landmine press|seated (db |bb )?press/, ['Delts']],
  [/hip thrust|glute|kickback|abductor|bridge/, ['Glutes']],
  [/leg extension|leg press|squat|lunge|hack|pendulum|step up|sissy/, ['Quads', 'Glutes']],
  [/sit up|sit-up|crunch|leg raise|knee raise|garhammer|\babs?\b|plank/, ['Abs']],
  [/pushdown|tricep|skull|\bt dips\b/, ['Triceps']],
  [/curl|preacher|bicep|hammer|\b21s\b/, ['Biceps']],
  [/pull ?ups?|chin ?ups?/, ['Back', 'Biceps']],
  [/\bdips?\b/, ['Chest', 'Triceps']],
  [/pulldown|\brows?\b|\blat\b|pullover|dead ?hang|\bbor\b|bent over|t-bar|straight arm/, ['Back']],
  [/chest|\bpec\b|\bpecs\b|fly|flies|bench|incline.*press|press.*incline/, ['Chest']],
]

// These mostly work the quads, so they are not also filed under glutes
const QUADS_ONLY = /leg extension|leg press|hack|pendulum|sissy|heel elevated/

/** A best guess at which muscles an exercise works, from its name. Empty when nothing fits. */
export function guessBodyParts(name: string): BodyPart[] {
  const n = name.trim().toLowerCase().replace(/^ss\s+/, '')
  if (OVERRIDES[n]) return OVERRIDES[n]
  for (const [pattern, parts] of RULES) {
    if (pattern.test(n)) {
      return QUADS_ONLY.test(n) && parts.includes('Quads') ? ['Quads'] : parts
    }
  }
  return []
}

/** The muscles to use for an exercise: ones you saved, otherwise the guess. */
export function bodyPartsFor(name: string, saved: Record<string, BodyPart[]>): BodyPart[] {
  return saved[name] ?? guessBodyParts(name)
}
