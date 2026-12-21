import React, { useEffect, useRef, useState } from 'react'
import { Modal } from './Modal'
import { lookupBarcode } from '../api/barcode'
import { btnGold, btnGoldOutline } from '../styles/buttons'
import type { ScannedProduct } from '../types'

// The browser's built-in barcode reader (Chrome on Android). Not in TypeScript's DOM types yet.
interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorLike { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats: string[] }) => BarcodeDetectorLike
  }
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e']

/** What the caller gets back: a product, or just the barcode when it has to be typed in by hand. */
export interface ScanResult {
  barcode: string
  /** False when no values were found, so the caller should ask for them and remember them. */
  found: boolean
  product: ScannedProduct | null
}

/**
 * Scan a barcode with the camera, or type the number, then look the product up.
 * Products you have saved come first, then Open Food Facts.
 */
export function BarcodeScan({ open, onClose, onResult }: {
  open: boolean
  onClose: () => void
  onResult: (r: ScanResult) => void
}) {
  return (
    <Modal open={open} onClose={onClose} title="Scan a barcode">
      {open && <ScanBody onClose={onClose} onResult={onResult} />}
    </Modal>
  )
}

type Phase =
  | { kind: 'scanning' }
  | { kind: 'looking'; code: string }
  | { kind: 'missing'; code: string; reason: 'unknown' | 'no-data' | 'offline'; product: ScannedProduct | null }

function ScanBody({ onClose, onResult }: { onClose: () => void; onResult: (r: ScanResult) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'scanning' })
  const [camera, setCamera] = useState<'starting' | 'on' | 'unavailable'>('starting')
  const [typed, setTyped] = useState('')
  const handled = useRef(false)

  async function handleCode(code: string) {
    if (handled.current) return
    handled.current = true
    setPhase({ kind: 'looking', code })
    try {
      const r = await lookupBarcode(code)
      if (!r.found) {
        setPhase({ kind: 'missing', code, reason: 'unknown', product: null })
      } else if (r.product.kcal_per_100g === null || r.product.protein_per_100g === null) {
        setPhase({ kind: 'missing', code, reason: 'no-data', product: r.product })
      } else {
        onResult({ barcode: code, found: true, product: r.product })
        onClose()
      }
    } catch {
      setPhase({ kind: 'missing', code, reason: 'offline', product: null })
    }
  }

  // Camera and reader run only while this is mounted, so closing the window turns the camera off
  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: number | undefined
    let cancelled = false

    async function start() {
      if (!window.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
        setCamera('unavailable')
        return
      }
      try {
        const detector = new window.BarcodeDetector({ formats: FORMATS })
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play()
        setCamera('on')
        timer = window.setInterval(async () => {
          if (handled.current || video.readyState < 2) return
          try {
            const found = await detector.detect(video)
            if (found.length > 0) handleCode(found[0].rawValue)
          } catch { /* a frame that cannot be read is skipped */ }
        }, 250)
      } catch {
        if (!cancelled) setCamera('unavailable')
      }
    }
    start()

    return () => {
      cancelled = true
      if (timer !== undefined) window.clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function retry() {
    handled.current = false
    setTyped('')
    setPhase({ kind: 'scanning' })
  }

  const digits = typed.replace(/\s/g, '')
  const validTyped = /^\d{8,14}$/.test(digits)

  // The video stays mounted in every phase so "Scan again" can carry on with the same camera
  const showVideo = phase.kind === 'scanning' && camera !== 'unavailable'
  const video = (
    <div style={{ position: 'relative', borderRadius: 'var(--radius-md)', overflow: 'hidden', backgroundColor: '#000', display: showVideo ? 'block' : 'none' }}>
      <video ref={videoRef} playsInline muted style={{ width: '100%', display: 'block', maxHeight: 260, objectFit: 'cover' }} />
      {camera === 'on' && (
        <div style={{ position: 'absolute', left: '10%', right: '10%', top: '50%', height: 2, backgroundColor: 'rgba(255,255,255,0.8)' }} />
      )}
    </div>
  )

  if (phase.kind === 'looking') {
    return <>{video}<p style={mutedStyle}>Looking up {phase.code}…</p></>
  }

  if (phase.kind === 'missing') {
    const message = phase.reason === 'offline'
      ? 'Could not reach the product database. You can enter the details by hand, and they will be remembered for this barcode.'
      : phase.reason === 'no-data'
        ? `${phase.product?.name ?? 'This product'} was found but has no calories or protein listed. Enter them by hand and they will be remembered for this barcode.`
        : 'This barcode is not in the product database. Enter the details by hand and they will be remembered for this barcode.'
    return (
      <>
        {video}
        <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>{message}</p>
        <p style={{ ...mutedStyle, margin: 0 }}>Barcode {phase.code}</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button onClick={retry} style={btnGoldOutline}>Scan again</button>
          <button
            onClick={() => { onResult({ barcode: phase.code, found: false, product: phase.product }); onClose() }}
            style={btnGold}
          >
            Enter by hand
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      {video}
      {camera === 'starting' && <p style={mutedStyle}>Starting the camera…</p>}
      {camera === 'on' && <p style={mutedStyle}>Hold the barcode steady inside the camera view.</p>}
      {camera === 'unavailable' && (
        <p style={mutedStyle}>
          The camera is not available here, or this browser cannot read barcodes. Type the number printed under the barcode instead.
        </p>
      )}

      <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
        Or type the barcode number
        <input
          type="text"
          inputMode="numeric"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && validTyped && handleCode(digits)}
          placeholder="e.g. 5000169000000"
          style={inputStyle}
        />
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onClose} style={btnGoldOutline}>Cancel</button>
        <button onClick={() => handleCode(digits)} disabled={!validTyped} style={{ ...btnGold, opacity: validTyped ? 1 : 0.5, cursor: validTyped ? 'pointer' : 'not-allowed' }}>
          Look up
        </button>
      </div>
    </>
  )
}

const mutedStyle: React.CSSProperties = { color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', margin: 0 }

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)',
  fontSize: 'var(--text-base)', backgroundColor: 'var(--color-bg)', color: 'var(--color-text-primary)', outline: 'none',
  boxSizing: 'border-box', fontFamily: 'var(--font-sans)',
}
