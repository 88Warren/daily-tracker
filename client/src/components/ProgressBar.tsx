interface ProgressBarProps {
  value: number          // current value
  max: number            // target value
  direction?: 'above' | 'below'  // above = more is better, below = less is better
  markers?: Array<{ value: number; label: string }>  // e.g. quarterly milestones
  height?: number
  showLabel?: boolean
  /** Print each marker's number underneath its tick. */
  showMarkerValues?: boolean
}

export function ProgressBar({
  value,
  max,
  direction = 'above',
  markers = [],
  height = 8,
  showLabel = false,
  showMarkerValues = false,
}: ProgressBarProps) {
  const pct = Math.min((value / max) * 100, 100)

  const getColor = () => {
    if (direction === 'below') {
      if (pct >= 100) return 'var(--color-danger)'
      if (pct >= 75) return 'var(--color-warning)'
      return 'var(--color-on-track)'
    } else {
      if (pct >= 100) return 'var(--color-on-track)'
      return 'var(--color-accent)'
    }
  }

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      {/* Track */}
      <div
        style={{
          position: 'relative',
          height,
          backgroundColor: 'var(--color-border)',
          borderRadius: 'var(--radius-full)',
          overflow: 'visible',
        }}
      >
        {/* Fill */}
        <div
          style={{
            height: '100%',
            width: `${pct}%`,
            backgroundColor: getColor(),
            borderRadius: 'var(--radius-full)',
            transition: 'width var(--transition-base)',
            overflow: 'hidden',
          }}
        />

        {/* Start marker */}
        {showMarkerValues && (
          <div
            style={{
              position: 'absolute',
              top: -2,
              left: 0,
              width: 2,
              height: height + 4,
              backgroundColor: 'var(--color-text-muted)',
              borderRadius: 'var(--radius-full)',
            }}
          />
        )}

        {/* Quarter markers */}
        {markers.map((m) => {
          const markerPct = Math.min((m.value / max) * 100, 100)
          return (
            <div
              key={m.label}
              title={`${m.label}: ${m.value}`}
              style={{
                position: 'absolute',
                top: -2,
                left: `${markerPct}%`,
                width: 2,
                height: height + 4,
                backgroundColor: 'var(--color-text-muted)',
                borderRadius: 'var(--radius-full)',
                transform: 'translateX(-50%)',
              }}
            />
          )
        })}
      </div>

      {showMarkerValues && (
        <div style={{ position: 'relative', height: 18, marginTop: 8 }}>
          <span
            style={{
              position: 'absolute',
              left: 0,
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-muted)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            0
          </span>
          {markers.map((m) => {
            const markerPct = Math.min((m.value / max) * 100, 100)
            // Keep the first and last numbers inside the card instead of hanging off the edges
            const shift = markerPct > 90 ? '-100%' : markerPct < 10 ? '0' : '-50%'
            return (
              <span
                key={m.label}
                style={{
                  position: 'absolute',
                  left: `${markerPct}%`,
                  transform: `translateX(${shift})`,
                  fontSize: 'var(--text-xs)',
                  color: 'var(--color-text-muted)',
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap',
                }}
              >
                {m.value}
              </span>
            )
          })}
        </div>
      )}

      {showLabel && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginTop: 'var(--space-1)',
            fontSize: 'var(--text-xs)',
            color: 'var(--color-text-muted)',
          }}
        >
          <span>{value.toFixed(1)}</span>
          <span>{max}</span>
        </div>
      )}
    </div>
  )
}
