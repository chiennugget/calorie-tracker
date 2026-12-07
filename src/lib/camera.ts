/**
 * One shared rear-camera stream for the barcode scanner.
 *
 * iOS (especially home-screen web apps) asks for camera permission again on
 * every getUserMedia call. Keeping one stream alive and handing it back when
 * the scanner reopens means the prompt only shows once per app session.
 * The stream is stopped after a short idle period, or as soon as the app is
 * backgrounded, so the camera isn't held longer than needed.
 */

const IDLE_STOP_MS = 60_000

let stream: MediaStream | null = null
let pending: Promise<MediaStream> | null = null
let idleTimer: ReturnType<typeof setTimeout> | undefined
let users = 0

const isLive = (s: MediaStream | null): s is MediaStream =>
  !!s && s.getVideoTracks().some((t) => t.readyState === 'live')

function stopNow() {
  clearTimeout(idleTimer)
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && users === 0) stopNow()
  })
  window.addEventListener('pagehide', stopNow)
}

export async function acquireCamera(): Promise<MediaStream> {
  users++
  clearTimeout(idleTimer)
  if (isLive(stream)) return stream
  pending ??= navigator.mediaDevices
    .getUserMedia({
      audio: false,
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
    })
    .then((s) => {
      stream = s
      return s
    })
    .finally(() => {
      pending = null
    })
  try {
    return await pending
  } catch (e) {
    users = Math.max(0, users - 1)
    throw e
  }
}

export function releaseCamera() {
  users = Math.max(0, users - 1)
  if (users > 0) return
  clearTimeout(idleTimer)
  if (document.visibilityState === 'hidden') return stopNow()
  idleTimer = setTimeout(stopNow, IDLE_STOP_MS)
}
