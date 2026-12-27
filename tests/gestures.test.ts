import test from 'node:test'
import assert from 'node:assert/strict'
import { classify, Debounce, lead, NovaTrigger, OneEuro, type P3 } from '../src/input/gestures.ts'

// A flat right hand in palm units: wrist at the origin, fingers pointing up.
const open = (): P3[] => {
  const p = (x: number, y: number, z = 0) => ({ x, y, z }), l = [p(0, 0), p(-.3, .2), p(-.55, .45), p(-.75, .65), p(-.95, .85)]
  for (const [x, len] of [[-.3, .95], [0, 1], [.25, .95], [.5, .75]]) for (const k of [1, 1.4, 1.65, 1.85]) l.push(p(x * k, len * k))
  return l
}
const curl = (l: P3[], fingers: number[]) => { for (const f of fingers) { const b = 5 + f * 4, k = l[b]; l[b + 2] = { x: k.x, y: k.y * .8, z: -.35 }; l[b + 3] = { x: k.x, y: k.y * .6, z: -.2 } } return l }
const pinch = (l: P3[]) => { l[8] = { x: -.6, y: 1.35, z: -.35 }; l[4] = { x: -.68, y: 1.25, z: -.35 }; return l }

test('open palm', () => assert.equal(classify(open()), 'open'))
test('fist', () => { const l = curl(open(), [0, 1, 2, 3]); l[4] = { x: -.2, y: .7, z: -.4 }; assert.equal(classify(l), 'fist') })
test('pinch with the other fingers open, and with them closed', () => {
  assert.equal(classify(pinch(open())), 'pinch'); assert.equal(classify(pinch(curl(open(), [1, 2, 3]))), 'pinch')
})
test('pointing is not a gesture', () => assert.equal(classify(curl(open(), [1, 2, 3])), 'none'))
test('the same hand at any size or rotation', () => {
  const turn = (l: P3[]) => l.map(({ x, y, z }) => ({ x: (x * .3 - y * .954) * .07, y: (x * .954 + y * .3) * .07, z: z * .07 }))
  assert.equal(classify(turn(open())), 'open'); assert.equal(classify(turn(pinch(open()))), 'pinch')
})
test('debounce ignores a one-frame flicker', () => {
  const d = new Debounce(); d.update('pinch', 0); assert.equal(d.update('pinch', 80), 'pinch')
  assert.equal(d.update('open', 100), 'pinch'); assert.equal(d.update('pinch', 130), 'pinch')
})
test('filter settles on a still hand', () => { const f = new OneEuro(); let v = 0; for (let i = 0; i < 60; i++) v = f.next(i % 2 ? .51 : .49, i * 33); assert.ok(Math.abs(v - .5) < .006) })
test('supernova fires once per opening, never from flicker or a finished stretch', () => {
  const t = new NovaTrigger(), run = (g: 'open' | 'none' | 'fist', s: number, pair = false) => { let n = 0; for (let i = 0; i < Math.round(s * 60); i++) n += +t.update(g, 1 / 60, pair); return n }
  assert.equal(run('open', 1), 1); run('none', 0.1); assert.equal(run('open', 1), 0)
  run('none', 0.4); assert.equal(run('open', 1), 1); run('fist', 0.1); assert.equal(run('open', 1), 1)
  run('none', 1, true); run('none', 0.3); assert.equal(run('open', 1), 0); run('none', 0.4); assert.equal(run('open', 1), 1)
})
test('running ahead tracks a moving hand better, and keeps a still one still', () => {
  // A hand sweeping at 1 Hz, seen 30 times a second, 60 ms late.
  const at = (ms: number) => Math.sin((ms / 1000) * 2 * Math.PI) * 0.8
  const miss = (f: OneEuro, use: boolean, ease: number) => {
    let shown = 0, target = 0, v = 0, shot = 0, sum = 0, n = 0, next = 0
    for (let t = 0; t < 4000; t += 16.7) {
      if (t >= next) { shot = t - 60; target = f.next(at(shot), shot); v = f.speed; next += 33.3 }
      const aim = target + (use ? lead(v, (t - shot + 25) / 1000) : 0)
      shown += (aim - shown) * (1 - Math.exp(-0.0167 * ease))
      if (t > 1000) { sum += Math.abs(shown - at(t)); n++ }
    }
    return sum / n
  }
  const before = 0.338 /* the first release, same hand */, after = miss(new OneEuro(), true, 60)
  console.log(`mean miss: before ${before.toFixed(3)}, after ${after.toFixed(3)}`)
  assert.ok(after < before * 0.5)
  assert.ok(Math.abs(lead(0.03, 0.09)) < 0.001)
})
