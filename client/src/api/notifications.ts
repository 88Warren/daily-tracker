import api from './client'

export type ReminderKind = 'exercise' | 'food' | 'water' | 'pressups' | 'alcohol'

export interface Reminder {
  kind: ReminderKind
  label: string
  enabled: boolean
  /** HH:MM, in the saved time zone. */
  time: string
}

export interface NotificationStatus {
  /** False until the server has its VAPID keys. */
  configured: boolean
  public_key: string | null
  timezone: string
  devices: number
  reminders: Reminder[]
}

export async function getNotificationStatus(): Promise<NotificationStatus> {
  const res = await api.get<NotificationStatus>('/notifications')
  return res.data
}

export async function saveReminders(reminders: Array<Pick<Reminder, 'kind' | 'enabled' | 'time'>>, timezone: string): Promise<NotificationStatus> {
  const res = await api.put<NotificationStatus>('/notifications', { reminders, timezone })
  return res.data
}

export async function subscribeDevice(subscription: PushSubscriptionJSON, timezone: string): Promise<NotificationStatus> {
  const res = await api.post<NotificationStatus>('/notifications/subscribe', { subscription, timezone })
  return res.data
}

export async function unsubscribeDevice(endpoint: string): Promise<NotificationStatus> {
  const res = await api.post<NotificationStatus>('/notifications/unsubscribe', { endpoint })
  return res.data
}

export async function sendTestNotification(endpoint: string): Promise<void> {
  await api.post('/notifications/test', { endpoint })
}
