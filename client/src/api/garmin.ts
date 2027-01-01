import api from './client'

export interface GarminStatus {
  connected: boolean
  key_expires_on: string | null
  days_until_expiry: number | null
  last_sync_at: string | null
  last_status: 'new' | 'ok' | 'key_invalid' | 'error' | null
  last_message: string | null
}

export interface GarminSyncResult {
  start: string
  end: string
  found: number
  added: number
  linked: number
  skipped: number
  /** Classes, HIIT, yoga and the like, which go to the Workout page */
  sessions: { found: number; added: number; linked: number; skipped: number }
  dryRun: boolean
  steps: number
  sleep: number
  wellness_error: string | null
}

export async function getGarminStatus(): Promise<GarminStatus> {
  const res = await api.get<GarminStatus>('/garmin')
  return res.data
}

export async function saveGarminKey(apiKey: string, expiresInDays: number): Promise<GarminStatus> {
  const res = await api.put<GarminStatus>('/garmin/key', { api_key: apiKey, expires_in_days: expiresInDays })
  return res.data
}

export async function syncGarmin(days: number, dryRun: boolean): Promise<{ result: GarminSyncResult; status: GarminStatus }> {
  const res = await api.post<{ result: GarminSyncResult; status: GarminStatus }>('/garmin/sync', { days, dryRun })
  return res.data
}

export async function disconnectGarmin(): Promise<GarminStatus> {
  const res = await api.delete<GarminStatus>('/garmin')
  return res.data
}
