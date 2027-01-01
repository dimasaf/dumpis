import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { start } from './state/workspace'
import { setupOffline } from './shell'
import './styles/main.css'
import { AccountCallback } from './components/AccountCallback'

const callback = new URLSearchParams(location.search).has('auth')
createRoot(document.getElementById('root')!).render(callback ? <AccountCallback /> : <App />)
if (!callback) void start()
if (import.meta.env.PROD && import.meta.env.MODE === 'production') void setupOffline()
