import { sound } from '../audio/sound.ts'
import { ui } from './store.ts'

export const CLIP_SECONDS = 10
let canvas: HTMLCanvasElement | null = null
let recorder: MediaRecorder | null = null
export const setCanvas = (c: HTMLCanvasElement) => { canvas = c }

// H.264 first: it plays everywhere. A bare 'video/mp4' may hide VP9, which phones refuse, so it comes last.
const TYPES = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.640033,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
export const canRecord = () => typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype

export function toggleRecording() {
  if (recorder) { recorder.stop(); return }
  if (!canvas || !canRecord()) { ui().set({ notice: 'This browser cannot record video.' }); return }
  dropClip()
  sound.start()
  const stream = canvas.captureStream(60)
  const audio = sound.stream?.getAudioTracks()[0]
  if (audio) stream.addTrack(audio)
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
  let r: MediaRecorder
  try { r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 16_000_000, audioBitsPerSecond: 192_000 }) }
  catch { ui().set({ notice: 'This browser cannot record video.' }); return }
  const parts: Blob[] = [], began = performance.now()
  recorder = r
  const timer = setInterval(() => {
    const s = (performance.now() - began) / 1000
    if (s >= CLIP_SECONDS) { if (r.state !== 'inactive') r.stop() } else ui().set({ recording: s })
  }, 50)
  const done = () => { clearInterval(timer); recorder = null; stream.getVideoTracks().forEach((t) => t.stop()); ui().set({ recording: null }) }
  r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
  r.onerror = () => { done(); ui().set({ notice: 'Recording stopped unexpectedly. Try again.' }) }
  r.onstop = () => {
    done()
    if (!parts.length) { ui().set({ notice: 'Nothing was recorded. Try again.' }); return }
    const base = (r.mimeType || type || 'video/webm').split(';')[0], blob = new Blob(parts, { type: base })
    const stamp = new Date().toTimeString().slice(0, 8).replaceAll(':', '-')
    ui().set({ clip: { url: URL.createObjectURL(blob), blob, name: `jaadu-haath-${ui().theme}-${stamp}.${base.includes('mp4') ? 'mp4' : 'webm'}` } })
  }
  r.start(500)
  ui().set({ recording: 0 })
}
export function dropClip() { const c = ui().clip; if (c) { URL.revokeObjectURL(c.url); ui().set({ clip: null }) } }

type Host = { use?: (n: string) => Promise<{ save(o: { filename: string; data: Blob }): Promise<unknown> } | null> }
export async function saveClip() {
  const c = ui().clip; if (!c) return
  const host = (window as unknown as { claude?: Host }).claude       // present only inside a claude.ai page
  if (host?.use) {
    try {
      const d = await host.use('downloads')
      if (d) { await d.save({ filename: c.name, data: c.blob }); return }
    } catch { ui().set({ notice: 'The video was not saved.' }); return }
  }
  const a = document.createElement('a'); a.href = c.url; a.download = c.name; a.click()
}
export const shareable = (c: { blob: Blob; name: string }) => {
  try { return !!navigator.canShare?.({ files: [new File([c.blob], c.name, { type: c.blob.type })] }) } catch { return false }
}
export async function shareClip() {
  const c = ui().clip; if (!c) return
  try { await navigator.share({ files: [new File([c.blob], c.name, { type: c.blob.type })], title: 'Jaadu Haath' }) } catch { /* closed by the person */ }
}
