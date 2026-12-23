import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { start } from './state/workspace'
import { setupOffline } from './shell'
import './styles/main.css'
createRoot(document.getElementById('root')!).render(<App />)
void start()
if (import.meta.env.PROD && import.meta.env.MODE === 'production') void setupOffline()
