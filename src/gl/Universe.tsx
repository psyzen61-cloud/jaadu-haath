import { useEffect, useRef } from 'react'
import { createRoot } from '@react-three/fiber'
import { WebGLRenderer } from 'three'
import { Engine } from './Engine.tsx'
import { baseDpr } from './quality.ts'
import { setCanvas } from '../core/recorder.ts'
import { director } from '../core/director.ts'

/** Mounts the R3F root directly instead of <Canvas>, which would register, and download, all of three.js. */
export default function Universe() {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current!, canvas = document.createElement('canvas')
    el.appendChild(canvas); setCanvas(canvas)
    if ('__jaadu' in window) Object.assign(window.__jaadu as object, { director })
    const root = createRoot(canvas)
    let gone = false, fit: ResizeObserver | undefined
    void (async () => {
      await root.configure({
        flat: true, linear: true, dpr: baseDpr(el.clientWidth, el.clientHeight),
        size: { width: el.clientWidth, height: el.clientHeight, top: 0, left: 0 },
        camera: { fov: 50, near: 0.1, far: 120, position: [0, 10, 16] },
        gl: () => {
          const gl = new WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' })
          gl.autoClear = false
          return gl
        },
      })
      if (gone) return
      const store = root.render(<Engine />)
      fit = new ResizeObserver(() => { if (el.clientWidth && el.clientHeight) store.getState().setSize(el.clientWidth, el.clientHeight) })
      fit.observe(el)
    })()
    return () => { gone = true; fit?.disconnect(); root.unmount(); canvas.remove() }
  }, [])
  return <div ref={box} className="universe" />
}
