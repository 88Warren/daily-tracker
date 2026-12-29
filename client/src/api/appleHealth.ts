import api from './client'

export interface AppleHealthStatus {
  connected: boolean
  last_sync_at: string | null
  last_status: 'new' | 'ok' | 'error' | null
  last_message: string | null
}

export async function getAppleHealthStatus(): Promise<AppleHealthStatus> {
  const res = await api.get<AppleHealthStatus>('/apple-health')
  return res.data
}

/** Makes a new token, replacing any old one. The token is only returned here. */
export async function createAppleHealthToken(): Promise<{ token: string; status: AppleHealthStatus }> {
  const res = await api.post<{ token: string; status: AppleHealthStatus }>('/apple-health/token')
  return res.data
}

export async function disconnectAppleHealth(): Promise<AppleHealthStatus> {
  const res = await api.delete<AppleHealthStatus>('/apple-health')
  return res.data
}
