/// <reference lib="webworker" />
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

let tracker: HandLandmarker | null = null

self.onmessage = async (e: MessageEvent) => {
  const m = e.data
  if (m.type === 'init') {
    try {
      const files = await FilesetResolver.forVisionTasks(m.base, true)
      const model = new Uint8Array(await (await fetch(`${m.base}/hand_landmarker.bin`)).arrayBuffer())
      const make = (delegate: 'GPU' | 'CPU') => HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: model.slice(), delegate },
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.55, minTrackingConfidence: 0.5,
      })
      let kind = m.delegate as 'GPU' | 'CPU'
      try { tracker = await make(kind) } catch { kind = 'CPU'; tracker = await make('CPU') }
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
