import type { ThemeId } from '../core/themes.ts'

/** Everything is synthesised live: no samples to download, nothing to license. */
interface Score { bpm: number; chords: number[][]; notes: number[]; wave: OscillatorType; cutoff: number; density: number }
// Chords and melody as MIDI notes. Each theme is a slow four-chord loop with a pentatonic melody that fits all of it.
const SCORE: Record<ThemeId, Score> = {
  galaxy: { bpm: 72, wave: 'sawtooth', cutoff: 620, density: 0.36, chords: [[45, 52, 59, 61], [42, 52, 57, 61], [38, 54, 57, 64], [40, 52, 56, 59]], notes: [69, 71, 73, 76, 78, 81, 83, 85, 88] },
  fire: { bpm: 88, wave: 'sawtooth', cutoff: 760, density: 0.42, chords: [[38, 50, 57, 65], [34, 53, 58, 62], [41, 53, 57, 60], [36, 55, 60, 64]], notes: [62, 65, 67, 69, 72, 74, 77, 79, 81] },
  ocean: { bpm: 60, wave: 'triangle', cutoff: 1100, density: 0.32, chords: [[41, 48, 57, 64], [45, 52, 55, 60], [38, 53, 57, 60], [46, 53, 57, 62]], notes: [65, 67, 69, 72, 74, 77, 79, 81, 84] },
}
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
interface Live { hole: number; mass: number; stretch: number; chaos: number; growing: number; x: number; y: number }

class Sound {
  ctx: AudioContext | null = null
  /** Smoothed 0..1 loudness of the mix; the visuals pulse with it. */
  level = 0
  private master!: GainNode; private mix!: GainNode; private music!: GainNode
  private room!: GainNode; private echo!: GainNode
  private filter!: BiquadFilterNode; private bend!: ConstantSourceNode; private pads: OscillatorNode[] = []; private roots: OscillatorNode[] = []
  private hole!: GainNode; private growl!: OscillatorNode; private growlTone!: BiquadFilterNode; private wind!: BiquadFilterNode
  private charge!: OscillatorNode; private chargeGain!: GainNode
  private strings: OscillatorNode[] = []; private stringGain!: GainNode; private stringTone!: BiquadFilterNode
  private beds!: Record<ThemeId, GainNode>
  private analyser!: AnalyserNode; private bins!: Uint8Array<ArrayBuffer>
  private tap!: MediaStreamAudioDestinationNode; private noise!: AudioBuffer
  private theme: ThemeId = 'galaxy'; private muted = false
  private beat = 0; private nextBeat = 0; private nextCrackle = 0; private lastSet = 0; private rung = -1; private pulled = 0

  /** Call from a click: browsers keep audio silent until then. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return }
    let c: AudioContext
    try { c = new AudioContext({ latencyHint: 'interactive' }) } catch { return }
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

    // Pad: four voices, each a wide detuned pair, over a sine root.
    this.music = gain(1, this.mix)
    this.filter = filter('lowpass', 600, 1.1, this.music, gain(0.55, this.room))
    this.bend = c.createConstantSource(); this.bend.offset.value = 0; this.bend.start()
    for (let i = 0; i < 4; i++) for (const side of [-1, 1]) { const o = osc('sawtooth', 110, gain(0.017, pan(side * (0.25 + i * 0.2), this.filter)), side * (5 + i * 1.7)); this.bend.connect(o.detune); this.pads.push(o) }
    this.roots = [0, 1].map((i) => { const o = osc('sine', 55, gain(i ? 0.022 : 0.04, this.music)); this.bend.connect(o.detune); return o })
    osc('sine', 0.07, gain(140, this.filter.frequency as unknown as AudioNode))     // the pad breathes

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
    this.nextBeat = c.currentTime + 0.4
    this.setTheme(this.theme); this.setMuted(this.muted, 1.2)
  }

  get stream() { return this.ctx ? this.tap.stream : null }
  setMuted(m: boolean, ease = 0.08) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, ease) }
  setTheme(t: ThemeId) {
    this.theme = t; if (!this.ctx) return
    const now = this.ctx.currentTime
    this.pads.forEach((o) => { o.type = SCORE[t].wave })
    this.chord(now, 0.5)
    for (const k of Object.keys(this.beds) as ThemeId[]) this.beds[k].gain.setTargetAtTime(k === t ? 1 : 0, now, 0.9)
  }
  private chord(at: number, glide: number) {
    const s = SCORE[this.theme], ch = s.chords[(this.beat >> 4) % 4]
    this.pads.forEach((o, i) => o.frequency.setTargetAtTime(hz(ch[i >> 1]), at, glide))
    this.roots.forEach((o, i) => o.frequency.setTargetAtTime(hz(ch[0] + i * 12), at, glide * 0.5))
  }

  update(l: Live) {
    const c = this.ctx; if (!c || c.state !== 'running') { this.level *= 0.9; return }
    const t = c.currentTime, s = SCORE[this.theme]
    this.play(t, l, s)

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
      set(this.filter.frequency, Math.max(120, s.cutoff * 2 ** (l.y * 0.9 + Math.max(l.stretch, 0) * 0.8 - l.hole * 1.7)))
      set(this.bend.offset, -l.hole * 180 + l.stretch * 60 + l.chaos * 14)
      set(this.hole.gain, l.hole * 0.17); set(this.growlTone.frequency, 110 + 260 * l.mass); set(this.wind.frequency, 260 + 1100 * l.mass, 0.2)
      const root = hz(s.chords[(this.beat >> 4) % 4][0] + 24)
      set(this.charge.frequency, root * (1 + l.growing * 0.75)); set(this.chargeGain.gain, l.growing > 0 ? 0.035 : 0, 0.05)
      set(this.stringGain.gain, Math.min(1, pull * 1.4) * 0.55, 0.12); set(this.stringTone.frequency, 700 + pull * 2200)
      this.strings.forEach((o, i) => set(o.frequency, root * [1, 1.5, 2, 3][i] * 2 ** (l.stretch * 0.25), 0.09))
      if (this.theme === 'fire' && t > this.nextCrackle) { this.nextCrackle = t + 0.03 + Math.random() ** 2 * 0.35; this.burst(1600 + Math.random() * 4200, 0.05 + Math.random() * 0.12, 0.018 + Math.random() * 0.03, 'bandpass', Math.random() * 1.6 - 0.8) }
      this.analyser.getByteFrequencyData(this.bins)
      let e = 0; for (let i = 1; i < 60; i++) e += this.bins[i]
      const target = this.muted ? 0 : Math.max(0, e / 60 / 255 - 0.26) * 1.6
      this.level += (target - this.level) * (target > this.level ? 0.55 : 0.14)
    }
  }
  /** Melody and chords, placed on the audio clock slightly ahead, so a busy frame never makes the music stumble. */
  private play(t: number, l: Live, s: Score) {
    const eighth = 30 / s.bpm
    if (this.nextBeat < t - 1) this.nextBeat = t
    while (this.nextBeat < t + 0.15) {
      const at = Math.max(this.nextBeat, t), b = this.beat++
      if (b % 16 === 0) this.chord(at, 0.35)
      const strong = b % 4 === 0
      if (l.hole < 0.35 && Math.random() < s.density * (strong ? 1.5 : 0.8)) {
        const reach = Math.round((l.y + 1) * 2)                 // a raised hand plays higher
        this.bell(s.notes[Math.min(s.notes.length - 1, ((Math.random() * 6) | 0) + (reach >> 1))], strong ? 0.05 : 0.032, Math.random() * 1.4 - 0.7, 2.4, at)
      }
      if (b % 8 === 0) this.thump(hz(s.chords[(b >> 4) % 4][0]), 0.09, at)
      this.nextBeat += eighth
    }
  }

  /** Two-operator FM bell: bright at the strike, pure as it rings. */
  private bell(note: number, v: number, side: number, len: number, at: number) {
    const c = this.ctx!, f = hz(note), o = c.createOscillator(), m = c.createOscillator(), depth = c.createGain(), g = c.createGain(), p = c.createStereoPanner()
    o.frequency.value = f; m.frequency.value = f * 3.01; m.connect(depth).connect(o.frequency)
    depth.gain.setValueAtTime(f * 2.1, at); depth.gain.exponentialRampToValueAtTime(f * 0.02, at + len * 0.35)
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.004); g.gain.exponentialRampToValueAtTime(1e-4, at + len)
    p.pan.value = Math.max(-1, Math.min(1, side))
    o.connect(g).connect(p); p.connect(this.music); p.connect(this.echo); p.connect(this.room)
    o.start(at); m.start(at); o.stop(at + len); m.stop(at + len); o.onended = () => p.disconnect()
  }
  private thump(f: number, v: number, at: number) {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain()
    o.frequency.setValueAtTime(f * 1.8, at); o.frequency.exponentialRampToValueAtTime(f, at + 0.07)
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + 0.008); g.gain.exponentialRampToValueAtTime(1e-4, at + 0.55)
    o.connect(g).connect(this.music); o.start(at); o.stop(at + 0.56); o.onended = () => g.disconnect()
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
    this.music.gain.cancelScheduledValues(t); this.music.gain.setValueAtTime(0.12, t); this.music.gain.setTargetAtTime(1, t + 0.35, 0.7)
    o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.22); o.frequency.exponentialRampToValueAtTime(27, t + 1.8)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.85 * v, t + 0.005); g.gain.exponentialRampToValueAtTime(1e-4, t + 2.4)
    o.connect(g).connect(this.mix); o.start(t); o.stop(t + 2.4); o.onended = () => g.disconnect()
    this.burst(9000, 0.42 * v, 0.09, 'highpass')                                   // crack
    this.burst(5200, 0.4 * v, 3.2, 'lowpass', -0.6, 70); this.burst(4300, 0.4 * v, 2.8, 'lowpass', 0.6, 60)   // blast, wide
    ;[8, 6, 7, 5, 4, 6, 3].forEach((k, i) => this.bell(n[k] + 12, 0.045, (i % 2 ? 1 : -1) * 0.8, 3, t + 0.28 + i * 0.11))   // falling sparks
  }
}
export const sound = new Sound()
