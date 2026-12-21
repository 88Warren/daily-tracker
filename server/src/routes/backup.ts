import { Router, Request, Response } from 'express'
import { backupPath, getBackupInfo, runBackup } from '../utils/backup'

const router = Router()

// GET /api/backup — when the stored backup was last written
router.get('/', (_req: Request, res: Response) => {
  res.json(getBackupInfo())
})

// POST /api/backup — back up now, replacing the stored backup
router.post('/', async (_req: Request, res: Response) => {
  try {
    res.json(await runBackup())
  } catch (e) {
    console.error('Database backup failed:', e)
    res.status(500).json({ error: 'Backup failed' })
  }
})

// GET /api/backup/download — a fresh backup as a .db file to keep somewhere else
router.get('/download', async (_req: Request, res: Response) => {
  try {
    await runBackup()
  } catch (e) {
    console.error('Database backup failed:', e)
    res.status(500).json({ error: 'Backup failed' })
    return
  }
  const day = new Date().toISOString().slice(0, 10)
  res.download(backupPath(), `tracker-${day}.db`)
})

export default router
