import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, FloatType, GLSL3, HalfFloatType, LinearFilter, Matrix4, Mesh,
  NearestFilter, NoBlending, OrthographicCamera, PerspectiveCamera, RGBAFormat, Scene, ShaderMaterial, DataTexture,
  Vector2, Vector3, Vector4, WebGLRenderTarget, type IUniform, type Texture, type WebGLRenderer,
} from 'three'
import { MAX_STARS, fullscreenVertex, simFragment } from './simulation.glsl.ts'
import { handFragment, handVertex, particleFragment, particleVertex, skyFragment, skyVertex, starFragment, starVertex } from './render.glsl.ts'
import { compositeFragment, downFragment, nebulaFragment, trailFragment, upFragment } from './post.glsl.ts'
import { THEMES } from '../core/themes.ts'
import { director } from '../core/director.ts'
import { ui } from '../core/store.ts'
import { input } from '../input/input.ts'
import { animateHands } from '../input/camera.ts'
import { sound } from '../audio/sound.ts'

const LINKS = [0, 1, 1, 2, 2, 3, 3, 4, 0, 5, 5, 6, 6, 7, 7, 8, 5, 9, 9, 10, 10, 11, 11, 12, 9, 13, 13, 14, 14, 15, 15, 16, 13, 17, 17, 18, 18, 19, 19, 20, 0, 17]
const POINTS = 21 * 2 + 4
const MIPS = 6
export const FLOOR = 25600

export const perf = { fps: 0, count: 0, dpr: 1 }

/** 65,536 particles on desktop, 25,600 on phones and small machines. `?q=160` or `?q=320` overrides it. */
function chooseSize() {
  const q = Number(new URLSearchParams(location.search).get('q'))
  if (q >= 160 && q <= 512) return Math.round(q)
  const small = matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency || 8) <= 4
  return small ? 160 : 256
}

const u = <T,>(value: T): IUniform<T> => ({ value })
const pass = (fragmentShader: string, uniforms: Record<string, IUniform>) =>
  new ShaderMaterial({ glslVersion: GLSL3, vertexShader: fullscreenVertex, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending })

function build(gl: WebGLRenderer) {
  const N = chooseSize(), count = N * N
  const float = gl.extensions.has('EXT_color_buffer_float')
  const simTarget = () => new WebGLRenderTarget(N, N, { count: 2, type: float ? FloatType : HalfFloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false })
  const hdr = () => new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false })

  const seeds = new Float32Array(count * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random()
  const tSeed = new DataTexture(seeds, N, N, RGBAFormat, FloatType); tSeed.needsUpdate = true

  // Shared uniforms: one object per value, referenced by every material that needs it.
  const g = {
    uTime: u(0), uBeat: u(0), uPx: u(1), uDpr: u(1),
    uStars: u(director.starUniform), uHole: u(director.hole),
    uC0: u(new Vector3()), uC1: u(new Vector3()), uC2: u(new Vector3()),
    tPos: u<Texture | null>(null), tVel: u<Texture | null>(null), tSeed: u<Texture>(tSeed),
  }
  const colors = { uC0: g.uC0, uC1: g.uC1, uC2: g.uC2 }

  const sim = pass(simFragment, {
    tPos: u(null), tVel: u(null), tSeed: g.tSeed, uTime: g.uTime, uDt: u(0.016), uThemeA: u(0), uThemeB: u(0), uMorph: u(0),
    uSpin: u(0), uChaos: u(0), uReset: u(1), uStars: g.uStars, uHole: g.uHole, uNova: u(director.nova), uNovaPower: u(1),
    uAxis: u(director.axis), uCenter: u(director.center), uStretch: u(0), uCursor: u(director.cursors), uCursorVel: u(director.cursorVel), uBeat: g.uBeat,
  })

  const additive = { glslVersion: GLSL3, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending } as const
  const particles = new BufferGeometry()
  const ref = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) { ref[i * 2] = ((i % N) + 0.5) / N; ref[i * 2 + 1] = (Math.floor(i / N) + 0.5) / N }
  particles.setAttribute('ref', new BufferAttribute(ref, 2)); particles.setDrawRange(0, count)
  const particleMat = new ShaderMaterial({ ...additive, vertexShader: particleVertex, fragmentShader: particleFragment, uniforms: { ...g, uGain: u(1), uNovaHeat: u(0) } })

  const stars = new BufferGeometry()
  stars.setAttribute('slot', new BufferAttribute(Float32Array.from({ length: MAX_STARS }, (_, i) => i), 1)); stars.setDrawRange(0, MAX_STARS)
  const starMat = new ShaderMaterial({ ...additive, vertexShader: starVertex, fragmentShader: starFragment, uniforms: { ...g } })

  const sky = new BufferGeometry(), SKY = 2200, sp = new Float32Array(SKY * 3), sm = new Float32Array(SKY)
  for (let i = 0; i < SKY; i++) {
    const v = new Vector3().randomDirection().multiplyScalar(60); v.toArray(sp, i * 3); sm[i] = Math.pow(Math.random(), 4)
  }
  sky.setAttribute('position', new BufferAttribute(sp, 3)); sky.setAttribute('mag', new BufferAttribute(sm, 1))
  const skyMat = new ShaderMaterial({ ...additive, vertexShader: skyVertex, fragmentShader: skyFragment, uniforms: { uTime: g.uTime, uDpr: g.uDpr } })

  const joints = new BufferGeometry(); joints.setAttribute('joint', new BufferAttribute(new Float32Array(POINTS * 4), 4)); joints.setDrawRange(0, POINTS)
  const bones = new BufferGeometry(); bones.setAttribute('joint', new BufferAttribute(new Float32Array(LINKS.length * 2 * 4), 4)); bones.setDrawRange(0, LINKS.length * 2)
  const handMat = (line: number) => new ShaderMaterial({ ...additive, vertexShader: handVertex, fragmentShader: handFragment, uniforms: { ...colors, uDpr: g.uDpr, uLine: u(line) } })
  const jointMat = handMat(0), boneMat = handMat(1)

  const tri = new BufferGeometry(); tri.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
  const quad = new Mesh(tri); quad.frustumCulled = false
  const quadScene = new Scene(); quadScene.add(quad)
  const quadCam = new OrthographicCamera()
  const draw = (m: ShaderMaterial, to: WebGLRenderTarget | null) => { quad.material = m; gl.setRenderTarget(to); gl.render(quadScene, quadCam) }

  const post = {
    nebula: pass(nebulaFragment, { uInvViewProj: u(new Matrix4()), uEye: u(new Vector3()), uTime: g.uTime, ...colors }),
    trail: pass(trailFragment, { tNow: u(null), tPast: u(null), uKeep: u(0.9) }),
    down: pass(downFragment, { tSrc: u(null), uTexel: u(new Vector2()), uFirst: u(0) }),
    up: pass(upFragment, { tSrc: u(null), tBase: u(null), uTexel: u(new Vector2()), uSpread: u(1) }),
    comp: pass(compositeFragment, {
      tScene: u(null), tBloom: u(null), tNebula: u(null), uAspect: u(1), uBloom: u(0.5), uExposure: u(1), uTime: g.uTime, uFlash: u(0),
      uHoleScreen: u(new Vector4()), uWave: u(new Vector4()), ...colors,
    }),
  }
  const rt = { scene: hdr(), nebula: hdr(), trail: [hdr(), hdr()], down: Array.from({ length: MIPS }, hdr), up: Array.from({ length: MIPS - 1 }, hdr) }
  const simRT = [simTarget(), simTarget()]
  const size = new Vector2()

  const resize = (w: number, h: number) => {
    if (size.x === w && size.y === h) return
    size.set(w, h)
    rt.scene.setSize(w, h); rt.trail.forEach((t) => { t.setSize(w, h); gl.setRenderTarget(t); gl.clear() })
    rt.nebula.setSize(Math.max(2, w >> 3), Math.max(2, h >> 3))
    for (let i = 0; i < MIPS; i++) { const mw = Math.max(2, w >> (i + 1)), mh = Math.max(2, h >> (i + 1)); rt.down[i].setSize(mw, mh); rt.up[i]?.setSize(mw, mh) }
  }
  const bloom = (src: Texture) => {
    const d = post.down.uniforms, p = post.up.uniforms
    let from = src, w = size.x, h = size.y
    rt.down.forEach((t, i) => { d.tSrc.value = from; d.uTexel.value.set(1 / w, 1 / h); d.uFirst.value = i ? 0 : 1; draw(post.down, t); from = t.texture; w = t.width; h = t.height })
    for (let i = MIPS - 2; i >= 0; i--) {
      const s = i === MIPS - 2 ? rt.down[MIPS - 1] : rt.up[i + 1]
      p.tSrc.value = s.texture; p.tBase.value = rt.down[i].texture; p.uTexel.value.set(1 / s.width, 1 / s.height); p.uSpread.value = 0.86; draw(post.up, rt.up[i])
    }
    return rt.up[0].texture
  }
  const dispose = () => {
    ;[particles, stars, sky, joints, bones, tri].forEach((x) => x.dispose())
    ;[sim, particleMat, starMat, skyMat, jointMat, boneMat, ...Object.values(post)].forEach((x) => x.dispose())
    ;[rt.scene, rt.nebula, ...rt.trail, ...rt.down, ...rt.up, ...simRT].forEach((x) => x.dispose()); tSeed.dispose()
  }
  return { N, count, g, sim, simRT, particles, particleMat, stars, starMat, sky, skyMat, joints, bones, jointMat, boneMat, post, rt, draw, resize, bloom, dispose }
}

const tmp = new Vector3(), look = new Vector3()

export function Engine() {
  const gl = useThree((s) => s.gl), setDpr = useThree((s) => s.setDpr)
  const e = useMemo(() => build(gl), [gl])
  useEffect(() => () => e.dispose(), [e])
  const st = useMemo(() => ({
    time: 40, flip: 0, reset: 2, from: ui().theme, to: ui().theme, morph: 0, yaw: 0.6, pitch: 0.95, dist: 21, y: 0, px: 0, py: 0,
    pal: THEMES[ui().theme].colors.map((c) => new Vector3(...(c as [number, number, number]))), keep: 0.02, exposure: 1, bloom: 0.5,
    sum: 0, n: 0, slow: 0, settle: 0, frames: 0, clock: 0,
    levels: [2, 1.5, 1.25, 1, 0.8].filter((l) => l < Math.min(devicePixelRatio || 1, 2)),
  }), [])

  useFrame((state, delta) => {
    const camera = state.camera as PerspectiveCamera
    const now = performance.now(), dt = Math.min(Math.max(delta, 1 / 240), 1 / 30)
    const theme = THEMES[ui().theme]
    st.time += dt
    const ease = (r: number) => 1 - Math.exp(-dt * r)

    // ---- Watch the frame rate; trade resolution first, then particles, never below the 25k floor.
    st.frames++; st.clock += delta
    if (st.clock >= 0.5) { perf.fps = st.frames / st.clock; st.frames = 0; st.clock = 0 }
    if (delta < 0.4 && ui().recording === null) { st.sum += delta; st.n++ }
    if (st.n >= 80) {
      const avg = st.sum / st.n; st.sum = 0; st.n = 0
      if (++st.settle > 1 && avg > 1 / 53) {
        const next = st.levels.shift()
        if (next) setDpr(next)
        else if (e.particles.drawRange.count > FLOOR) e.particles.setDrawRange(0, Math.max(FLOOR, Math.round(e.particles.drawRange.count * 0.6)))
        st.settle = 0
      }
    }
    const shown = e.particles.drawRange.count
    perf.count = shown; perf.dpr = state.viewport.dpr

    // ---- Camera
    const c = theme.camera
    const lead = input.hands[0] ?? input.pointers.get('mouse')
    st.px += ((lead?.x ?? 0) - st.px) * ease(1.6); st.py += ((lead?.y ?? 0) - st.py) * ease(1.6)
    const aspect = state.size.width / state.size.height
    const fov = Math.tan((camera.fov * Math.PI) / 360)
    const fit = Math.min(Math.max(c.distance, (c.width / 2) / (fov * aspect) * 0.8), 25)
    const intro = ui().entered ? 1 : 1.12
    st.yaw += c.drift * dt; st.pitch += (c.pitch - st.pitch) * ease(1.1); st.dist += (fit * intro - st.dist) * ease(1.1); st.y += (c.y - st.y) * ease(1.1)
    const yaw = st.yaw - st.px * 0.10, pitch = st.pitch - st.py * 0.06, j = director.shake * 0.14
    camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(st.dist)
    camera.position.y += st.y
    camera.position.x += Math.sin(now * 0.071) * j; camera.position.y += Math.sin(now * 0.093 + 2) * j
    camera.lookAt(look.set(0, st.y, 0)); camera.updateMatrixWorld()

    // ---- Input becomes physics
    animateHands(dt, now)
    director.update(dt, camera)

    // ---- Theme blend
    if (ui().theme !== st.to) { st.from = st.to; st.to = ui().theme; st.morph = 0.0001 }
    if (st.morph > 0) { st.morph += dt / 2.0; if (st.morph >= 1) { st.morph = 0; st.from = st.to } }
    st.pal.forEach((p, i) => p.lerp(tmp.fromArray(theme.colors[i]), ease(2.2)))
    e.g.uC0.value.copy(st.pal[0]); e.g.uC1.value.copy(st.pal[1]); e.g.uC2.value.copy(st.pal[2])
    st.keep += (theme.trail - st.keep) * ease(2); st.exposure += (theme.exposure - st.exposure) * ease(2); st.bloom += (theme.bloom - st.bloom) * ease(2)

    gl.getDrawingBufferSize(size2); const W = size2.x, H = size2.y
    e.resize(W, H)
    e.g.uTime.value = st.time; e.g.uBeat.value = sound.level; e.g.uDpr.value = state.viewport.dpr
    e.g.uPx.value = H * 0.5 * camera.projectionMatrix.elements[5]

    // ---- Simulate
    const s = e.sim.uniforms, src = e.simRT[st.flip], dst = e.simRT[1 - st.flip]
    s.tPos.value = src.textures[0]; s.tVel.value = src.textures[1]
    s.uDt.value = dt; s.uThemeA.value = THEMES[st.from].shape; s.uThemeB.value = THEMES[st.to].shape; s.uMorph.value = st.morph
    s.uSpin.value = director.spin; s.uChaos.value = director.chaos; s.uStretch.value = director.stretch
    s.uNovaPower.value = director.novaPower; s.uReset.value = st.reset > 0 ? 1 : 0; if (st.reset > 0) st.reset--
    e.draw(e.sim, dst); st.flip = 1 - st.flip
    e.g.tPos.value = dst.textures[0]; e.g.tVel.value = dst.textures[1]

    // ---- Draw
    e.particleMat.uniforms.uGain.value = Math.pow(65536 / shown, 0.62)
    e.particleMat.uniforms.uNovaHeat.value = director.flash
    writeHands(e.joints, e.bones)
    gl.setRenderTarget(e.rt.scene); gl.setClearColor(0x000000, 1); gl.clear(); gl.render(state.scene, camera)

    const t = e.post.trail.uniforms
    t.tNow.value = e.rt.scene.texture; t.tPast.value = e.rt.trail[0].texture; t.uKeep.value = Math.pow(st.keep, dt)
    e.draw(e.post.trail, e.rt.trail[1]); e.rt.trail.reverse()

    const nb = e.post.nebula.uniforms
    nb.uEye.value.copy(camera.position); nb.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    e.draw(e.post.nebula, e.rt.nebula)

    const k = e.post.comp.uniforms
    k.tScene.value = e.rt.trail[0].texture; k.tBloom.value = e.bloom(e.rt.trail[0].texture); k.tNebula.value = e.rt.nebula.texture
    k.uAspect.value = aspect; k.uBloom.value = st.bloom * (1 + sound.level * 0.5); k.uExposure.value = st.exposure; k.uFlash.value = director.flash
    const h = director.hole, scale = 0.5 * camera.projectionMatrix.elements[5]
    if (h.w > 0.01) {
      tmp.set(h.x, h.y, h.z); const d = tmp.distanceTo(camera.position); tmp.project(camera)
      k.uHoleScreen.value.set(tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5, ((0.3 + 0.36 * director.holeMass) * Math.sqrt(h.w) * scale) / d, Math.min(1, h.w * 1.6))
    } else k.uHoleScreen.value.set(0, 0, 0, 0)
    const n = director.nova
    if (n.w >= 0) {
      tmp.set(n.x, n.y, n.z); const d = tmp.distanceTo(camera.position); tmp.project(camera)
      k.uWave.value.set(tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5, (n.w * 10.5 * scale) / d, director.novaPower * Math.exp(-n.w * 1.9) * Math.min(1, n.w * 12))
    } else k.uWave.value.w = 0
    e.draw(e.post.comp, null)
  }, 1)

  return (
    <>
      <points geometry={e.sky} material={e.skyMat} frustumCulled={false} />
      <points geometry={e.particles} material={e.particleMat} frustumCulled={false} />
      <points geometry={e.stars} material={e.starMat} frustumCulled={false} />
      <lineSegments geometry={e.bones} material={e.boneMat} frustumCulled={false} />
      <points geometry={e.joints} material={e.jointMat} frustumCulled={false} />
    </>
  )
}
const size2 = new Vector2()

function writeHands(joints: BufferGeometry, bones: BufferGeometry) {
  const a = joints.getAttribute('joint') as BufferAttribute, b = bones.getAttribute('joint') as BufferAttribute
  const A = a.array as Float32Array, B = b.array as Float32Array
  A.fill(0); B.fill(0)
  input.hands.slice(0, 2).forEach((h, i) => {
    const j = h.joints!, tip = (n: number) => n > 0 && n % 4 === 0
    const hot = h.gesture === 'none' ? 0.55 : 1
    for (let n = 0; n < 21; n++) A.set([j[n * 2], j[n * 2 + 1], tip(n) ? 16 : 9, h.presence * hot * (tip(n) ? 0.9 : 0.5)], (i * 21 + n) * 4)
    LINKS.forEach((n, q) => B.set([j[n * 2], j[n * 2 + 1], 1, h.presence * hot], (i * LINKS.length + q) * 4))
  })
  let i = 42
  for (const p of input.pointers.values()) { if (i >= POINTS) break; A.set([p.x, p.y, p.gesture === 'none' ? 14 : 24, p.gesture === 'none' ? 0.35 : 0.9], i++ * 4) }
  a.needsUpdate = true; b.needsUpdate = true
}
