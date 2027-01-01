import React, { useEffect, useRef, useState } from 'react'
import { Card } from './Card'
import { Modal } from './Modal'
import { ServerNotice } from './CardGrid'
import type { CardItem } from './CardGrid'
import { getBooks, addBook, updateBook, deleteBook } from '../api/books'
import { btnGold, btnGoldOutline, cardTitle } from '../styles/buttons'
import type { Book, BookFormat } from '../types'
import { format, parseISO } from 'date-fns'

/** The list area is a fixed height and scrolls, so the card never changes shape as books are added. */
const LIST_HEIGHT = 112

export function useBookLog() {
  const [books, setBooks] = useState<Book[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [adding, setAdding] = useState<BookFormat | null>(null)
  const [editing, setEditing] = useState<Book | null>(null)

  function load() {
    getBooks()
      .then((r) => setBooks(r.books.filter((b) => b.status === 'Finished')))
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }

  useEffect(() => { load() }, [])

  async function handleAdd(title: string, author: string, fmt: BookFormat, finishedAt: string) {
    await addBook({ title, author: author || undefined, format: fmt, status: 'Finished', finished_at: finishedAt || undefined })
    setAdding(null)
    load()
  }

  async function handleEdit(title: string, author: string, fmt: BookFormat, finishedAt: string) {
    if (!editing) return
    await updateBook(editing.id, { title, author, format: fmt, finished_at: finishedAt })
    setEditing(null)
    load()
  }

  async function handleDelete(book: Book) {
    if (!window.confirm(`Remove "${book.title}" from your list?`)) return
    setBooks((prev) => prev.filter((b) => b.id !== book.id))
    await deleteBook(book.id).catch(() => load())
  }

  /** Render this once on the page, outside the card grid. */
  const modal = (
    <>
      <Modal open={adding !== null} onClose={() => setAdding(null)} title={`Add ${adding === 'Audiobook' ? 'audiobook' : 'book'}`}>
        {adding && <BookForm key={adding} format={adding} onSave={handleAdd} onCancel={() => setAdding(null)} />}
      </Modal>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Edit">
        {editing && <BookForm key={editing.id} initial={editing} format={editing.format} onSave={handleEdit} onCancel={() => setEditing(null)} />}
      </Modal>
    </>
  )

  return { books, loading, error, openAdd: setAdding, openEdit: setEditing, handleDelete, modal }
}

export type BookLogState = ReturnType<typeof useBookLog>

export function bookItems(b: BookLogState): CardItem[] {
  if (b.error) return [{ id: 'month:books_error', size: 'full', node: <ServerNotice /> }]
  // The Month page shows this month's finished books only; History has the full lists
  const thisMonth = format(new Date(), 'yyyy-MM')
  return (['Book', 'Audiobook'] as const).map((fmt) => ({
    id: fmt === 'Book' ? 'month:books' : 'month:audiobooks',
    size: 'full',
    node: (
      <ListCard
        label={fmt === 'Book' ? 'Books' : 'Audiobooks'}
        items={b.books.filter((x) => x.format === fmt && (x.finished_at ?? '').startsWith(thisMonth))}
        onAdd={() => b.openAdd(fmt)}
        onEdit={b.openEdit}
        onDelete={b.handleDelete}
      />
    ),
  }))
}

// ── List card ─────────────────────────────────────────────────────────────────

function ListCard({ label, items, onAdd, onEdit, onDelete }: {
  label: string
  items: Book[]
  onAdd: () => void
  onEdit: (book: Book) => void
  onDelete: (book: Book) => void
}) {
  return (
    <Card style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ padding: '10px 0 8px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
        <span style={cardTitle}>{label}</span>
        {items.length > 0 && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>Tap to edit</span>}
      </div>

      <div style={{ maxHeight: LIST_HEIGHT, overflowY: 'auto' }}>
        {items.length === 0 ? (
          <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', margin: '4px 0' }}>
            None logged this month
          </p>
        ) : (
          items.map((book) => (
            <div
              key={book.id}
              role="button"
              tabIndex={0}
              onClick={() => onEdit(book)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onEdit(book) } }}
              style={{ display: 'flex', alignItems: 'flex-start', padding: '6px 0', borderTop: '1px solid var(--color-border)', gap: 6, cursor: 'pointer' }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontSize: 'var(--text-sm)', fontWeight: 600, lineHeight: 1.3,
                  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                }}>
                  {book.title}
                </div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {[book.author, book.finished_at ? format(parseISO(book.finished_at), 'd MMM yyyy') : null].filter(Boolean).join(' · ')}
                </div>
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); onDelete(book) }}
                aria-label={`Remove ${book.title}`}
                style={{ border: 0, background: 'none', color: 'var(--color-text-muted)', fontSize: 18, cursor: 'pointer', padding: '0 2px', lineHeight: 1, flexShrink: 0 }}
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>

      <button onClick={onAdd} style={{ ...btnGold, marginTop: 8 }}>
        + Add
      </button>
    </Card>
  )
}

// ── Add / edit form (inside Modal) ────────────────────────────────────────────

function BookForm({ initial, format: startFormat, onSave, onCancel }: {
  initial?: Book
  format: BookFormat
  onSave: (title: string, author: string, format: BookFormat, finishedAt: string) => Promise<void>
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [author, setAuthor] = useState(initial?.author ?? '')
  const [fmt, setFmt] = useState<BookFormat>(startFormat)
  const [finishedAt, setFinished] = useState(initial?.finished_at ?? new Date().toISOString().slice(0, 10))
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => { titleRef.current?.focus() }, [])

  const canSave = title.trim() !== ''

  async function handleSubmit() {
    if (!canSave || saving) return
    setSaving(true)
    setFailed(false)
    try {
      await onSave(title.trim(), author.trim(), fmt, finishedAt)
    } catch {
      setFailed(true)
      setSaving(false)
    }
  }

  return (
    <>
      <input
        ref={titleRef}
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
        placeholder="Title"
        style={inputStyle}
        onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }}
        onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }}
      />
      <input
        type="text"
        value={author}
        onChange={(e) => setAuthor(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
        placeholder="Author (optional)"
        style={inputStyle}
        onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }}
        onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }}
      />
      {initial && (
        <div style={{ display: 'flex', gap: 8 }}>
          {(['Book', 'Audiobook'] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFmt(f)} style={f === fmt ? chipOn : chipOff}>{f}</button>
          ))}
        </div>
      )}
      <div>
        <label style={{ display: 'block', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', marginBottom: 4 }}>
          Finished on
        </label>
        <input
          type="date"
          value={finishedAt}
          onChange={(e) => setFinished(e.target.value)}
          style={inputStyle}
          onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--color-accent)' }}
          onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--color-border)' }}
        />
      </div>
      {failed && (
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-warning)' }}>
          Couldn't save. Check the server is running and try again.
        </p>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onCancel} style={btnGoldOutline}>Cancel</button>
        <button
          onClick={handleSubmit}
          disabled={!canSave || saving}
          style={{ ...btnGold, opacity: canSave && !saving ? 1 : 0.5, cursor: canSave && !saving ? 'pointer' : 'not-allowed' }}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)',
  backgroundColor: 'var(--color-bg)',
  color: 'var(--color-text-primary)',
  outline: 'none',
  fontFamily: 'var(--font-sans)',
  transition: 'border-color var(--transition-fast)',
}

const chipOff: React.CSSProperties = {
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  borderRadius: 'var(--radius-full)',
  padding: '6px 14px',
  fontSize: 'var(--text-sm)',
  cursor: 'pointer',
  color: 'var(--color-text-primary)',
  fontFamily: 'var(--font-sans)',
}

const chipOn: React.CSSProperties = {
  ...chipOff,
  background: 'var(--color-accent-light)',
  borderColor: 'var(--color-accent)',
  color: 'var(--color-accent-dark)',
  fontWeight: 600,
}
