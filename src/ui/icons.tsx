import type { ReactNode } from 'react'
const I = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
export const icons = {
  star: <I><path d="M12 2.5c.5 5.6 3.9 9 9.5 9.5-5.6.5-9 3.9-9.5 9.5-.5-5.6-3.9-9-9.5-9.5 5.6-.5 9-3.9 9.5-9.500z" /></I>,
  hole: <I><circle cx="12" cy="12" r="4.2" fill="currentColor" /><path d="M4.5 15.500C1.8 18.3 1.4 20.7 3 21.300c2.4.9 8-2 12.4-6.300C19.9 10.5 22.6 5 21.2 3.200c-1-1.2-3.2-.6-5.7 1.2" /></I>,
  nova: <I><circle cx="12" cy="12" r="2.2" /><path d="M12 2.500v4M12 17.500v4M2.5 12h4M17.5 12h4M5.3 5.300l2.8 2.800M15.9 15.900l2.8 2.800M18.7 5.300l-2.8 2.800M8.1 15.900l-2.8 2.8" /></I>,
  stretch: <I><ellipse cx="12" cy="12" rx="5" ry="2.6" /><path d="M5 12H1.800M4 9.8 1.8 12 4 14.200M19 12h3.200M20 9.800l2.2 2.2-2.2 2.2" /></I>,
  sound: <I><path d="M4 9.500v5h3.500L12 18.500v-13L7.5 9.500zM15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.500a7.8 7.8 0 0 1 0 11" /></I>,
  mute: <I><path d="M4 9.500v5h3.500L12 18.500v-13L7.5 9.500zM16 9.800l4.5 4.500M20.5 9.8 16 14.3" /></I>,
  full: <I><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></I>,
  eye: <I><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.6" /></I>,
  hand: <I><path d="M8 12.500V5.300a1.5 1.5 0 0 1 3 0V11V3.800a1.5 1.5 0 0 1 3 0V11 5.300a1.5 1.5 0 0 1 3 0v8.200c0 4.5-2.2 7.5-6 7.5-3 0-4.5-1.5-6-4.300l-1.7-3.200c-.8-1.5 1-2.7 2.2-1.500z" /></I>,
  help: <I><path d="M8.5 9a3.5 3.5 0 1 1 5.2 3.1c-1.2.7-1.7 1.3-1.7 2.6" /><circle cx="12" cy="18.3" r=".6" fill="currentColor" /></I>,
  close: <I><path d="M6 6l12 12M18 6 6 18" /></I>,
}
