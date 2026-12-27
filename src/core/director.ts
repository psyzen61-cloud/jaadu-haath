import { PerspectiveCamera, Plane, Raycaster, Vector2, Vector3, Vector4 } from 'three'
import { input, type Actor } from '../input/input.ts'
import { NovaTrigger } from '../input/gestures.ts'
import { MAX_STARS } from '../gl/simulation.glsl.ts'
import { sound } from '../audio/sound.ts'
import { THEMES } from './themes.ts'
import { ui, type Tool } from './store.ts'

interface Star { pos: Vector3; vel: Vector3; mass: number; target: number; age: number; owner: string | null }

/** Turns actors (hands, pointers) into physical events. The shaders only ever see what is stored here. */
class Director {
  stars: Star[] = []
  starUniform = Array.from({ length: MAX_STARS }, () => new Vector4())
  hole = new Vector4(0, 0, 0, 0)
  holeMass = 0
  nova = new Vector4(0, 0, 0, -1)
  novaPower = 1
  chaos = 0
  flash = 0
  shake = 0
  stretch = 0
  axis = new Vector3(1, 0, 0)
  center = new Vector3()
  spin = 0
  cursors = [new Vector4(), new Vector4()]
  cursorVel = [new Vector3(), new Vector3()]

  private ray = new Raycaster()
  private plane = new Plane()
  private v2 = new Vector2()
  private n = new Vector3()
  private last = new Map<string, { gesture: string; pos: Vector3; trigger: NovaTrigger; novaAt: number }>()
  private grip: null | { distance: number; stretch: number; axis: Vector3 } = null
  private stretchVel = 0
  private stretchTarget = 0
  private wheelHold = 0
  private novaClock = 99
  private sincePair = 9
  private time = 0

  toWorld(x: number, y: number, camera: PerspectiveCamera, out: Vector3) {
    camera.getWorldDirection(this.n)
    const disc = THEMES[ui().theme].plane === 'disc'
    if (disc) this.plane.set(this.n.set(0, 1, 0), 0)
    else this.plane.set(this.n.negate(), 0)
    this.ray.setFromCamera(this.v2.set(Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))), camera)
    if (!this.ray.ray.intersectPlane(this.plane, out)) out.set(0, 0, 0)
    return out.clampLength(0, 8.5)
  }

  update(dt: number, camera: PerspectiveCamera) {
    this.time += dt
    const actors: Actor[] = [...input.hands, ...input.pointers.values()]
    const live = input.hands.filter((h) => h.presence > 0.35)
    const pair: null | [{ x: number; y: number }, { x: number; y: number }] =
      live.length >= 2 ? [live[0], live[1]] : input.pointerPair
    const entered = ui().entered
    this.sincePair = pair ? 0 : this.sincePair + dt
    let active: Tool | null = null

    if (pair && entered) { this.pull(pair, camera, dt); active = 'stretch' } else this.relax(dt)

    let holeOn = false
    this.cursors.forEach((c) => (c.w *= Math.exp(-dt * 6)))
    actors.forEach((a, i) => {
      const pos = this.toWorld(a.x, a.y, camera, new Vector3())
      let m = this.last.get(a.id)
      if (!m) this.last.set(a.id, m = { gesture: 'none', pos: pos.clone(), trigger: new NovaTrigger(), novaAt: -9 })
      if (i < 2) {
        const c = this.cursors[i]
        this.cursorVel[i].lerp(new Vector3().subVectors(pos, m.pos).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 14), 1 - Math.exp(-dt * 14))
        c.set(pos.x, pos.y, pos.z, Math.max(c.w, a.presence * 0.8))
      }
      const g = pair || !entered ? 'none' : a.gesture

      if (g === 'pinch') { active = 'star'; if (m.gesture !== 'pinch') this.birth(pos, a.id); this.grow(a.id, pos, dt) }
      else if (m.gesture === 'pinch') this.release(a.id, this.cursorVel[Math.min(i, 1)])

      if (g === 'fist' && !holeOn) {
        holeOn = true; active = 'hole'
        if (this.hole.w < 0.02) this.hole.set(pos.x, pos.y, pos.z, this.hole.w)
        const e = 1 - Math.exp(-dt * 7)
        this.hole.x += (pos.x - this.hole.x) * e; this.hole.y += (pos.y - this.hole.y) * e; this.hole.z += (pos.z - this.hole.z) * e
      }

      if (entered && m.trigger.update(g, dt, a.joints ? this.sincePair < 0.5 : !!pair, !a.joints)) {
        this.explode(pos, this.hole.w > 0.2 ? 1 + this.holeMass * 0.6 : 1); m.novaAt = this.time
      }
      if (g === 'open' && this.time - m.novaAt < 1.2) active = 'nova'

      m.gesture = g; m.pos.copy(pos)
    })
    for (const id of this.last.keys()) if (!actors.some((a) => a.id === id)) { this.release(id, this.cursorVel[0]); this.last.delete(id) }

    if (input.novaKey) {
      input.novaKey = false
      if (entered) this.explode(actors[0] ? this.last.get(actors[0].id)!.pos : new Vector3(), 1)
    }

    // Black hole opens over about a second and keeps gaining mass while it is held.
    const h = holeOn ? 1 : 0
    this.hole.w += (h - this.hole.w) * (1 - Math.exp(-dt * (holeOn ? 1.9 : 4.2)))
    if (!holeOn && this.hole.w < 0.012) this.hole.w = 0
    this.holeMass = holeOn ? Math.min(1, this.holeMass + dt * 0.22) : this.holeMass * Math.exp(-dt * 2)

    this.moveStars(dt)

    this.novaClock += dt
    this.nova.w = this.novaClock < 3 ? this.novaClock : -1
    this.chaos *= Math.exp(-dt * (this.novaClock < 0.9 ? 0.15 : 1.15))
    this.flash *= Math.exp(-dt * 5.5)
    this.shake *= Math.exp(-dt * 3.2)

    if (this.novaClock < 0.9 && !active) active = 'nova'
    if (active !== ui().active) ui().set({ active })
    sound.update({ hole: this.hole.w, mass: this.holeMass, stretch: this.stretch, chaos: this.chaos, growing: this.stars.find((s) => s.owner)?.mass ?? 0, x: actors[0]?.x ?? 0, y: actors[0]?.y ?? 0 })
  }

  // ---- Stars

  private birth(pos: Vector3, owner: string) {
    if (this.stars.length >= MAX_STARS) this.stars.splice(this.stars.findIndex((s) => !s.owner), 1)
    this.stars.push({ pos: pos.clone(), vel: new Vector3(), mass: 0.02, target: 0.5, age: 0, owner })
    sound.starBegin()
  }
  private grow(owner: string, pos: Vector3, dt: number) {
    const s = this.stars.find((q) => q.owner === owner); if (!s) return
    s.pos.lerp(pos, 1 - Math.exp(-dt * 20)); s.age = 0
    s.target = Math.min(1.35, s.target + dt * 0.35)
  }
  private release(owner: string, vel: Vector3) {
    const s = this.stars.find((q) => q.owner === owner); if (!s) return
    s.owner = null; s.vel.copy(vel).multiplyScalar(0.35).clampLength(0, 3.5)
    sound.starEnd(s.target, s.pos.x / 8)
  }
  private moveStars(dt: number) {
    for (const s of this.stars) {
      s.age += dt
      if (!s.owner) {
        // Drift with the disc, slow down, and burn out after about half a minute.
        s.vel.multiplyScalar(Math.exp(-dt * 0.9))
        s.pos.addScaledVector(s.vel, dt)
        s.pos.applyAxisAngle(UP, -0.075 * dt)
        if (s.age > 26) s.target = 0
        if (this.hole.w > 0.15) {
          const d = this.n.set(this.hole.x, this.hole.y, this.hole.z).sub(s.pos), r = d.length()
          s.vel.addScaledVector(d, (dt * this.hole.w * 16) / (0.5 + r * r))
          if (r < 0.55) { s.target = 0; s.mass *= Math.exp(-dt * 12); s.pos.lerp(new Vector3(this.hole.x, this.hole.y, this.hole.z), 0.2); this.holeMass = Math.min(1, this.holeMass + dt) }
        }
      }
      s.mass += (s.target - s.mass) * (1 - Math.exp(-dt * (s.target ? 5 : 2.2)))
    }
    this.stars = this.stars.filter((s) => s.owner || s.target > 0 || s.mass > 0.02)
    this.starUniform.forEach((u, i) => { const s = this.stars[i]; if (s) u.set(s.pos.x, s.pos.y, s.pos.z, s.mass); else u.set(0, 0, 0, 0) })
  }

  // ---- Supernova

  explode(pos: Vector3, power: number) {
    if (this.novaClock < 0.55) return
    if (this.hole.w > 0.2) pos = new Vector3(this.hole.x, this.hole.y, this.hole.z)
    const eaten = this.stars.filter((s) => s.pos.distanceTo(pos) < 3)     // nearby stars feed the blast
    eaten.forEach((s) => { s.target = 0; s.owner = null })
    this.novaPower = Math.min(1.9, power + eaten.length * 0.15)
    this.nova.set(pos.x, pos.y, pos.z, 0); this.novaClock = 0
    this.hole.w = 0; this.holeMass = 0
    this.chaos = 1; this.flash = this.novaPower; this.shake = this.novaPower
    sound.nova(this.novaPower)
  }

  // ---- Stretch

  private pull(p: [{ x: number; y: number }, { x: number; y: number }], camera: PerspectiveCamera, dt: number) {
    const a = this.toWorld(p[0].x, p[0].y, camera, new Vector3()), b = this.toWorld(p[1].x, p[1].y, camera, new Vector3())
    const d = new Vector3().subVectors(b, a), len = Math.max(d.length(), 0.6)
    d.divideScalar(len)
    if (!this.grip) this.grip = { distance: Math.max(len, 1.5), stretch: this.stretch, axis: d.clone() }
    if (d.dot(this.axis) < 0) d.negate()
    const e = 1 - Math.exp(-dt * 9)
    // Turning both hands turns the galaxy with them.
    const before = Math.atan2(this.axis.z, this.axis.x)
    this.axis.lerp(d, Math.abs(this.stretch) < 0.06 ? 1 : e).normalize()
    let turn = Math.atan2(this.axis.z, this.axis.x) - before
    turn = Math.atan2(Math.sin(turn), Math.cos(turn))
    if (Math.abs(this.stretch) > 0.06 && THEMES[ui().theme].plane === 'disc') this.spin -= turn
    this.stretchTarget = Math.max(-0.42, Math.min(1.9, (1 + this.grip.stretch) * Math.pow(len / this.grip.distance, 0.85) - 1))
    this.stretchVel += ((this.stretchTarget - this.stretch) * 90 - this.stretchVel * 17) * dt
    this.stretch += this.stretchVel * dt
    this.center.lerp(a.add(b).multiplyScalar(0.5).clampLength(0, 3), 1 - Math.exp(-dt * 4))
  }
  private relax(dt: number) {
    this.grip = null
    if (input.wheel) { this.stretchTarget = Math.max(-0.42, Math.min(1.9, this.stretchTarget + input.wheel)); this.wheelHold = 0.9; input.wheel = 0 }
    this.wheelHold -= dt
    if (this.wheelHold <= 0) this.stretchTarget = 0
    // Under-damped, so letting go snaps back like elastic.
    this.stretchVel += ((this.stretchTarget - this.stretch) * 26 - this.stretchVel * 3.6) * dt
    this.stretch += this.stretchVel * dt
    this.center.multiplyScalar(Math.exp(-dt * 1.8))
  }
}
const UP = new Vector3(0, 1, 0)
export const director = new Director()
