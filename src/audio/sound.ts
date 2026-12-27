import type { ThemeId } from '../core/themes.ts'

/** Everything is synthesised: no samples to load, nothing to license. */
const SCALE: Record<ThemeId, { root: number; chord: number[]; notes: number[]; wave: OscillatorType; cutoff: number }> = {
  galaxy: { root: 110, chord: [1, 1.5, 2.25, 3], notes: [2, 2.25, 2.5, 3, 3.75, 4, 4.5, 5, 6], wave: 'sawtooth', cutoff: 520 },
  fire: { root: 98, chord: [1, 1.5, 1.782, 2.378], notes: [2, 2.378, 2.67, 3, 3.564, 4, 4.757, 5.34, 6], wave: 'sawtooth', cutoff: 680 },
  ocean: { root: 87.3, chord: [1, 1.5, 1.875, 2.5], notes: [2, 2.25, 2.5, 3, 3.75, 4, 4.5, 5, 7.5], wave: 'triangle', cutoff: 900 },
}
interface Live { hole: number; mass: number; stretch: number; chaos: number; growing: number; x: number; y: number }

class Sound {
  ctx: AudioContext | null = null
  /** Smoothed 0..1 loudness of the mix; the visuals pulse with it. */
  level = 0
  private master!: GainNode; private wet!: GainNode; private filter!: BiquadFilterNode
  private pads: OscillatorNode[] = []; private sub!: OscillatorNode; private subGain!: GainNode
  private rumble!: GainNode; private rumbleFilter!: BiquadFilterNode
  private bed!: GainNode; private bedFilter!: BiquadFilterNode
  private charge!: OscillatorNode; private chargeGain!: GainNode
  private analyser!: AnalyserNode; private bins!: Uint8Array<ArrayBuffer>
  private tap!: MediaStreamAudioDestinationNode; private noise!: AudioBuffer
  private theme: ThemeId = 'galaxy'; private muted = false; private nextNote = 0; private nextCrackle = 0

  /** Call from a click: browsers keep audio silent until then. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return }
    let c: AudioContext
    try { c = new AudioContext({ latencyHint: 'interactive' }) } catch { return }
    this.ctx = c
    const gain = (v: number, to: AudioNode) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g }
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; comp.release.value = 0.3
    this.master = c.createGain(); this.master.gain.value = 0
    this.analyser = c.createAnalyser(); this.analyser.fftSize = 512; this.bins = new Uint8Array(this.analyser.frequencyBinCount)
    this.tap = c.createMediaStreamDestination()
    comp.connect(this.analyser); comp.connect(this.master); this.master.connect(c.destination); this.master.connect(this.tap)

    this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate)
    const n = this.noise.getChannelData(0); for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1
    const ir = c.createBuffer(2, c.sampleRate * 3.6, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2) }
    const rev = c.createConvolver(); rev.buffer = ir; rev.connect(gain(0.8, comp))
    this.wet = gain(1, rev)

    this.filter = c.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = 2.5
    const pad = gain(0.05, this.filter); this.filter.connect(comp); this.filter.connect(gain(0.5, this.wet))
    for (let i = 0; i < 8; i++) { const o = c.createOscillator(); o.detune.value = i % 2 ? 7 : -7; o.connect(pad); o.start(); this.pads.push(o) }
    this.sub = c.createOscillator(); this.subGain = gain(0, comp); this.sub.connect(this.subGain); this.sub.start()

    const loop = () => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.start(); return s }
    this.rumbleFilter = c.createBiquadFilter(); this.rumbleFilter.type = 'bandpass'; this.rumbleFilter.Q.value = 1.6
    this.rumble = gain(0, comp); loop().connect(this.rumbleFilter).connect(this.rumble)
    this.bedFilter = c.createBiquadFilter(); this.bedFilter.type = 'lowpass'; this.bedFilter.frequency.value = 400
    this.bed = gain(0, comp); loop().connect(this.bedFilter).connect(this.bed)
    this.charge = c.createOscillator(); this.charge.type = 'triangle'; this.chargeGain = gain(0, this.wet); this.charge.connect(this.chargeGain); this.charge.start()

    this.setTheme(this.theme); this.setMuted(this.muted)
  }

  get stream() { return this.ctx ? this.tap.stream : null }
  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.12) }
  setTheme(t: ThemeId) {
    this.theme = t; if (!this.ctx) return
    const s = SCALE[t], now = this.ctx.currentTime
    this.pads.forEach((o, i) => { o.type = s.wave; o.frequency.setTargetAtTime(s.root * s.chord[i >> 1], now, 0.6) })
    this.bed.gain.setTargetAtTime(t === 'galaxy' ? 0.012 : t === 'fire' ? 0.07 : 0.11, now, 0.8)
  }

  update(l: Live) {
    const c = this.ctx; if (!c) { this.level *= 0.9; return }
    const t = c.currentTime, s = SCALE[this.theme]
    const set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k)
    // Raising a hand opens the filter; stretching bends the whole chord upward.
    set(this.filter.frequency, s.cutoff * Math.pow(2, l.y * 0.9 + Math.max(l.stretch, 0) * 1.3 - l.hole * 1.4))
    for (const o of this.pads) { set(o.detune, (this.pads.indexOf(o) % 2 ? 7 : -7) * (1 + l.chaos * 3) + l.stretch * 260 - l.hole * 220, 0.12) }
    set(this.sub.frequency, 58 - 24 * l.mass); set(this.subGain.gain, l.hole * 0.5)
    set(this.rumbleFilter.frequency, 160 + 900 * l.mass); set(this.rumble.gain, l.hole * 0.16)
    set(this.charge.frequency, s.root * 2 * (1 + l.growing * 1.0)); set(this.chargeGain.gain, l.growing > 0 ? 0.05 : 0, 0.05)
    if (this.theme === 'ocean') set(this.bedFilter.frequency, 560 + 300 * Math.sin(t * 0.7) + 160 * Math.sin(t * 0.31), 0.3)
    else set(this.bedFilter.frequency, this.theme === 'fire' ? 300 : 900, 0.3)

    if (t > this.nextNote) {
      this.nextNote = t + (0.35 + Math.random() * 1.5) * (this.theme === 'fire' ? 0.7 : 1)
      if (l.hole < 0.3) this.bell(s.root * s.notes[(Math.random() * s.notes.length) | 0], 0.035, Math.random() * 1.4 - 0.7, 1.6)
    }
    if (this.theme === 'fire' && t > this.nextCrackle) { this.nextCrackle = t + Math.random() * 0.16; this.burst(1800 + Math.random() * 4000, 0.02 + Math.random() * 0.05, 0.03, 'bandpass') }

    this.analyser.getByteFrequencyData(this.bins)
    let e = 0; for (let i = 1; i < 60; i++) e += this.bins[i]
    const target = this.muted ? 0 : Math.max(0, e / 60 / 255 - 0.22) * 1.5
    this.level += (target - this.level) * (target > this.level ? 0.35 : 0.07)
  }

  private bell(f: number, v: number, pan: number, len: number) {
    const c = this.ctx!, t = c.currentTime, p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(this.wet)
    ;[[1, 1], [2.756, 0.32], [5.404, 0.12]].forEach(([r, a]) => {
      const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f * r
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v * a, t + 0.006); g.gain.exponentialRampToValueAtTime(1e-4, t + len / Math.sqrt(r))
      o.connect(g).connect(p); o.start(t); o.stop(t + len)
      if (r === 1) o.onended = () => p.disconnect()
    })
  }
  private burst(freq: number, v: number, len: number, type: BiquadFilterType, to?: number) {
    const c = this.ctx!, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    s.buffer = this.noise; f.type = type; f.frequency.setValueAtTime(freq, t); if (to) f.frequency.exponentialRampToValueAtTime(to, t + len)
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(1e-4, t + len)
    s.connect(f).connect(g); g.connect(this.wet); g.connect(this.filter)
    s.onended = () => g.disconnect(); s.start(t, Math.random() * 2); s.stop(t + len)
  }

  starBegin() { if (this.ctx) this.bell(SCALE[this.theme].root * 4, 0.05, 0, 0.8) }
  starEnd(mass: number, pan: number) {
    if (!this.ctx) return
    const s = SCALE[this.theme], i = Math.max(0, Math.round((1.35 - mass) * 5))
    ;[0, 2, 4].forEach((k, j) => setTimeout(() => this.bell(s.root * s.notes[Math.min(s.notes.length - 1, i + k)] * 1.0, 0.12 - j * 0.025, pan, 2.6), j * 85))
  }
  nova(power: number) {
    if (!this.ctx) return
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain()
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(26, t + 1.1)
    g.gain.setValueAtTime(0.9 * Math.min(power, 1.3), t); g.gain.exponentialRampToValueAtTime(1e-4, t + 1.8)
    o.connect(g).connect(this.master); g.connect(this.analyser); o.start(t); o.stop(t + 1.8)
    this.burst(6500, 0.4 * power, 2.4, 'lowpass', 90)
  }
}
export const sound = new Sound()
