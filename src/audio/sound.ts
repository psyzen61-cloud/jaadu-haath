import type { ThemeId } from '../core/themes.ts'
import { ui } from '../core/store.ts'

/**
 * Music is a finished track per theme (composed by scripts/music.py), so even a slow device plays it cleanly.
 * Gesture sounds are made live on top, from notes in the key of that track.
 */
interface Score { file: string; loop: number; root: number; notes: number[] }
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
/** Loop length is bars * 4 * 60 / bpm, as in scripts/music.py. */
const score = (file: string, bpm: number, root: number, notes: number[]): Score => ({ file: `${import.meta.env.BASE_URL}music/${file}.mp3`, loop: (64 * 60) / bpm, root: hz(root), notes: notes.map(hz) })
const SCORE: Record<ThemeId, Score> = {
  galaxy: score('galaxy', 88, 45, [57, 61, 64, 66, 69, 73, 76, 78, 81]),
  fire: score('fire', 104, 38, [62, 65, 67, 69, 74, 77, 79, 81, 86]),
  ocean: score('ocean', 72, 41, [53, 57, 60, 62, 65, 69, 72, 74, 77]),
}
/** Seconds of overlap at each end of a file; looping inside it hides the silence that MP3 adds. */
const PAD = 0.25
const files = new Map<ThemeId, Promise<ArrayBuffer>>()
/** Safe to call early: only downloads. */
export function fetchMusic(t: ThemeId) {
  let f = files.get(t)
  if (!f) {
    f = fetch(SCORE[t].file).then((r) => { if (!r.ok) throw new Error(`music ${r.status}`); return r.arrayBuffer() })
    f.catch(() => files.delete(t)); files.set(t, f)
  }
  return f
}
interface Live { hole: number; mass: number; stretch: number; chaos: number; growing: number; x: number; y: number }

class Sound {
  ctx: AudioContext | null = null
  /** Smoothed 0..1 loudness of the mix; the visuals pulse with it. */
  level = 0
  private master!: GainNode; private mix!: GainNode; private music!: GainNode
  private room!: GainNode; private echo!: GainNode
  private filter!: BiquadFilterNode; private tracks = new Map<ThemeId, Promise<GainNode>>()
  private hole!: GainNode; private growl!: OscillatorNode; private growlTone!: BiquadFilterNode; private wind!: BiquadFilterNode
  private charge!: OscillatorNode; private chargeGain!: GainNode
  private strings: OscillatorNode[] = []; private stringGain!: GainNode; private stringTone!: BiquadFilterNode
  private beds!: Record<ThemeId, GainNode>
  private analyser!: AnalyserNode; private bins!: Uint8Array<ArrayBuffer>
  private tap!: MediaStreamAudioDestinationNode; private noise!: AudioBuffer
  private theme: ThemeId = 'galaxy'; private muted = false
  private lastTry = 0; private stopped = 0; private nextCrackle = 0; private lastSet = 0; private rung = -1; private pulled = 0

  /** Call from a click: browsers keep audio silent until then. */
  start() {
    // Without this an iPhone on silent, or one whose camera is open, plays nothing.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
    if (session) try { session.type = 'playback' } catch { /* older Safari */ }
    if (this.ctx) { if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {}); return }
    let c: AudioContext
    try { c = new AudioContext({ latencyHint: 'balanced' }) } catch { return }
    this.ctx = c
    const gain = (v: number, ...to: AudioNode[]) => { const g = c.createGain(); g.gain.value = v; to.forEach((t) => g.connect(t)); return g }
    const filter = (type: BiquadFilterType, f: number, q: number, ...to: AudioNode[]) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; to.forEach((t) => b.connect(t)); return b }
    const osc = (type: OscillatorType, f: number, to: AudioNode | AudioParam, detune = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; o.connect(to as AudioNode); o.start(); return o }
    const pan = (v: number, ...to: AudioNode[]) => { const p = c.createStereoPanner(); p.pan.value = v; to.forEach((t) => p.connect(t)); return p }

    // Master: gentle glue, then a fast limiter so that a supernova never distorts.
    this.master = gain(0, c.destination)
    this.tap = c.createMediaStreamDestination(); this.master.connect(this.tap)
    this.analyser = c.createAnalyser(); this.analyser.fftSize = 512; this.bins = new Uint8Array(this.analyser.frequencyBinCount)
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -5; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.12
    limit.connect(this.master); limit.connect(this.analyser)
    const glue = c.createDynamicsCompressor(); glue.threshold.value = -20; glue.knee.value = 18; glue.ratio.value = 2.2; glue.attack.value = 0.02; glue.release.value = 0.35; glue.connect(limit)
    this.mix = gain(0.9, filter('highpass', 28, 0.7, glue))

    // One noise loop feeds wind, waves, fire and explosions.
    this.noise = c.createBuffer(2, c.sampleRate * 4, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) { const d = this.noise.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 }
    const loop = (to: AudioNode, at = 0) => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.connect(to); s.start(0, at); return s }

    // A large hall whose highs die away first, as in a real room.
    const verb = c.createConvolver(), len = Math.floor(c.sampleRate * 4.2), ir = c.createBuffer(2, len, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let low = 0, env = 1; const fall = Math.exp(-6.2 / len)
      for (let i = 0; i < len; i++) { env *= fall; const open = 0.75 * env * env + 0.05; low += (Math.random() * 2 - 1 - low) * open; d[i] = low * env * Math.min(1, i / 700) }
    }
    verb.buffer = ir; verb.connect(gain(0.75, this.mix)); this.room = gain(1, filter('highpass', 160, 0.5, verb))
    // Ping-pong echo in time with the music.
    const left = c.createDelay(2), right = c.createDelay(2), tone = filter('lowpass', 2600, 0.4, left), back = gain(0.42, tone)
    left.delayTime.value = right.delayTime.value = 0.312
    left.connect(right); right.connect(back); left.connect(pan(-0.75, gain(0.5, this.mix, this.room))); right.connect(pan(0.75, gain(0.5, this.mix, this.room)))
    this.echo = gain(0.5, tone)

    // The music passes through one filter that the hands play with.
    this.music = gain(1, this.mix); this.filter = filter('lowpass', 18000, 0.6, this.music)

    // Black hole: a growl that flutters, with wind falling into it.
    this.hole = gain(0, this.mix, gain(0.25, this.room))
    this.growlTone = filter('lowpass', 130, 5, gain(0.5, this.hole)); this.growl = osc('sawtooth', 41, this.growlTone)
    osc('sine', 41, gain(0.55, this.hole)); osc('sine', 5.5, gain(16, this.growl.detune as unknown as AudioNode))
    this.wind = filter('bandpass', 300, 1.8, gain(0.5, this.hole)); loop(this.wind)
    // Star being born, and strings for stretching.
    this.chargeGain = gain(0, this.mix, this.room); this.charge = osc('triangle', 220, this.chargeGain); osc('sine', 6, gain(9, this.charge.detune as unknown as AudioNode))
    this.stringGain = gain(0, this.mix, gain(0.9, this.room)); this.stringTone = filter('lowpass', 1200, 2, this.stringGain)
    this.strings = [-1, 1, -1, 1].map((side, i) => { const o = osc('sawtooth', 220, gain(0.05, pan(side * 0.6, this.stringTone)), side * 8); osc('sine', 4.6 + i * 0.3, gain(7, o.detune as unknown as AudioNode)); return o })

    // Theme atmospheres, always running and cross-faded.
    this.beds = { galaxy: gain(0, this.mix), fire: gain(0, this.mix), ocean: gain(0, this.mix) }
    loop(filter('bandpass', 5200, 0.8, gain(0.01, this.beds.galaxy)), 0.4)
    loop(filter('lowpass', 210, 0.8, gain(0.2, this.beds.fire)), 1); loop(filter('bandpass', 900, 0.5, gain(0.03, this.beds.fire)), 2)
    ;[[0.083, 480, -0.5, 0.2], [0.061, 760, 0.5, 1.7]].forEach(([rate, f, side, at]) => {   // two sets of waves rolling past each other
      const swell = gain(0.06, pan(side, this.beds.ocean)); osc('sine', rate, gain(0.045, swell.gain as unknown as AudioNode))
      const low = filter('lowpass', f, 0.6, swell); osc('sine', rate, gain(f * 0.55, low.frequency as unknown as AudioNode)); loop(low, at)
    })

    document.addEventListener('visibilitychange', () => { void (document.hidden ? c.suspend() : c.resume()) })
    this.setTheme(this.theme); this.setMuted(this.muted, 1.2)
  }

  get stream() { return this.ctx ? this.tap.stream : null }
  setMuted(m: boolean, ease = 0.08) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, ease) }
  setTheme(t: ThemeId) {
    this.theme = t; if (!this.ctx) return
    const now = this.ctx.currentTime
    for (const k of Object.keys(this.beds) as ThemeId[]) this.beds[k].gain.setTargetAtTime(k === t ? 1 : 0, now, 0.9)
    void this.track(t).catch(() => {})
    for (const [k, g] of this.tracks) void g.then((g) => g.gain.setTargetAtTime(k === this.theme ? 0.5 : 0, this.ctx!.currentTime, 0.35), () => {})
  }
  /** Each track starts once and then keeps looping; changing theme only cross-fades. */
  private track(t: ThemeId) {
    let g = this.tracks.get(t)
    if (!g) {
      const c = this.ctx!
      g = fetchMusic(t).then((b) => c.decodeAudioData(b.slice(0))).then((buffer) => {
        const src = c.createBufferSource(), out = c.createGain(); out.gain.value = 0
        src.buffer = buffer; src.loop = true; src.loopStart = PAD; src.loopEnd = PAD + SCORE[t].loop
        src.connect(out).connect(this.filter); src.start(0, PAD); return out
      })
      g.catch(() => this.tracks.delete(t)); this.tracks.set(t, g)
    }
    return g
  }

  update(l: Live) {
    const c = this.ctx; if (!c) { this.level *= 0.9; return }
    if (c.state !== 'running') {                              // the browser is holding the sound back: keep asking, and tell the person
      this.level *= 0.9
      const now = performance.now(); this.stopped ||= now
      if (now - this.lastTry > 1000) { this.lastTry = now; void c.resume().catch(() => {}); if (now - this.stopped > 1000 && !ui().silent) ui().set({ silent: true }) }
      return
    }
    this.stopped = 0; if (ui().silent) ui().set({ silent: false })
    const t = c.currentTime, s = SCORE[this.theme]

    // Holding a pinch climbs the scale, one note at a time.
    if (l.growing > 0.05) {
      const rung = Math.min(s.notes.length - 1, Math.floor((l.growing - 0.05) * 7))
      if (rung > this.rung) { this.rung = rung; this.bell(s.notes[rung], 0.075, l.x * 0.7, 1.3, t) }
    } else this.rung = -1
    const pull = Math.abs(l.stretch)
    if (this.pulled > 0.3 && pull < 0.12) { this.pulled = 0; [7, 4, 2, 0].forEach((n, i) => this.bell(s.notes[n], 0.09, (i - 1.5) * 0.4, 1.4, t + i * 0.055)) }
    else this.pulled = Math.max(this.pulled * 0.995, pull)

    if (t - this.lastSet > 0.03) {                            // 30 control updates a second are plenty; the audio thread smooths them
      this.lastSet = t
      const set = (p: AudioParam, v: number, k = 0.06) => p.setTargetAtTime(v, t, k)
      set(this.filter.frequency, 18000 * 2 ** (-l.hole * 3.6))      // a black hole swallows the highs, never the tune
      set(this.hole.gain, l.hole * 0.17); set(this.growlTone.frequency, 110 + 260 * l.mass); set(this.wind.frequency, 260 + 1100 * l.mass, 0.2)
      const root = s.root * 2
      set(this.charge.frequency, root * (1 + l.growing * 0.75)); set(this.chargeGain.gain, l.growing > 0 ? 0.035 : 0, 0.05)
      set(this.stringGain.gain, Math.min(1, pull * 1.4) * 0.55, 0.12); set(this.stringTone.frequency, 700 + pull * 2200)
      this.strings.forEach((o, i) => set(o.frequency, root * [1, 1.5, 2, 3][i], 0.09))
      if (this.theme === 'fire' && t > this.nextCrackle) { this.nextCrackle = t + 0.03 + Math.random() ** 2 * 0.35; this.burst(1600 + Math.random() * 4200, 0.05 + Math.random() * 0.12, 0.018 + Math.random() * 0.03, 'bandpass', Math.random() * 1.6 - 0.8) }
      this.analyser.getByteFrequencyData(this.bins)
      let e = 0; for (let i = 1; i < 60; i++) e += this.bins[i]
      const target = this.muted ? 0 : Math.max(0, e / 60 / 255 - 0.26) * 1.6
      this.level += (target - this.level) * (target > this.level ? 0.55 : 0.14)
    }
  }
  /** Two-operator FM bell: bright at the strike, pure as it rings. */
  private bell(f: number, v: number, side: number, len: number, at: number) {
    const c = this.ctx!, o = c.createOscillator(), m = c.createOscillator(), depth = c.createGain(), g = c.createGain(), p = c.createStereoPanner()
    o.frequency.value = f; m.frequency.value = f * 3.01; m.connect(depth).connect(o.frequency)
    depth.gain.setValueAtTime(f * 2.1, at); depth.gain.exponentialRampToValueAtTime(f * 0.02, at + len * 0.35)
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.004); g.gain.exponentialRampToValueAtTime(1e-4, at + len)
    p.pan.value = Math.max(-1, Math.min(1, side))
    o.connect(g).connect(p); p.connect(this.mix); p.connect(this.echo); p.connect(this.room)
    o.start(at); m.start(at); o.stop(at + len); m.stop(at + len); o.onended = () => p.disconnect()
  }
  private burst(freq: number, v: number, len: number, type: BiquadFilterType, side = 0, to?: number) {
    const c = this.ctx!, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner()
    s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); if (to) f.frequency.exponentialRampToValueAtTime(to, t + len)
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(1e-4, t + len); p.pan.value = side
    s.connect(f).connect(g).connect(p); p.connect(this.mix); p.connect(this.room)
    s.onended = () => p.disconnect(); s.start(t, Math.random() * 3); s.stop(t + len)
  }

  starBegin() { if (this.ctx) this.burst(5200, 0.05, 0.25, 'bandpass', 0, 9000) }
  starEnd(mass: number, side: number) {
    if (!this.ctx) return
    const n = SCORE[this.theme].notes, i = Math.max(0, Math.min(4, Math.round((1.35 - mass) * 5))), t = this.ctx.currentTime
    ;[0, 2, 4].forEach((k, j) => this.bell(n[i + k], 0.15 - j * 0.025, side + (j - 1) * 0.25, 3.2, t + j * 0.075))
  }
  nova(power: number) {
    const c = this.ctx; if (!c) return
    const t = c.currentTime, o = c.createOscillator(), g = c.createGain(), v = Math.min(power, 1.4), n = SCORE[this.theme].notes
    // The music ducks out of the way, then swells back in.
    this.music.gain.cancelScheduledValues(t); this.music.gain.setValueAtTime(0.25, t); this.music.gain.setTargetAtTime(1, t + 0.3, 0.45)
    o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.22); o.frequency.exponentialRampToValueAtTime(27, t + 1.8)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.85 * v, t + 0.005); g.gain.exponentialRampToValueAtTime(1e-4, t + 2.4)
    o.connect(g).connect(this.mix); o.start(t); o.stop(t + 2.4); o.onended = () => g.disconnect()
    this.burst(9000, 0.42 * v, 0.09, 'highpass')                                   // crack
    this.burst(5200, 0.4 * v, 3.2, 'lowpass', -0.6, 70); this.burst(4300, 0.4 * v, 2.8, 'lowpass', 0.6, 60)   // blast, wide
    ;[8, 6, 7, 5, 4, 6, 3].forEach((k, i) => this.bell(n[k] * 2, 0.045, (i % 2 ? 1 : -1) * 0.8, 3, t + 0.28 + i * 0.11))   // falling sparks
  }
}
export const sound = new Sound()
