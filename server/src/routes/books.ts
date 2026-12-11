import { Router, Request, Response } from 'express'
import { getDb } from '../db/database'

const router = Router()

// GET /api/books
router.get('/', (_req: Request, res: Response) => {
  const db = getDb()
  const books = db
    .prepare('SELECT * FROM books ORDER BY sort_order, created_at')
    .all()
  res.json({ books })
})

// POST /api/books — add a book
// Body: { title, format?, status?, started_at?, finished_at? }
router.post('/', (req: Request, res: Response) => {
  const db = getDb()
  const { title, author, format, status, started_at, finished_at } = req.body as {
    title: string
    author?: string
    format?: string
    status?: string
    started_at?: string
    finished_at?: string
  }
  if (!title) {
    res.status(400).json({ error: 'title is required' })
    return
  }
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM books').get() as { m: number }
  const result = db
    .prepare(`
      INSERT INTO books (title, author, format, status, started_at, finished_at, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      title,
      author || null,
      format || 'Book',
      status || 'Finished',
      started_at || null,
      finished_at || null,
      maxOrder.m + 1,
    )
  const row = db.prepare('SELECT * FROM books WHERE id = ?').get(result.lastInsertRowid)
  res.status(201).json(row)
})

// PUT /api/books/:id — update a book. Omitted fields are left alone;
// author and finished_at can be cleared by sending an empty string.
router.put('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT * FROM books WHERE id = ?').get(id) as Record<string, unknown> | undefined
  if (!existing) {
    res.status(404).json({ error: 'Book not found' })
    return
  }
  const body = (req.body ?? {}) as Record<string, unknown>
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : undefined)

  const title = text(body.title)
  if ('title' in body && !title) {
    res.status(400).json({ error: 'title cannot be empty' })
    return
  }
  const format = text(body.format)
  if (format !== undefined && format !== 'Book' && format !== 'Audiobook') {
    res.status(400).json({ error: 'format must be Book or Audiobook' })
    return
  }

  const clearable = (key: 'author' | 'finished_at') =>
    key in body ? { set: 1, value: text(body[key]) || null } : { set: 0, value: null }
  const author = clearable('author')
  const finishedAt = clearable('finished_at')

  db.prepare(`
    UPDATE books SET
      title       = COALESCE(?, title),
      format      = COALESCE(?, format),
      status      = COALESCE(?, status),
      started_at  = COALESCE(?, started_at),
      sort_order  = COALESCE(?, sort_order),
      author      = CASE WHEN ? = 1 THEN ? ELSE author END,
      finished_at = CASE WHEN ? = 1 THEN ? ELSE finished_at END
    WHERE id = ?
  `).run(
    title ?? null,
    format ?? null,
    text(body.status) ?? null,
    text(body.started_at) ?? null,
    typeof body.sort_order === 'number' ? body.sort_order : null,
    author.set, author.value,
    finishedAt.set, finishedAt.value,
    id,
  )
  res.json(db.prepare('SELECT * FROM books WHERE id = ?').get(id))
})

// DELETE /api/books/:id
router.delete('/:id', (req: Request, res: Response) => {
  const db = getDb()
  const { id } = req.params
  const existing = db.prepare('SELECT id FROM books WHERE id = ?').get(id)
  if (!existing) {
    res.status(404).json({ error: 'Book not found' })
    return
  }
  db.prepare('DELETE FROM books WHERE id = ?').run(id)
  res.json({ deleted: true, id: Number(id) })
})

export default router
