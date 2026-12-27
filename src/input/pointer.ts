import { input, type Actor } from './input.ts'
import { ui, type Tool } from '../core/store.ts'
import type { Gesture } from './gestures.ts'

const GESTURE: Record<Tool, Gesture> = { star: 'pinch', hole: 'fist', nova: 'open', stretch: 'none' }

/** Mouse, pen and touch drive the same actors as hands do. */
export function bindPointer(el: HTMLElement) {
  const down = new Map<number, { x: number; y: number }>()
  const ndc = (e: PointerEvent) => {
    const r = el.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: 1 - ((e.clientY - r.top) / r.height) * 2 }
  }
  const actor = (id: string): Actor => {
    let a = input.pointers.get(id)
    if (!a) input.pointers.set(id, a = { id, x: 0, y: 0, gesture: 'none', presence: 1 })
    return a
  }
  const key = (e: PointerEvent) => (e.pointerType === 'mouse' ? 'mouse' : `touch${e.pointerId}`)
  const pair = () => {
    const p = [...down.values()]
    if (p.length >= 2) return input.pointerPair = [p[0], p[1]]
    if (p.length === 1 && ui().tool === 'stretch') return input.pointerPair = [{ x: -p[0].x, y: -p[0].y }, p[0]]
    return input.pointerPair = null
  }
  const calm = () => { for (const a of input.pointers.values()) a.gesture = 'none' }

  const onDown = (e: PointerEvent) => {
    if (!ui().entered) return
    try { el.setPointerCapture(e.pointerId) } catch { /* synthetic events have no capture */ }
    const p = ndc(e); down.set(e.pointerId, p)
    const a = actor(key(e)); Object.assign(a, p); a.presence = 1
    if (pair()) calm()
    else a.gesture = e.button === 2 ? 'fist' : GESTURE[ui().tool]
    input.lastActivity = performance.now()
  }
  const onMove = (e: PointerEvent) => {
    const p = ndc(e)
    if (e.pointerType !== 'mouse' && !down.has(e.pointerId)) return
    Object.assign(actor(key(e)), p)
    if (down.has(e.pointerId)) { down.set(e.pointerId, p); pair() }
    input.lastActivity = performance.now()
  }
  const onUp = (e: PointerEvent) => {
    down.delete(e.pointerId)
    const a = input.pointers.get(key(e)); if (a) a.gesture = 'none'
    if (e.pointerType !== 'mouse') input.pointers.delete(key(e))
    pair()
  }
  const onLeave = (e: PointerEvent) => { if (e.pointerType === 'mouse' && !down.size) input.pointers.delete('mouse') }
  const onWheel = (e: WheelEvent) => { e.preventDefault(); if (ui().entered) { input.wheel -= e.deltaY * (e.ctrlKey ? 0.012 : 0.0016); input.lastActivity = performance.now() } }
  const noMenu = (e: Event) => e.preventDefault()
  const reset = () => { down.clear(); calm(); input.pointerPair = null }

  el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp)
  el.addEventListener('pointerleave', onLeave); el.addEventListener('wheel', onWheel, { passive: false })
  el.addEventListener('contextmenu', noMenu); window.addEventListener('blur', reset)
  return () => {
    el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove)
    el.removeEventListener('pointerup', onUp); el.removeEventListener('pointercancel', onUp)
    el.removeEventListener('pointerleave', onLeave); el.removeEventListener('wheel', onWheel)
    el.removeEventListener('contextmenu', noMenu); window.removeEventListener('blur', reset); reset()
  }
}
