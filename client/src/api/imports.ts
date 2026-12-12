import api from './client'

export type ImportSource = 'hellohabit' | 'drinkaware' | 'books' | 'parkrun' | 'workouts'

export interface ImportSummary {
  source: ImportSource
  counts: Record<string, number>
  first: string | null
  last: string | null
  warnings: string[]
  preview?: string[]
  saved: boolean
}

// Pass text for CSV/pasted lists, or data (base64) for spreadsheet files
export async function runImport(
  source: ImportSource,
  payload: { text?: string; data?: string; year?: number; format?: 'Book' | 'Audiobook' },
  dryRun: boolean,
): Promise<ImportSummary> {
  const res = await api.post<ImportSummary>(`/import/${source}`, { ...payload, dryRun })
  return res.data
}
