/// <reference lib="webworker" />
import { HandLandmarker } from '@mediapipe/tasks-vision'

const CACHE = 'jaadu-hands-1'          // raise the number when MediaPipe or the model changes
const SIZES = { wasm: 13_793_942, model: 7_819_105 }
let tracker: HandLandmarker | null = null
let loaded = 0

/** Kept in the browser's own cache store, so a second visit downloads nothing. */
async function load(url: string, type: string) {
  const store = await caches?.open(CACHE).catch(() => null) ?? null
  const hit = await store?.match(url).catch(() => undefined)
  if (hit) { const b = await hit.blob(); loaded += b.size; report(); return new Blob([b], { type }) }
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`)
  const parts: BlobPart[] = [], reader = r.body.getReader()
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value as BlobPart); loaded += value.length; report() }
  const blob = new Blob(parts, { type })
  void store?.put(url, new Response(blob)).catch(() => {})
  return blob
}
let told = -1
function report() {
  const p = Math.min(99, Math.floor((loaded / (SIZES.wasm + SIZES.model)) * 100))
  if (p !== told) { told = p; self.postMessage({ type: 'progress', value: p }) }
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data
  if (m.type === 'init') {
    try {
      const [wasm, model] = await Promise.all([
        load(`${m.base}/vision_wasm_module_internal.wasm`, 'application/wasm'),
        load(`${m.base}/hand_landmarker.bin`, 'application/octet-stream'),
      ])
      const files = { wasmLoaderPath: `${m.base}/vision_wasm_module_internal.js`, wasmBinaryPath: URL.createObjectURL(wasm) }
      const bytes = new Uint8Array(await model.arrayBuffer())
      const make = async (delegate: 'GPU' | 'CPU') => {
        const t = await HandLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetBuffer: bytes.slice(), delegate },
          runningMode: 'VIDEO', numHands: 2,
          minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.55, minTrackingConfidence: 0.5,
        })
        // The first inference compiles shaders and is slow. Spend it now, not on the person's first gesture.
        const blank = new OffscreenCanvas(480, 360); blank.getContext('2d')!.fillRect(0, 0, 480, 360)
        const frame = blank.transferToImageBitmap()
        t.detectForVideo(frame, 1); frame.close()
        return t
      }
      let kind = m.delegate as 'GPU' | 'CPU'
      try { tracker = await make(kind) } catch { kind = 'CPU'; tracker = await make('CPU') }
      URL.revokeObjectURL(files.wasmBinaryPath)
      self.postMessage({ type: 'ready', delegate: kind })
    } catch (err) { self.postMessage({ type: 'error', message: String(err) }) }
    return
  }
  if (m.type === 'frame') {
    const frame = m.frame as ImageBitmap
    try {
      const r = tracker!.detectForVideo(frame, m.time)
      self.postMessage({ type: 'hands', image: r.landmarks, world: r.worldLandmarks, time: m.time })
    } catch (err) { self.postMessage({ type: 'error', message: String(err) }) }
    finally { frame.close() }
  }
}
