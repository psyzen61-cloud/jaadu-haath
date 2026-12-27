import { create } from 'zustand'
import type { ThemeId } from './themes.ts'

export type Tool = 'star' | 'hole' | 'nova' | 'stretch'
export type CameraState = 'off' | 'starting' | 'on' | 'failed'

interface UI {
  entered: boolean
  theme: ThemeId
  tool: Tool
  /** What is happening in the scene right now, from a hand or a pointer. */
  active: Tool | null
  camera: CameraState
  cameraError: string
  /** Hand tracker download, 0 to 100. */
  loading: number
  /** Set when the device struggles: the interface drops its blur. */
  lite: boolean
  hands: number
  preview: boolean
  muted: boolean
  /** The browser is blocking sound until the next tap. */
  silent: boolean
  hidden: boolean
  help: boolean
  recording: number | null
  clip: { url: string; blob: Blob; name: string } | null
  notice: string
  set: (p: Partial<UI>) => void
}
export const useUI = create<UI>((set) => ({
  entered: false, theme: 'galaxy', tool: 'star', active: null,
  camera: 'off', cameraError: '', loading: 0, lite: false, hands: 0, preview: true,
  muted: false, silent: false, hidden: false, help: false, recording: null, clip: null, notice: '', set,
}))
export const ui = () => useUI.getState()
