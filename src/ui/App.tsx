import { createElement, lazy, memo, Suspense, useEffect, useRef, useState, type CSSProperties } from 'react'
import { perf } from '../core/perf.ts'
import { THEMES, THEME_ORDER, type ThemeId } from '../core/themes.ts'
import { ui, useUI, type Tool } from '../core/store.ts'
import { bindPointer } from '../input/pointer.ts'
import { input } from '../input/input.ts'
import { prepareHands, startCamera, stopCamera, video, stats } from '../input/camera.ts'
import { fetchMusic, sound } from '../audio/sound.ts'
import { canRecord, CLIP_SECONDS, dropClip, saveClip, shareable, shareClip, toggleRecording } from '../core/recorder.ts'
import { Help } from './Help.tsx'
import { icons } from './icons.tsx'

const debug = new URLSearchParams(location.search).has('debug')
if (debug) Object.assign(window, { __jaadu: { input, ui, perf, stats, sound } })

const TOOLS: { id: Tool; name: string; hand: string; byHand: string; byPointer: string }[] = [
  { id: 'star', name: 'Star', hand: 'Pinch', byHand: 'Hold the pinch to grow it, let go to set it free', byPointer: 'Press and hold to grow a star, let go to set it free' },
  { id: 'hole', name: 'Black hole', hand: 'Fist', byHand: 'Keep the fist closed to feed it, then open your palm', byPointer: 'Press and hold to feed a black hole' },
  { id: 'nova', name: 'Supernova', hand: 'Open palm', byHand: 'Close and open your palm to fire again', byPointer: 'Press anywhere to set off a supernova' },
  { id: 'stretch', name: 'Stretch', hand: 'Two hands', byHand: 'Pull your hands apart, or turn them', byPointer: 'Drag outward, or spread two fingers' },
]

const enter = (withCamera: boolean) => {
  sound.start()
  ui().set({ entered: true })
  if (withCamera) void startCamera()
}
/** Replay a button pressed on the static first screen. The camera prompt works; sound may wait for the next click. */
export function early() {
  const w = window as unknown as { jaaduReady?: boolean; jaaduEarly?: string }
  w.jaaduReady = true
  if (w.jaaduEarly === 'How to use') ui().set({ help: true })
  else if (w.jaaduEarly) enter(w.jaaduEarly === 'Use my hands')
}
const setTheme = (t: ThemeId) => { ui().set({ theme: t }); sound.setTheme(t) }
const setMuted = (m: boolean) => { ui().set({ muted: m }); sound.setMuted(m) }
const fullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => ui().set({ notice: 'Full screen is not available here.' })) }

function useKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!ui().entered || ui().help || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const onButton = (e.target as HTMLElement).closest?.('button, a, video')
      const k = e.key.toLowerCase()
      if (k === ' ' && !onButton) { e.preventDefault(); input.novaKey = true }
      else if ('1234'.includes(k)) ui().set({ tool: TOOLS[Number(k) - 1].id })
      else if (k === 't') setTheme(THEME_ORDER[(THEME_ORDER.indexOf(ui().theme) + 1) % THEME_ORDER.length])
      else if (k === 'r') toggleRecording()
      else if (k === 'm') setMuted(!ui().muted)
      else if (k === 'h') ui().set({ hidden: !ui().hidden })
      else if (k === 'f') fullscreen()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/** The 3D code is a separate download, requested at once, so the title and buttons never wait for it. */
const engine = import('../gl/Universe.tsx')
const Universe = memo(lazy(() => engine))

const saver = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
/** Fetch the hand tracker while the title is being read. Phones and data savers wait for the button instead. */
function useWarmUp() {
  useEffect(() => {
    if (matchMedia('(pointer: coarse)').matches || saver() || !navigator.mediaDevices?.getUserMedia) return
    let timer = 0
    void engine.then(() => { timer = window.setTimeout(() => void prepareHands().catch(() => {}), 600) }, () => {})
    return () => clearTimeout(timer)
  }, [])
}

export function App() {
  const s = useUI()
  const stage = useRef<HTMLDivElement>(null)
  const [webgl, setWebgl] = useState(true)
  useKeys()
  useWarmUp()
  useEffect(() => bindPointer(stage.current!), [])
  useEffect(() => { const wake = () => { if (ui().entered) sound.start() }; const on = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']   /* phones only accept the end of a touch */
    on.forEach((e) => window.addEventListener(e, wake)); return () => on.forEach((e) => window.removeEventListener(e, wake)) }, [])
  useEffect(() => { if (!saver()) void engine.then(() => fetchMusic('galaxy')).catch(() => {}) }, [])
  useEffect(() => { if (!document.createElement('canvas').getContext('webgl2')) setWebgl(false) }, [])
  useEffect(() => { if (!s.notice) return; const t = setTimeout(() => ui().set({ notice: '' }), 5000); return () => clearTimeout(t) }, [s.notice])
  const [a, b, c] = THEMES[s.theme].css
  const vars = { '--hot': a, '--body': b, '--edge': c } as CSSProperties

  return (
    <div className={`app ${s.entered ? 'in' : ''} ${s.hidden ? 'bare' : ''} ${s.lite ? 'lite' : ''}`} style={vars}>
      <div ref={stage} className="stage">
        {webgl && (
          <Suspense><Universe /></Suspense>
        )}
      </div>
      {!webgl && <p className="fatal">Jaadu Haath needs WebGL 2. Turn on hardware acceleration, or open it in a recent version of Chrome, Edge, Firefox or Safari.</p>}
      {webgl && !s.entered && <Intro />}
      {s.entered && <Hud />}
      {s.clip && <Clip />}
      {s.help && <Help />}
      <p className="notice" role="status">{s.notice}</p>
      {debug && <Meter />}
    </div>
  )
}

function Intro() {
  return (
    <main className="intro">
      <h1><span lang="hi">जादू हाथ</span><span className="latin">Jaadu Haath</span></h1>
      <p className="lead">A universe that moves when your hands do.</p>
      <div className="go">
        <button className="primary" onClick={() => enter(true)}>{icons.hand}Use my hands</button>
        <button className="plain" onClick={() => enter(false)}>Use mouse or touch</button>
        <button className="plain" onClick={() => ui().set({ help: true })}>How to use</button>
      </div>
      <ul className="guide">
        {TOOLS.map((t) => <li key={t.id}>{icons[t.id]}<span><b>{t.hand}</b>{t.name}</span></li>)}
      </ul>
      <p className="small">Camera video is processed on this device and never uploaded.</p>
    </main>
  )
}

function Hud() {
  const s = useUI()
  const byHand = s.camera === 'on' && s.hands > 0
  const lit = s.active ?? (byHand ? null : s.tool)
  const info = TOOLS.find((t) => t.id === lit)
  const hint = s.silent && !s.muted ? 'Tap anywhere to turn the music on'
    : s.camera === 'on' && !s.hands && !s.active ? 'Show a hand to the camera'
    : info ? (byHand ? info.byHand : info.byPointer) : 'Pinch, make a fist, open your palm, or bring in a second hand'
  return (
    <>
      <header className="top">
        <span className="mark" lang="hi">जादू हाथ</span>
        <div className="themes" role="radiogroup" aria-label="Theme">
          {THEME_ORDER.map((id) => (
            <button key={id} role="radio" aria-checked={s.theme === id} onClick={() => setTheme(id)}
              style={{ '--a': THEMES[id].css[0], '--b': THEMES[id].css[1], '--c': THEMES[id].css[2] } as CSSProperties}>
              <i />{THEMES[id].name}
            </button>
          ))}
        </div>
        <div className="tools">
          {createElement('claude-share', { class: 'share' })}
          <button className="icon" aria-label="How to use" title="How to use" onClick={() => ui().set({ help: true })}>{icons.help}</button>
          <button className="icon" aria-label={s.muted ? 'Turn sound on' : 'Mute sound'} title="Sound (M)" onClick={() => setMuted(!s.muted)}>{s.muted ? icons.mute : icons.sound}</button>
          <button className="icon wide-only" aria-label="Full screen" title="Full screen (F)" onClick={fullscreen}>{icons.full}</button>
          <button className="icon" aria-label="Hide controls" title="Hide controls (H)" onClick={() => ui().set({ hidden: true })}>{icons.eye}</button>
        </div>
      </header>

      <div className="bottom">
        <p className="hint" key={hint}>{hint}</p>
        <div className="dock">
          {TOOLS.map((t) => (
            <button key={t.id} className={lit === t.id ? (s.active === t.id ? 'on live' : 'on') : ''} aria-pressed={s.tool === t.id} onClick={() => ui().set({ tool: t.id })}>
              {icons[t.id]}<span>{t.name}</span>
            </button>
          ))}
          {canRecord() && <Record />}
        </div>
      </div>
      <CameraPane />
      {s.hidden && <button className="icon reveal" aria-label="Show controls" onClick={() => ui().set({ hidden: false })}>{icons.eye}</button>}
    </>
  )
}

function Record() {
  const t = useUI((s) => s.recording)
  const L = 2 * Math.PI * 15
  return (
    <button className={`rec ${t !== null ? 'on' : ''}`} title="Record (R)" aria-label={t !== null ? 'Stop recording' : `Record a ${CLIP_SECONDS} second video`} onClick={toggleRecording}>
      <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
        <circle cx="18" cy="18" r="15" className="track" />
        {t !== null && <circle cx="18" cy="18" r="15" className="run" strokeDasharray={L} strokeDashoffset={L * (1 - t / CLIP_SECONDS)} />}
        {t !== null ? <rect x="13" y="13" width="10" height="10" rx="2" /> : <circle cx="18" cy="18" r="9" className="dot" />}
      </svg>
      <span>{t !== null ? `${Math.ceil(CLIP_SECONDS - t)} s left` : 'Record'}</span>
    </button>
  )
}

function CameraPane() {
  const { camera, cameraError, preview, hands, loading } = useUI()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (camera === 'on' && preview) box.current?.appendChild(video) }, [camera, preview])
  if (camera === 'on') return (
    <aside className={`cam ${preview ? '' : 'folded'}`}>
      {preview && <div ref={box} className="view" />}
      <div className="row">
        <span>{hands === 2 ? 'Two hands' : hands ? 'One hand' : 'Camera on'}</span>
        <button onClick={() => ui().set({ preview: !preview })}>{preview ? 'Fold' : 'Show'}</button>
        <button onClick={stopCamera}>Stop</button>
      </div>
    </aside>
  )
  return (
    <aside className="cam folded">
      {cameraError && <p>{cameraError}</p>}
      <div className="row">
        <button disabled={camera === 'starting'} onClick={() => void startCamera()}>
          {icons.hand}{camera === 'starting' ? (loading < 100 ? `Loading hand tracking ${loading}%` : 'Starting the camera…') : cameraError ? 'Try the camera again' : 'Use my hands'}
        </button>
      </div>
    </aside>
  )
}

function Clip() {
  const clip = useUI((s) => s.clip)!
  const save = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    save.current?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') dropClip() }
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc)
  }, [])
  return (
    <div className="sheet" role="dialog" aria-label="Your video">
      <video src={clip.url} autoPlay loop muted playsInline controls />
      <div className="row">
        <button ref={save} className="primary" onClick={() => void saveClip()}>Save video</button>
        {shareable(clip) && <button className="plain" onClick={() => void shareClip()}>Share</button>}
        <button className="plain" onClick={dropClip}>Discard</button>
      </div>
    </div>
  )
}

function Meter() {
  const [t, set] = useState('')
  useEffect(() => { const i = setInterval(() => set(`${perf.fps.toFixed(0)} fps, ${perf.count.toLocaleString()} particles, ${perf.dpr}x, step ${perf.step}, tracking ${stats.trackMs.toFixed(0)} ms ${stats.delegate}`), 500); return () => clearInterval(i) }, [])
  return <output className="meter">{t}</output>
}
