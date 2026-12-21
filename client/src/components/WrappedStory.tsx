import React, { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Section, Theme } from '../utils/yearReview'

const BACKGROUNDS: Record<Theme, string> = {
  gold: 'linear-gradient(160deg, #3a2c0f 0%, #8a6a1f 60%, #c9a24a 100%)',
  teal: 'linear-gradient(160deg, #04222a 0%, #0b5560 60%, #1fa3a8 100%)',
  plum: 'linear-gradient(160deg, #24122f 0%, #5a2a73 60%, #a15bb5 100%)',
  ember: 'linear-gradient(160deg, #1d0a05 0%, #7a2a0c 60%, #e0682a 100%)',
  forest: 'linear-gradient(160deg, #07220f 0%, #1c5a2c 60%, #4fae6a 100%)',
  ink: 'linear-gradient(160deg, #101114 0%, #2a2d36 60%, #5b6070 100%)',
  blue: 'linear-gradient(160deg, #081b3d 0%, #1e4aa0 60%, #4f8fe0 100%)',
}

type Slide =
  | { kind: 'intro' }
  | { kind: 'section'; section: Section }
  | { kind: 'outro' }

/**
 * Your year as a story: full-screen slides to tap through, like Spotify Wrapped.
 * Tap the right side for the next one, the left side to go back. Arrow keys and Escape work too.
 */
export function WrappedStory({ year, sections, partial, onClose }: {
  year: number
  sections: Section[]
  /** The year is not over yet. */
  partial: boolean
  onClose: () => void
}) {
  const slides: Slide[] = [{ kind: 'intro' }, ...sections.map((section) => ({ kind: 'section' as const, section })), { kind: 'outro' }]
  const [index, setIndex] = useState(0)
  const last = slides.length - 1

  const next = useCallback(() => setIndex((i) => Math.min(i + 1, last)), [last])
  const back = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight' || e.key === ' ') next()
      else if (e.key === 'ArrowLeft') back()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [next, back, onClose])

  const slide = slides[index]
  const theme: Theme = slide.kind === 'section' ? slide.section.theme : 'gold'

  return createPortal(
    <div
      role="dialog"
      aria-label={`Your ${year} in review`}
      style={{
        position: 'fixed', inset: 0, zIndex: 300, background: BACKGROUNDS[theme], color: '#fff',
        display: 'flex', flexDirection: 'column', fontFamily: 'var(--font-sans)', transition: 'background 300ms',
      }}
    >
      {/* Progress */}
      <div style={{ display: 'flex', gap: 4, padding: 'calc(12px + env(safe-area-inset-top, 0px)) 12px 0' }}>
        {slides.map((_, i) => (
          <div key={i} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: i <= index ? '#fff' : 'rgba(255,255,255,0.3)' }} />
        ))}
      </div>
      <button
        onClick={onClose}
        aria-label="Close"
        style={{ position: 'absolute', top: 'calc(22px + env(safe-area-inset-top, 0px))', right: 12, zIndex: 2, border: 0, background: 'rgba(0,0,0,0.25)', color: '#fff', width: 36, height: 36, borderRadius: '50%', fontSize: 22, lineHeight: 1, cursor: 'pointer' }}
      >
        ×
      </button>

      {/* Tap zones */}
      <div style={{ position: 'absolute', inset: 0, display: 'flex', zIndex: 1, top: 60 }}>
        <button onClick={back} aria-label="Previous" style={tapZone('30%')} />
        <button onClick={index === last ? onClose : next} aria-label={index === last ? 'Close' : 'Next'} style={tapZone('70%')} />
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '24px 28px', maxWidth: 520, width: '100%', boxSizing: 'border-box', margin: '0 auto', overflow: 'hidden' }}>
        {slide.kind === 'intro' && (
          <>
            <div style={{ fontSize: 'var(--text-base)', opacity: 0.85, letterSpacing: '0.08em', textTransform: 'uppercase' }}>Your year in review</div>
            <div style={{ fontSize: 96, fontWeight: 800, lineHeight: 1, margin: '8px 0 16px' }}>{year}</div>
            <div style={{ fontSize: 'var(--text-lg, 1.125rem)', opacity: 0.9 }}>
              {sections.length > 0 ? `${sections.length} things from the year${partial ? ' so far' : ''}. Tap to begin.` : 'Nothing logged for this year yet.'}
            </div>
          </>
        )}

        {slide.kind === 'section' && (
          <>
            <div style={{ fontSize: 'var(--text-base)', opacity: 0.85, letterSpacing: '0.08em', textTransform: 'uppercase' }}>{slide.section.title}</div>
            {slide.section.headline.value && (
              <div style={{ fontSize: 'clamp(48px, 16vw, 84px)', fontWeight: 800, lineHeight: 1.05, margin: '10px 0 4px', overflowWrap: 'anywhere' }}>
                {slide.section.headline.value}
              </div>
            )}
            <div style={{ fontSize: 'var(--text-lg, 1.125rem)', opacity: 0.9, marginBottom: 22 }}>{slide.section.headline.label}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' }}>
              {slide.section.rows.slice(0, 9).map((r, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 'var(--text-base)', borderTop: '1px solid rgba(255,255,255,0.22)', paddingTop: 8 }}>
                  <span style={{ opacity: 0.8 }}>{r.label}</span>
                  <span style={{ fontWeight: 600, textAlign: 'right', overflowWrap: 'anywhere' }}>
                    {r.value}
                    {r.note && <span style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 400, opacity: 0.8 }}>{r.note}</span>}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}

        {slide.kind === 'outro' && (
          <>
            <div style={{ fontSize: 56, fontWeight: 800, lineHeight: 1.05, marginBottom: 12 }}>
              {partial ? `That's ${year} so far.` : `That's ${year}.`}
            </div>
            <div style={{ fontSize: 'var(--text-lg, 1.125rem)', opacity: 0.9 }}>
              {partial ? 'Keep logging and come back to see how it ends.' : 'Here is to the next one.'}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

const tapZone = (width: string): React.CSSProperties => ({
  width, height: '100%', border: 0, background: 'transparent', cursor: 'pointer', padding: 0, WebkitTapHighlightColor: 'transparent',
})
