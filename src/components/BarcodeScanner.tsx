import { useEffect, useRef, useState } from 'react'
import { acquireCamera, releaseCamera } from '../lib/camera'

interface DetectorLike {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => DetectorLike
  }
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']

/**
 * Scans the whole camera frame. Uses the native BarcodeDetector API where
 * available (Chrome/Android) and falls back to ZXing (lazy-loaded) elsewhere,
 * including iOS Safari. The camera stream is shared (see lib/camera) so iOS
 * doesn't re-ask for permission every time the Scan tab opens.
 */
export function BarcodeScanner({ onDetected }: { onDetected: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [manual, setManual] = useState('')
  const done = useRef(false)

  useEffect(() => {
    let raf = 0
    let stopZxing: (() => void) | undefined
    let cancelled = false
    let acquired = false
    const video = videoRef.current

    const finish = (code: string) => {
      if (done.current) return
      done.current = true
      navigator.vibrate?.(50)
      onDetected(code)
    }

    async function start() {
      if (!video) return
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera not available in this browser. Enter the barcode manually below.')
        return
      }
      try {
        const stream = await acquireCamera()
        acquired = true
        if (cancelled) return
        video.srcObject = stream
        await video.play()
        if (cancelled) return
        if (window.BarcodeDetector) {
          const detector = new window.BarcodeDetector({ formats: FORMATS })
          const tick = async () => {
            if (cancelled || done.current) return
            try {
              const codes = await detector.detect(video)
              if (codes[0]?.rawValue) return finish(codes[0].rawValue)
            } catch {
              /* frame not ready */
            }
            raf = requestAnimationFrame(tick)
          }
          tick()
        } else {
          const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
            import('@zxing/browser'),
            import('@zxing/library'),
          ])
          if (cancelled) return
          const hints = new Map([
            [
              DecodeHintType.POSSIBLE_FORMATS,
              [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128],
            ],
          ])
          const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 100 })
          // Decodes from the element we already feed, so ZXing never opens or stops the camera itself.
          const controls = await reader.decodeFromVideoElement(video, (result) => {
            if (result) finish(result.getText())
          })
          if (cancelled) controls.stop()
          else stopZxing = () => controls.stop()
        }
      } catch (e) {
        if (cancelled) return
        setError(
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access or enter the barcode below.'
            : 'Could not start the camera. Enter the barcode manually below.',
        )
      }
    }
    start()
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      stopZxing?.()
      if (video) {
        video.pause()
        video.srcObject = null
      }
      if (acquired) releaseCamera()
    }
  }, [onDetected])

  // Reveal the feed only once real frames are flowing, so the box never shows
  // the half-initialised, letterboxed video iOS paints for the first moments.
  const reveal = () => {
    const v = videoRef.current
    if (v && v.videoWidth > 0) setReady(true)
  }

  return (
    <div className="stack">
      {!error && (
        <div className="scanner">
          <video
            ref={videoRef}
            className={ready ? 'ready' : ''}
            muted
            playsInline
            onPlaying={reveal}
            onResize={reveal}
            onLoadedData={reveal}
          />
          {!ready && <span className="scanner-hint">Starting camera…</span>}
        </div>
      )}
      {error && <p className="hint warn">{error}</p>}
      <form
        className="row gap"
        onSubmit={(e) => {
          e.preventDefault()
          if (manual.trim()) onDetected(manual.trim())
        }}
      >
        <input
          className="grow"
          inputMode="numeric"
          placeholder="Or type barcode number"
          value={manual}
          onChange={(e) => setManual(e.target.value.replace(/\D/g, ''))}
        />
        <button className="btn" disabled={!manual}>
          Look up
        </button>
      </form>
    </div>
  )
}
