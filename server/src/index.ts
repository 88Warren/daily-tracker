import express from 'express'
import cors from 'cors'
import path from 'path'
import dotenv from 'dotenv'
import basicAuth from 'express-basic-auth'
import { initDb } from './db/database'
import authRouter, { requireUser, ownerOnly, startSessionCleanup } from './auth'
import { authEnabled, missingAuthConfig } from './auth/config'
import logsRouter from './routes/logs'
import goalsRouter from './routes/goals'
import customGoalsRouter from './routes/custom-goals'
import fitnessGoalsRouter from './routes/fitness-goals'
import builtinGoalsRouter from './routes/builtin-goals'
import layoutRouter from './routes/layout'
import metricsRouter from './routes/metrics'
import dailyLogRouter from './routes/daily-log'
import foodRouter from './routes/food'
import drinksRouter from './routes/drinks'
import activitiesRouter from './routes/activities'
import workoutsRouter from './routes/workouts'
import workoutSessionsRouter from './routes/workout-sessions'
import booksRouter from './routes/books'
import programmesRouter from './routes/programmes'
import exercisesRouter from './routes/exercises'
import importRouter from './routes/import'
import exportRouter from './routes/export'
import settingsRouter from './routes/settings'
import trendsRouter from './routes/trends'
import backupRouter from './routes/backup'
import mealsRouter from './routes/meals'
import barcodeRouter from './routes/barcode'
import foodSearchRouter from './routes/foodSearch'
import { startBackupSchedule } from './utils/backup'
import notificationsRouter from './routes/notifications'
import reviewRouter from './routes/review'
import garminRouter from './routes/garmin'
import wellnessRouter from './routes/wellness'
import appleHealthRouter, { ingestRouter as appleHealthIngestRouter } from './routes/appleHealth'
import { startGarminSchedule } from './utils/garmin'
import { startReminderSchedule } from './utils/push'

dotenv.config()

const app = express()
const PORT = process.env.PORT || 3001
const IS_PROD = process.env.NODE_ENV === 'production'

// ── Health check — must be before basic auth so probes always succeed ─────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// ── App manifest and icons — before basic auth too ────────────────────────────
// Android fetches these separately when you add the app to the home screen, without the login.
// They hold no personal data.
if (IS_PROD) {
  const clientBuild = path.join(__dirname, '../../client/dist')
  app.get('/manifest.webmanifest', (_req, res) => {
    res.type('application/manifest+json').sendFile(path.join(clientBuild, 'manifest.webmanifest'))
  })
  app.use('/icons', express.static(path.join(clientBuild, 'icons')))
  // The service worker only shows notifications and holds no personal data
  app.get('/sw.js', (_req, res) => {
    res.type('application/javascript').set('Cache-Control', 'no-cache').sendFile(path.join(clientBuild, 'sw.js'))
  })
}

// Basic auth is replaced by sign-in with Google or a passkey once AUTH_ENABLED=true.
// ── Basic auth (production only) ──────────────────────────────────────────────
if (IS_PROD && !authEnabled() && process.env.BASIC_AUTH_USER && process.env.BASIC_AUTH_PASS) {
  app.use(basicAuth({
    users: { [process.env.BASIC_AUTH_USER]: process.env.BASIC_AUTH_PASS },
    challenge: true,
    realm: 'Tracker',
  }))
}

// ── Core middleware ───────────────────────────────────────────────────────────
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:3000' }))
app.use(express.json({ limit: '2mb' }))

// ── Static client build (production) ─────────────────────────────────────────
if (IS_PROD) {
  const clientBuild = path.join(__dirname, '../../client/dist')
  app.use(express.static(clientBuild))
}

// ── API routes ────────────────────────────────────────────────────────────────
app.use('/api/auth',        authRouter)
// The iPhone app sends Apple Health workouts here with its own token, not a sign-in cookie
app.use('/api/apple-health', appleHealthIngestRouter)
// Everything below needs a signed-in user when AUTH_ENABLED=true
app.use('/api',             requireUser)
app.use('/api/logs',        logsRouter)
app.use('/api/goals',       goalsRouter)
app.use('/api/custom-goals', customGoalsRouter)
app.use('/api/fitness-goals', fitnessGoalsRouter)
app.use('/api/builtin-goals', builtinGoalsRouter)
app.use('/api/layout',      layoutRouter)
app.use('/api/metrics',     metricsRouter)
app.use('/api/daily-log',   dailyLogRouter)
app.use('/api/food',        foodRouter)
app.use('/api/drinks',      drinksRouter)
app.use('/api/activities',  activitiesRouter)
app.use('/api/workouts',    workoutsRouter)
app.use('/api/workout-sessions', workoutSessionsRouter)
app.use('/api/books',       booksRouter)
app.use('/api/programmes',  programmesRouter)
app.use('/api/exercises',   exercisesRouter)
app.use('/api/import',      importRouter)
app.use('/api/export',      exportRouter)
app.use('/api/settings',    settingsRouter)
app.use('/api/trends',      trendsRouter)
app.use('/api/backup',      backupRouter)
app.use('/api/meals',       mealsRouter)
app.use('/api/barcode',     barcodeRouter)
app.use('/api/food-search', foodSearchRouter)
// Garmin belongs to the owner's account only. Notifications are for everyone: each account gets reminders for its own goals.
app.use('/api/notifications', notificationsRouter)
app.use('/api/review',      reviewRouter)
app.use('/api/garmin',      ownerOnly, garminRouter)
app.use('/api/wellness',    wellnessRouter)
app.use('/api/apple-health', appleHealthRouter)

// ── SPA fallback (production) ─────────────────────────────────────────────────
if (IS_PROD) {
  app.get('*path', (_req, res) => {
    res.sendFile(path.join(__dirname, '../../client/dist/index.html'))
  })
}

// ── Startup ───────────────────────────────────────────────────────────────────
initDb()

if (require.main === module) {
  const missing = authEnabled() ? missingAuthConfig() : []
  if (missing.length) {
    console.error(`AUTH_ENABLED=true but these are not set: ${missing.join(', ')}`)
    process.exit(1)
  }
  if (process.env.DEV_LOGIN === 'true' && IS_PROD) {
    console.error('DEV_LOGIN=true is not allowed in production')
    process.exit(1)
  }
  if (authEnabled()) startSessionCleanup()
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`)
  })
  startBackupSchedule()
  startReminderSchedule()
  startGarminSchedule()
}

export default app
