import React from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import '@fontsource/atkinson-hyperlegible-next/400.css'
import '@fontsource/atkinson-hyperlegible-next/500.css'
import '@fontsource/atkinson-hyperlegible-next/700.css'
import '@fontsource/atkinson-hyperlegible-next/800.css'
import '@fontsource/atkinson-hyperlegible-mono/500.css'
import './index.css'
import App from './App.jsx'
import { AppProvider } from './lib/store.jsx'

try { if (localStorage.getItem('sijil-hc') === '1') document.documentElement.classList.add('hc') } catch {}

createRoot(document.getElementById('root')).render(
  <AppProvider>
    <HashRouter>
      <App />
    </HashRouter>
  </AppProvider>
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))
}
