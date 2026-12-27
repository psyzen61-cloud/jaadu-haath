import { classify, Debounce, OneEuro, lead, type P3 } from './gestures.ts'
import { input, type Actor } from './input.ts'
import { ui } from '../core/store.ts'

interface Track { id: number; x: number; y: number; seen: number; shot: number; filters: OneEuro[]; debounce: Debounce; raw: ReturnType<typeof classify>; target: Float32Array; speed: Float32Array; actor: Actor }

export const video = document.createElement('video')
video.muted = true; video.playsInline = true

let stream: MediaStream | null = null
let worker: Worker | null = null
let tracks: Track[] = []
let busy = false, ids = 0, session = 0

export const stats = { trackMs: 0, delegate: '' }

const explain = (e: unknown) => {
  const n = (e as DOMException)?.name
  if (n === 'NotAllowedError') return 'Camera access is blocked. Allow it for this site in your browser, or play with mouse or touch.'
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No camera found. Mouse and touch still work.'
  if (n === 'NotReadableError') return 'Another app is using the camera. Close it and try again.'
  return 'Hand tracking could not start on this device. Mouse and touch still work.'
}

export async function startCamera() {
  if (ui().camera === 'starting' || ui().camera === 'on') return
  const mine = ++session
  ui().set({ camera: 'starting', cameraError: '' })
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError')
    const tracker = prepareHands(); tracker.catch(() => {})      // both waits run side by side
    const s = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60, min: 15 } },
    })
    if (mine !== session) { s.getTracks().forEach((t) => t.stop()); return }
    stream = s
    s.getVideoTracks()[0].addEventListener('ended', () => { if (stream === s) { stopCamera(); ui().set({ camera: 'failed', cameraError: 'The camera was disconnected.' }) } })
    video.srcObject = s
    await video.play()
    await tracker
    if (mine !== session) return
    ui().set({ camera: 'on' })
    pump(mine)
  } catch (e) {
    if (mine !== session) return
    console.warn('Camera or tracker failed', e)
    stopCamera()
    ui().set({ camera: 'failed', cameraError: explain(e) })
  }
}

export function stopCamera() {
  session++
  stream?.getTracks().forEach((t) => t.stop())
  stream = null; video.srcObject = null
  tracks = []; input.hands = []; busy = false
  ui().set({ camera: 'off', hands: 0 })
}

/**
 * Download and warm up the tracker. Called early, while the title is on screen, so that the camera button feels instant.
 * Safe to call many times; a failure lets the next call try again.
 */
let warming: Promise<void> | null = null
export function prepareHands() {
  return warming ??= new Promise<void>((resolve, reject) => {
    const w = new Worker(new URL('./hand.worker.ts', import.meta.url), { type: 'module' })
    let timer = 0
    const fail = (m: string) => { clearTimeout(timer); w.terminate(); worker = null; warming = null; reject(new Error(m)) }
    const patience = () => { clearTimeout(timer); timer = window.setTimeout(() => fail('Tracker timed out'), 45000) }
    patience()
    w.onerror = (e) => fail(e.message || 'Tracker could not load')
    w.onmessage = ({ data }) => {
      if (data.type === 'progress') { patience(); ui().set({ loading: data.value }) }
      else if (data.type === 'ready') { clearTimeout(timer); worker = w; stats.delegate = data.delegate; ui().set({ loading: 100 }); resolve() }
      else if (data.type === 'error') { busy = false; if (!worker) fail(data.message); else console.warn(data.message) }
      else { busy = false; stats.trackMs = performance.now() - data.time; receive(data.image, data.world, data.time); void send() }
    }
    w.postMessage({
      type: 'init', base: new URL('mediapipe', document.baseURI).href,
      delegate: new URLSearchParams(location.search).get('delegate') === 'cpu' ? 'CPU' : 'GPU',
    })
  })
}

/** One frame in flight at a time, always the newest: a slow tracker drops frames instead of building a queue. */
let lastFrame = -1
async function send() {
  if (busy || !worker || !stream || document.hidden || video.readyState < 2 || video.currentTime === lastFrame) return
  busy = true; lastFrame = video.currentTime
  const mine = session
  try {
    const time = performance.now()
    const w = Math.min(480, video.videoWidth)
    const frame = await createImageBitmap(video, { resizeWidth: w, resizeHeight: Math.round((w * video.videoHeight) / video.videoWidth), resizeQuality: 'low' })
    if (mine !== session || !worker) { frame.close(); busy = false; return }
    worker.postMessage({ type: 'frame', frame, time }, [frame])
  } catch { busy = false }
}
function pump(mine: number) {
  // The camera callback fires the moment a frame lands; the animation loop is a safety net where it does not.
  if ('requestVideoFrameCallback' in video) {
    const onFrame = () => { if (mine !== session) return; void send(); video.requestVideoFrameCallback(onFrame) }
    video.requestVideoFrameCallback(onFrame)
  }
  const step = () => { if (mine !== session) return; void send(); requestAnimationFrame(step) }
  step()
}

function receive(image: P3[][], world: P3[][], shot: number) {
  const now = performance.now()
  if (!stream) return
  const vw = video.videoWidth || 4, vh = video.videoHeight || 3
  // The middle 80% of the camera view covers the whole screen, so edges are reachable without leaving frame.
  const sx = 2 / 0.8, sy = 2 / 0.8
  const free = new Set(tracks)
  image.forEach((l, i) => {
    const cx = (l[0].x + l[9].x) / 2, cy = (l[0].y + l[9].y) / 2
    let best: Track | null = null, d = 0.35
    for (const t of free) { const q = Math.hypot(t.x - cx, (t.y - cy) * vh / vw); if (q < d) { d = q; best = t } }
    if (best) free.delete(best)
    else {
      const id = ++ids
      best = {
        id, x: cx, y: cy, seen: now, shot, raw: 'none', debounce: new Debounce(),
        filters: Array.from({ length: 42 }, () => new OneEuro()), target: new Float32Array(42), speed: new Float32Array(42),
        actor: { id: `hand${id}`, x: 0, y: 0, gesture: 'none', presence: 0, joints: new Float32Array(42) },
      }
      tracks.push(best)
      place(best, l, shot, sx, sy); best.actor.joints!.set(best.target); settle(best)
    }
    best.x = cx; best.y = cy; best.seen = now; best.shot = shot
    place(best, l, shot, sx, sy)
    best.raw = classify(world[i] ?? l, best.debounce.value)
    best.actor.gesture = best.debounce.update(best.raw, now)
  })
  if (image.length) input.lastActivity = now
}

function place(t: Track, l: P3[], now: number, sx: number, sy: number) {
  for (let j = 0; j < 21; j++) {
    t.target[j * 2] = t.filters[j * 2].next((0.5 - l[j].x) * sx, now)       // mirrored
    t.speed[j * 2] = t.filters[j * 2].speed
    t.target[j * 2 + 1] = t.filters[j * 2 + 1].next((0.5 - l[j].y) * sy, now)
    t.speed[j * 2 + 1] = t.filters[j * 2 + 1].speed
  }
}
/** The active point: between thumb and index when pinching, otherwise the middle of the palm. */
function settle(t: Track, ease = 1) {
  const j = t.actor.joints!, pinch = t.actor.gesture === 'pinch'
  const x = pinch ? (j[8] + j[16]) / 2 : (j[0] + j[18] * 2) / 3
  const y = pinch ? (j[9] + j[17]) / 2 : (j[1] + j[19] * 2) / 3
  t.actor.x += (x - t.actor.x) * ease; t.actor.y += (y - t.actor.y) * ease
}

/** Called every rendered frame: the tracker runs near 30 Hz, the picture at 60. */
export function animateHands(dt: number, now: number) {
  const e = 1 - Math.exp(-dt * 60)
  tracks = tracks.filter((t) => now - t.seen < 700)
  for (const t of tracks) {
    const lost = now - t.seen > 260
    if (lost) t.actor.gesture = t.debounce.update('none', now)
    t.actor.presence += ((lost ? 0 : 1) - t.actor.presence) * (1 - Math.exp(-dt * 9))
    const j = t.actor.joints!
    // Follow where the hand is now, not where the camera last saw it.
    const ahead = lost ? 0 : (now - t.shot + 25) / 1000
    for (let i = 0; i < 42; i++) j[i] += (t.target[i] + lead(t.speed[i], ahead) - j[i]) * e
    settle(t, e)
  }
  input.hands = tracks.map((t) => t.actor)
  const n = tracks.filter((t) => now - t.seen < 260).length
  if (n !== ui().hands) ui().set({ hands: n })
}
