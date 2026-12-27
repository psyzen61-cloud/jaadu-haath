// Self-hosts MediaPipe: copies the wasm runtime out of node_modules and downloads the hand model once.
import { copyFileSync, existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
const out = 'public/mediapipe'
const src = 'node_modules/@mediapipe/tasks-vision/wasm'
const model = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
mkdirSync(out, { recursive: true })
for (const f of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) copyFileSync(`${src}/${f}`, `${out}/${f}`)
const file = `${out}/hand_landmarker.bin`
if (!existsSync(file) || statSync(file).size < 1e6) {
  console.log('Downloading the hand tracking model (about 8 MB)…')
  const r = await fetch(model)
  if (!r.ok) throw new Error(`Model download failed: ${r.status}`)
  writeFileSync(file, Buffer.from(await r.arrayBuffer()))
}
