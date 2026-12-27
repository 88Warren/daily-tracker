import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { CSSProperties, ReactNode } from 'react'
import {
  DndContext, closestCenter, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import {
  SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useLayout } from './LayoutContext'
import type { LayoutPage } from '../api/layout'

export interface CardItem {
  /** Stable id, e.g. "day:water" or "custom:4". Saved in the layout. */
  id: string
  /** half = one column, full = both columns. Defaults to half. */
  size?: 'half' | 'full'
  node: ReactNode
}

const gridStyle: CSSProperties = {
  display: 'grid',
  // minmax(0, 1fr): a card's content can never widen its column (a plain 1fr grows to fit,
  // which made the Today page wider than a phone screen and pushed the bottom nav off the edge)
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: 'var(--space-4)',
}

/**
 * A two-column grid of cards that remembers its order and can be rearranged.
 * Hidden cards (chosen in Settings) are left out. Dragging only works in
 * rearrange mode, so taps on +/− buttons can never move a card by accident.
 */
export function CardGrid({ page, items, loading = false, equalHeight = false }: {
  page: LayoutPage
  items: CardItem[]
  loading?: boolean
  /** Make every row as tall as the tallest card, so all cards are the same size. */
  equalHeight?: boolean
}) {
  const { ready, orders, hidden, setOrder } = useLayout()
  const [editing, setEditing] = useState(false)

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Hold briefly before dragging so normal scrolling still works on touch screens
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const saved = orders[page]
  const rank = (id: string) => {
    const i = saved.indexOf(id)
    return i === -1 ? Number.MAX_SAFE_INTEGER : i
  }
  const visible = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !hidden.has(item.id))
    .sort((a, b) => rank(a.item.id) - rank(b.item.id) || a.index - b.index)
    .map(({ item }) => item)
  const visibleIds = visible.map((i) => i.id)

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const from = visibleIds.indexOf(String(active.id))
    const to = visibleIds.indexOf(String(over.id))
    if (from === -1 || to === -1) return

    const moved = arrayMove(visibleIds, from, to)
    // Keep hidden cards where they were so they come back in the same place
    const everyId = Array.from(new Set([...saved, ...items.map((i) => i.id)]))
    const visibleSet = new Set(visibleIds)
    const queue = [...moved]
    setOrder(page, everyId.map((id) => (visibleSet.has(id) ? queue.shift() as string : id)))
  }

  if (!ready || loading) return <SkeletonGrid />
  if (visible.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 16px', color: 'var(--color-text-secondary)' }}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--color-text-primary)', marginBottom: 6 }}>
          Nothing to track here yet
        </div>
        <p style={{ fontSize: 'var(--text-sm)', margin: '0 0 var(--space-4)' }}>
          Add a goal of your own in Settings and it will show up here.
        </p>
        <Link
          to="/settings"
          style={{ color: 'var(--color-accent-dark)', fontWeight: 600, fontSize: 'var(--text-sm)', textDecoration: 'none' }}
        >
          Go to Settings →
        </Link>
      </div>
    )
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '-12px 0 12px', minHeight: 28 }}>
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
          {editing ? 'Press and hold a card, then drag it' : ''}
        </span>
        {items.length > 1 && (
          <button
            onClick={() => setEditing((e) => !e)}
            style={{
              border: 0,
              background: 'none',
              padding: '4px 0 4px 12px',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
              color: 'var(--color-accent-dark)',
              cursor: 'pointer',
              fontFamily: 'var(--font-sans)',
            }}
          >
            {editing ? 'Done' : 'Rearrange'}
          </button>
        )}
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={visibleIds} strategy={rectSortingStrategy}>
          <div style={equalHeight ? { ...gridStyle, gridAutoRows: '1fr' } : gridStyle}>
            {visible.map((item) => (
              <SortableCard key={item.id} item={item} editing={editing} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  )
}

function SortableCard({ item, editing }: { item: CardItem; editing: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: !editing,
  })

  const style: CSSProperties = {
    gridColumn: item.size === 'full' ? 'span 2' : 'span 1',
    display: 'grid', // lets the card inside stretch to the full height of its row
    minWidth: 0,
    position: 'relative',
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 10 : undefined,
    opacity: isDragging ? 0.85 : 1,
    ...(editing
      ? {
          cursor: isDragging ? 'grabbing' : 'grab',
          outline: '2px dashed var(--color-accent)',
          outlineOffset: 2,
          borderRadius: 'var(--radius-xl)',
        }
      : {}),
  }

  return (
    <div ref={setNodeRef} style={style} {...(editing ? attributes : {})} {...(editing ? listeners : {})}>
      {/* While rearranging, the card is look-only so its buttons can't be pressed by mistake */}
      <div style={{ display: 'grid', minWidth: 0, pointerEvents: editing ? 'none' : undefined }}>{item.node}</div>
    </div>
  )
}

export function ServerNotice() {
  return (
    <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-muted)', margin: 0 }}>
      Server not reachable — start the server and refresh.
    </p>
  )
}

function SkeletonGrid() {
  return (
    <div style={gridStyle}>
      {[0, 1, 2, 3].map((i) => (
        <div
          key={i}
          style={{
            height: 150,
            backgroundColor: 'var(--color-surface)',
            borderRadius: 'var(--radius-xl)',
            border: '1px solid var(--color-border)',
            animation: 'pulse 1.5s ease-in-out infinite',
          }}
        />
      ))}
    </div>
  )
}
