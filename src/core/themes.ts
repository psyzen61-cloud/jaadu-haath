export type ThemeId = 'galaxy' | 'fire' | 'ocean'

export interface Theme {
  id: ThemeId
  shape: number
  name: string
  hindi: string
  /** hot core, body, edge. Linear light. */
  colors: [number[], number[], number[]]
  /** Same three colours for the interface. */
  css: [string, string, string]
  camera: { pitch: number; distance: number; y: number; drift: number; width: number }
  /** Which plane a hand moves on: the flat disc, or an upright pane facing the viewer. */
  plane: 'disc' | 'facing'
  /** Share of brightness a trail keeps after one second. */
  trail: number
  exposure: number
  bloom: number
}

export const THEMES: Record<ThemeId, Theme> = {
  galaxy: {
    id: 'galaxy', shape: 0, name: 'Galaxy', hindi: 'आकाशगंगा',
    colors: [[1.0, 0.56, 0.16], [0.03, 0.62, 1.0], [1.0, 0.05, 0.56]],
    css: ['#ffc65a', '#35dcff', '#ff4fc3'],
    camera: { pitch: 0.66, distance: 13.6, y: -0.7, drift: 0.018, width: 14 },
    plane: 'disc', trail: 0.02, exposure: 1.45, bloom: 0.6,
  },
  fire: {
    id: 'fire', shape: 1, name: 'Fire', hindi: 'अग्नि',
    colors: [[1.0, 0.62, 0.2], [1.0, 0.17, 0.012], [0.62, 0.012, 0.07]],
    css: ['#ffd27a', '#ff7a2e', '#ff3d5e'],
    camera: { pitch: 0.1, distance: 13.4, y: -0.75, drift: 0.05, width: 8 },
    plane: 'facing', trail: 0.03, exposure: 1.25, bloom: 0.6,
  },
  ocean: {
    id: 'ocean', shape: 2, name: 'Ocean', hindi: 'सागर',
    colors: [[0.55, 1.0, 0.86], [0.0, 0.58, 0.86], [0.05, 0.12, 0.9]],
    css: ['#b8fff0', '#2fd0e6', '#5b7cff'],
    camera: { pitch: 0.5, distance: 12.6, y: -0.6, drift: 0.022, width: 13 },
    plane: 'disc', trail: 0.02, exposure: 2.1, bloom: 0.7,
  },
}
export const THEME_ORDER: ThemeId[] = ['galaxy', 'fire', 'ocean']
