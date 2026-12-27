import { createRoot } from 'react-dom/client'
import '@fontsource/yatra-one/400.css'
import '@fontsource/mukta/400.css'
import '@fontsource/mukta/600.css'
import './ui/style.css'
import { App, early } from './ui/App.tsx'

createRoot(document.getElementById('root')!).render(<App />)
early()
