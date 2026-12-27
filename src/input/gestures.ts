/** Pure gesture maths, so it can be tested without a camera. */
export type Gesture = 'none' | 'pinch' | 'fist' | 'open'
export interface P3 { x: number; y: number; z: number }

const dist = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]] as const // knuckle, middle joint, tip

export function measure(l: P3[]) {
  const wrist = l[0], size = dist(wrist, l[9]) || 1e-6
  // Above 1 the tip is further from the wrist than the middle joint: the finger is straight.
  const reach = FINGERS.map(([, pip, tip]) => dist(l[tip], wrist) / (dist(l[pip], wrist) || 1e-6))
  return {
    curled: reach.filter((r) => r < 1.06).length,
    straight: reach.filter((r) => r > 1.2).length,
    indexCurl: dist(l[8], l[5]) / size,
    pinch: dist(l[4], l[8]) / size,
    thumbOut: dist(l[4], l[5]) / size,
    spread: dist(l[8], l[20]) / size,
  }
}

/** `previous` widens the exit threshold so a held gesture does not flicker. */
export function classify(l: P3[], previous: Gesture = 'none'): Gesture {
  const m = measure(l)
  if (m.curled >= (previous === 'fist' ? 3 : 4) && m.indexCurl < 0.62) return 'fist'
  if (m.pinch < (previous === 'pinch' ? 0.46 : 0.3) && m.indexCurl > 0.38) return 'pinch'
  if (m.straight === 4 && m.pinch > 0.55 && m.thumbOut > 0.35 && m.spread > (previous === 'open' ? 0.4 : 0.5)) return 'open'
  return 'none'
}

/** Accepts a new gesture only after it has held for a moment. */
export class Debounce {
  value: Gesture = 'none'
  private next: Gesture = 'none'
  private since = 0
  private hold: Record<Gesture, number>
  constructor(hold: Record<Gesture, number> = { none: 70, pinch: 30, fist: 60, open: 100 }) { this.hold = hold }
  update(g: Gesture, now: number) {
    if (g !== this.next) { this.next = g; this.since = now }
    if (this.next !== this.value && now - this.since >= this.hold[this.next]) this.value = this.next
    return this.value
  }
}

/** How far to run ahead of the last sample. Slow drift is left alone, so a resting hand stays still. */
export function lead(speed: number, seconds: number) {
  const s = Math.abs(speed)
  return speed * Math.min(seconds, 0.13) * 0.55 * (s / (s + 0.35))
}

/** One Euro filter: steady when the hand is still, quick when it moves. */
export class OneEuro {
  /** Units per second, from the raw samples, so that it does not lag like the smoothed position does. */
  speed = 0
  private x?: number; private raw = 0; private dx = 0; private t = 0
  private min: number; private beta: number
  constructor(min = 2.2, beta = 6) { this.min = min; this.beta = beta }
  next(v: number, now: number) {
    if (this.x === undefined) { this.x = this.raw = v; this.t = now; return v }
    const dt = Math.max((now - this.t) / 1000, 1e-3); this.t = now
    const a = (f: number) => 1 / (1 + 1 / (2 * Math.PI * f * dt))
    this.dx += ((v - this.x) / dt - this.dx) * a(3)
    this.speed += ((v - this.raw) / dt - this.speed) * a(8)
    this.raw = v
    this.x += (v - this.x) * a(this.min + this.beta * Math.abs(this.dx))
    return this.x
  }
}

/** Decides when an open palm may fire. A flicker, or a palm left over from a two-hand stretch, must not. */
export class NovaTrigger {
  private armed = true
  private closed = 0
  /** Returns true on the frame the supernova should go off. `instant` is for clicks and taps. */
  update(g: Gesture, dt: number, stretching: boolean, instant = false) {
    if (stretching) { this.armed = false; this.closed = -0.35; return false }
    if (g === 'open') { this.closed = Math.min(this.closed, 0); const fire = this.armed; this.armed = false; return fire }
    this.closed += dt
    if (instant || g === 'fist' || this.closed > 0.25) this.armed = true
    return false
  }
}
