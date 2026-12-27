/** Decides how much to draw. It starts within a pixel budget, then steps down only if frames are really late. */
const coarse = matchMedia('(pointer: coarse)').matches
export const FLOOR = 25600
const KEY = 'jaadu-quality'

/** Sharpness on arrival: never more pixels than a laptop GPU fills comfortably at 60 fps. */
export function baseDpr(w: number, h: number) {
  const budget = coarse ? 1.7e6 : 3.2e6
  return Math.min(devicePixelRatio || 1, 2, Math.max(0.75, Math.sqrt(budget / Math.max(1, w * h))))
}

/** 65,536 particles on desktop, 25,600 on phones and small machines. `?q=160` or `?q=320` overrides it. */
export function gridSize() {
  const q = Number(new URLSearchParams(location.search).get('q'))
  if (q >= 160 && q <= 512) return Math.round(q)
  return coarse || (navigator.hardwareConcurrency || 8) <= 4 ? 160 : 256
}

/** [sharpness, share of particles]. Step 1 only removes the interface blur, which is costly over a moving picture. */
const STEPS: [number, number][] = [[1, 1], [1, 1], [0.84, 1], [0.7, 1], [0.7, 0.6], [0.58, 0.4]]

export class Governor {
  step = 0
  private sum = 0; private n = 0; private skip = 40; private first = 0; private locked = false
  constructor() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null')
      if (s && Date.now() - s.at < 7 * 864e5) this.step = Math.max(0, Math.min(STEPS.length - 1, s.step))
    } catch { /* storage is optional */ }
  }
  get sharpness() { return STEPS[this.step][0] }
  get share() { return STEPS[this.step][1] }
  /** Feed every frame. Returns true when the step changed. */
  tick(delta: number) {
    if (this.locked || delta > 1) return false
    if (this.skip > 0) { this.skip--; return false }           // ignore frames right after a change
    this.sum += delta
    if (++this.n < 40) return false
    const avg = this.sum / this.n; this.sum = 0; this.n = 0
    if (avg < 1 / 53) return false
    if (!this.first) this.first = avg
    if (this.step < STEPS.length - 1) { this.step++; this.skip = 12; this.save(); return true }
    this.locked = true
    // Nothing helped: the screen or battery saver is capping the rate, so give the quality back.
    if (avg > this.first * 0.93 && avg < 1 / 22) { this.step = 1; this.save(); return true }
    return false
  }
  private save() { try { localStorage.setItem(KEY, JSON.stringify({ step: this.step, at: Date.now() })) } catch { /* optional */ } }
}
