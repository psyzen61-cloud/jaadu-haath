import type { Gesture } from './gestures.ts'

/** Anything that can touch the universe: a tracked hand, a mouse or a finger. x and y are clip space (-1..1). */
export interface Actor {
  id: string
  x: number; y: number
  gesture: Gesture
  presence: number
  /** 21 joints in clip space, only for tracked hands. */
  joints?: Float32Array
}

/** Plain mutable state shared between the input sources and the render loop. No React here. */
export const input = {
  hands: [] as Actor[],
  pointers: new Map<string, Actor>(),
  /** Set while a pointer drags with the stretch tool or two fingers are down. */
  pointerPair: null as null | [{ x: number; y: number }, { x: number; y: number }],
  wheel: 0,
  novaKey: false,
  lastActivity: 0,
}
