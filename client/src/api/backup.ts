import api from './client'

export interface BackupInfo {
  exists: boolean
  updated_at: string | null
  size_bytes: number
}

export async function getBackupInfo(): Promise<BackupInfo> {
  const res = await api.get<BackupInfo>('/backup')
  return res.data
}

/** Back up now, replacing the stored backup. */
export async function runBackupNow(): Promise<BackupInfo> {
  const res = await api.post<BackupInfo>('/backup')
  return res.data
}
