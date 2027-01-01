/** Auth settings, read at call time (dotenv runs after imports, and tests change them). */
const list = (v: string | undefined) =>
  (v ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)

/** Sign-in is off unless AUTH_ENABLED=true, so local development and tests need no Google setup. */
export const authEnabled = () => process.env.AUTH_ENABLED === 'true'
export const appOrigin = () => (process.env.APP_ORIGIN || 'http://localhost:3000').replace(/\/+$/, '')
export const rpID = () => new URL(appOrigin()).hostname
export const secureCookies = () => appOrigin().startsWith('https://')
export const ownerEmail = () => (process.env.OWNER_EMAIL || '').trim().toLowerCase()
export const googleRedirectUri = () =>
  process.env.GOOGLE_AUTH_REDIRECT_URI || `${appOrigin()}/api/auth/google/callback`

export const isOwnerEmail = (email: string) => !!ownerEmail() && email.toLowerCase() === ownerEmail()

export const openRegistration = () => process.env.ALLOW_OPEN_REGISTRATION === 'true'
export const envAllowedEmails = () => list(process.env.ALLOWED_EMAILS)

/** Local development only: a "sign in as any email" box on the login page, so sign-in can be tried without Google. */
export const devLoginEnabled = () =>
  authEnabled() && process.env.DEV_LOGIN === 'true' && process.env.NODE_ENV !== 'production'

/** Names the missing settings, or returns an empty list when sign-in is ready to run. */
export function missingAuthConfig(): string[] {
  // Dev login signs in without Google, so the Google credentials are optional then.
  const need = devLoginEnabled()
    ? ['APP_ORIGIN', 'OWNER_EMAIL']
    : ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'APP_ORIGIN', 'OWNER_EMAIL']
  return need.filter((k) => !process.env[k])
}
