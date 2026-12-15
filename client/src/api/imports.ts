import api from './client'

// One standard CSV format per habit (see server/src/utils/csvImport.ts). The export writes the same files.
export type ImportSource =
  | 'running_walking'
  | 'books'
  | 'drink_free_days'
  | 'drinks'
  | 'body_metrics'
  | 'parkruns'
  | 'weights_sessions'
  | 'workout_sets'

export interface ImportSummary {
  source: ImportSource
  counts: Record<string, number>
  first: string | null
  last: string | null
  warnings: string[]
  saved: boolean
}

export async function runImport(source: ImportSource, text: string, dryRun: boolean): Promise<ImportSummary> {
  const res = await api.post<ImportSummary>(`/import/${source}`, { text, dryRun })
  return res.data
}
