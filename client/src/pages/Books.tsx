import React, { useEffect, useRef, useState } from 'react'
import { Card } from '../components/Card'
import { getBooks, addBook, updateBook, deleteBook } from '../api/books'
import { btnGold } from '../styles/buttons'
import type { Book, BookFormat, BookStatus } from '../types'

// ── Helpers ───────────────────────────────────────────────────────────────────

function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Format an ISO date string as "d MMM yyyy", e.g. "3 Jan 2025". */
function fmtDate(iso: string): string {
  const d = new Date(iso + 'T12:00')
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

// ── Styles ────────────────────────────────────────────────────────────────────

const layoutStyle: React.CSSProperties = {
  maxWidth: 520,
  margin: '0 auto',
  padding: '16px 16px 24px',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-4)',
}

const sectionTitleStyle: React.CSSProperties = {
  fontSize: 'var(--text-sm)',
  fontWeight: 700,
  color: 'var(--color-text-secondary)',
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  margin: '0 0 var(--space-3)',
}

const bookRowStyle: React.CSSProperties = {
  padding: '10px 0',
  borderTop: '1px solid var(--color-border)',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
}

const deleteButtonStyle: React.CSSProperties = {
  border: 0,
  background: 'none',
  color: 'var(--color-text-muted)',
  fontSize: 20,
  padding: '0 4px',
  lineHeight: 1,
  cursor: 'pointer',
}

const outlineButtonStyle: React.CSSProperties = {
  border: '1px solid var(--color-accent)',
  borderRadius: 'var(--radius-full)',
  background: 'none',
  color: 'var(--color-accent-dark)',
  padding: '4px 10px',
  fontSize: 'var(--text-xs)',
  fontWeight: 500,
  cursor: 'pointer',
  fontFamily: 'var(--font-sans)',
}

const formInputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)',
  backgroundColor: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  outline: 'none',
  boxSizing: 'border-box',
  fontFamily: 'var(--font-sans)',
  transition: 'border-color var(--transition-fast)',
}

const chipRowStyle: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  flexWrap: 'wrap',
  margin: '10px 0 4px',
}

const chipBase: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  borderRadius: 'var(--radius-full)',
  padding: '6px 12px',
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
  color: 'var(--color-text-primary)',
  fontFamily: 'var(--font-sans)',
}

const chipSelected: React.CSSProperties = {
  ...chipBase,
  background: 'var(--color-accent-light)',
  borderColor: 'var(--color-accent)',
  color: 'var(--color-accent-dark)',
  fontWeight: 600,
}

const skeletonStyle: React.CSSProperties = {
  height: 60,
  borderRadius: 'var(--radius-md)',
  backgroundColor: 'var(--color-surface-alt)',
  animation: 'pulse 1.5s ease-in-out infinite',
}

const mutedTextStyle: React.CSSProperties = {
  color: 'var(--color-text-muted)',
  fontSize: 'var(--text-sm)',
  margin: '6px 0 2px',
}

// ── Format badge ──────────────────────────────────────────────────────────────

function FormatBadge({ format }: { format: BookFormat }) {
  const style: React.CSSProperties = {
    fontSize: 'var(--text-xs)',
    padding: '2px 8px',
    borderRadius: 'var(--radius-full)',
    backgroundColor: format === 'Audiobook' ? 'var(--color-accent-light)' : 'var(--color-surface-alt)',
    color: format === 'Audiobook' ? 'var(--color-accent-dark)' : 'var(--color-text-secondary)',
    whiteSpace: 'nowrap',
  }
  return <span style={style}>{format}</span>
}

// ── Dropped badge ─────────────────────────────────────────────────────────────

function DroppedBadge() {
  const style: React.CSSProperties = {
    fontSize: 'var(--text-xs)',
    padding: '2px 8px',
    borderRadius: 'var(--radius-full)',
    backgroundColor: 'rgba(180, 87, 60, 0.15)',
    color: 'var(--color-warning)',
    whiteSpace: 'nowrap',
  }
  return <span style={style}>Dropped</span>
}

// ── Currently Reading section ─────────────────────────────────────────────────

interface ReadingSectionProps {
  books: Book[]
  onMarkFinished: (id: number) => void
  onDelete: (id: number) => void
}

function ReadingSection({ books, onMarkFinished, onDelete }: ReadingSectionProps) {
  const sorted = [...books].sort((a, b) => a.sort_order - b.sort_order)

  return (
    <Card>
      <p style={{ ...sectionTitleStyle, paddingTop: 10 }}>Currently Reading</p>
      {sorted.length === 0 ? (
        <p style={mutedTextStyle}>Nothing currently on the go.</p>
      ) : (
        sorted.map((book) => (
          <div key={book.id} style={bookRowStyle}>
            {/* Title row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1, fontWeight: 700, fontSize: 'var(--text-base)', color: 'var(--color-text-primary)' }}>
                {book.title}
              </span>
              <FormatBadge format={book.format} />
            </div>
            {/* Started date */}
            {book.started_at && (
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                Started {fmtDate(book.started_at)}
              </span>
            )}
            {/* Actions */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button style={outlineButtonStyle} onClick={() => onMarkFinished(book.id)}>
                Mark finished
              </button>
              <button
                style={deleteButtonStyle}
                aria-label={`Remove ${book.title}`}
                onClick={() => onDelete(book.id)}
              >
                ×
              </button>
            </div>
          </div>
        ))
      )}
    </Card>
  )
}

// ── Add a book form ───────────────────────────────────────────────────────────

interface AddBookFormProps {
  onAdd: (book: Book) => void
}

function AddBookForm({ onAdd }: AddBookFormProps) {
  const [title, setTitle]       = useState('')
  const [format, setFormat]     = useState<BookFormat>('Book')
  const [status, setStatus]     = useState<BookStatus>('Reading')
  const [finishedOn, setFinishedOn] = useState('')
  const [saving, setSaving]     = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)

  async function handleSubmit() {
    if (!title.trim() || saving) return
    setSaving(true)

    // Build optimistic entry
    const tempId = -Date.now()
    const optimistic: Book = {
      id: tempId,
      title: title.trim(),
      author: null,
      format,
      status,
      started_at: status === 'Reading' ? todayISO() : null,
      finished_at: status === 'Finished' && finishedOn ? finishedOn : null,
      sort_order: 0,
      created_at: new Date().toISOString(),
    }
    onAdd(optimistic)

    // Reset form immediately
    setTitle('')
    setFormat('Book')
    setStatus('Reading')
    setFinishedOn('')
    titleRef.current?.focus()

    try {
      const payload: Parameters<typeof addBook>[0] = {
        title: optimistic.title,
        format: optimistic.format,
        status: optimistic.status,
        started_at: optimistic.started_at ?? undefined,
        finished_at: optimistic.finished_at ?? undefined,
      }
      const saved = await addBook(payload)
      // Swap temp entry for the real one via a custom event-like approach:
      // We pass a "replace" signal by calling onAdd with a special marker.
      // Instead, we surface a replace callback below — see Books component.
      onAdd({ ...saved, id: saved.id })
      // Remove the optimistic entry (parent handles dedup by id)
    } catch {
      // Signal removal of temp entry — parent will handle via negative id check
      onAdd({ ...optimistic, id: tempId, sort_order: -1 /* sentinel for rollback */ })
    } finally {
      setSaving(false)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter') handleSubmit()
  }

  const canSave = title.trim().length > 0

  return (
    <Card>
      <p style={{ ...sectionTitleStyle, paddingTop: 10 }}>Add a Book</p>
      <input
        ref={titleRef}
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Title"
        style={formInputStyle}
        onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }}
        onBlur={(e)  => { e.currentTarget.style.borderColor = 'var(--color-border)' }}
      />

      {/* Format chips */}
      <div style={chipRowStyle}>
        {(['Book', 'Audiobook'] as BookFormat[]).map((f) => (
          <button key={f} style={format === f ? chipSelected : chipBase} onClick={() => setFormat(f)}>
            {f}
          </button>
        ))}
      </div>

      {/* Status chips */}
      <div style={chipRowStyle}>
        {(['Reading', 'Finished'] as BookStatus[]).map((s) => (
          <button key={s} style={status === s ? chipSelected : chipBase} onClick={() => setStatus(s)}>
            {s}
          </button>
        ))}
      </div>

      {/* Finished-on date */}
      {status === 'Finished' && (
        <div style={{ marginTop: 8 }}>
          <label style={{ display: 'block', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginBottom: 6 }}>
            Finished on
          </label>
          <input
            type="date"
            value={finishedOn}
            onChange={(e) => setFinishedOn(e.target.value)}
            style={formInputStyle}
            onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }}
            onBlur={(e)  => { e.currentTarget.style.borderColor = 'var(--color-border)' }}
          />
        </div>
      )}

      <button
        style={{ ...btnGold, opacity: canSave ? 1 : 0.5, cursor: canSave ? 'pointer' : 'not-allowed' }}
        onClick={handleSubmit}
        disabled={!canSave || saving}
      >
        {saving ? 'Adding…' : 'Add'}
      </button>
    </Card>
  )
}

// ── Finished / Dropped section ────────────────────────────────────────────────

interface FinishedSectionProps {
  books: Book[]
  onDelete: (id: number) => void
}

function FinishedSection({ books, onDelete }: FinishedSectionProps) {
  const sorted = [...books].sort((a, b) => {
    // finished_at desc, nulls last, then created_at desc
    if (a.finished_at && b.finished_at) return b.finished_at.localeCompare(a.finished_at)
    if (a.finished_at) return -1
    if (b.finished_at) return 1
    return b.created_at.localeCompare(a.created_at)
  })

  return (
    <Card>
      <p style={{ ...sectionTitleStyle, paddingTop: 10 }}>Finished &amp; Dropped</p>
      {sorted.length === 0 ? (
        <p style={mutedTextStyle}>No finished books yet.</p>
      ) : (
        sorted.map((book) => (
          <div key={book.id} style={bookRowStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1, fontSize: 'var(--text-base)', color: 'var(--color-text-primary)' }}>
                {book.title}
              </span>
              {book.status === 'Dropped' && <DroppedBadge />}
              <FormatBadge format={book.format} />
              {book.finished_at && (
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
                  {fmtDate(book.finished_at)}
                </span>
              )}
              <button
                style={deleteButtonStyle}
                aria-label={`Remove ${book.title}`}
                onClick={() => onDelete(book.id)}
              >
                ×
              </button>
            </div>
          </div>
        ))
      )}
    </Card>
  )
}

// ── Skeleton ──────────────────────────────────────────────────────────────────

function SkeletonSection() {
  return (
    <Card>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 0 4px' }}>
        {[0, 1, 2].map((i) => (
          <div key={i} style={skeletonStyle} />
        ))}
      </div>
    </Card>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function Books() {
  const [books, setBooks]     = useState<Book[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(false)

  useEffect(() => {
    getBooks()
      .then((r) => setBooks(r.books))
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  // Called by AddBookForm — handles both optimistic adds and server responses.
  // Positive ids replace a matching temp entry; negative ids with sort_order -1
  // are rollback sentinels that remove the temp entry.
  function handleAdd(incoming: Book) {
    setBooks((prev) => {
      // Rollback sentinel
      if (incoming.id < 0 && incoming.sort_order === -1) {
        return prev.filter((b) => b.id !== incoming.id)
      }
      // Real server response replacing a temp entry
      if (incoming.id > 0) {
        const hasTemp = prev.some((b) => b.id < 0 && b.title === incoming.title)
        if (hasTemp) {
          return prev.map((b) => (b.id < 0 && b.title === incoming.title ? incoming : b))
        }
        // No temp to replace — just add if not already present
        if (prev.find((b) => b.id === incoming.id)) return prev
        return [...prev, incoming]
      }
      // Optimistic temp entry
      return [...prev, incoming]
    })
  }

  async function handleMarkFinished(id: number) {
    const today = todayISO()
    // Optimistic update
    setBooks((prev) =>
      prev.map((b) => b.id === id ? { ...b, status: 'Finished', finished_at: today } : b)
    )
    try {
      await updateBook(id, { status: 'Finished', finished_at: today })
    } catch {
      // Revert optimistic change
      setBooks((prev) =>
        prev.map((b) => b.id === id ? { ...b, status: 'Reading', finished_at: null } : b)
      )
    }
  }

  async function handleDelete(id: number) {
    // Optimistic removal
    setBooks((prev) => prev.filter((b) => b.id !== id))
    try {
      await deleteBook(id)
    } catch {
      // Restore from server on failure
      getBooks()
        .then((r) => setBooks(r.books))
        .catch(() => {})
    }
  }

  const reading  = books.filter((b) => b.status === 'Reading')
  const done     = books.filter((b) => b.status === 'Finished' || b.status === 'Dropped')

  return (
    <main style={layoutStyle}>
      {loading ? (
        <>
          <SkeletonSection />
          <SkeletonSection />
        </>
      ) : error ? (
        <Card>
          <p style={{ ...mutedTextStyle, padding: '6px 0' }}>
            Server not reachable — start the server and refresh.
          </p>
        </Card>
      ) : (
        <>
          <ReadingSection
            books={reading}
            onMarkFinished={handleMarkFinished}
            onDelete={handleDelete}
          />
          <AddBookForm onAdd={handleAdd} />
          <FinishedSection books={done} onDelete={handleDelete} />
        </>
      )}
    </main>
  )
}

export default Books
