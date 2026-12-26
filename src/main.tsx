import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { registerServiceWorker } from './lib/serviceWorkerRegistration'
import logger from './lib/logger'

// Remove data that earlier versions of the app saved in this browser under other names.
for (const key of Object.keys(localStorage))
  if (/^(?!acadex)[a-z]+[_-](cache_|auth_session$|last_sync_timestamp$|push_token$|assistant-history$|exam-theme$|cookie-consent)/.test(key))
    localStorage.removeItem(key);

const rootEl = document.getElementById("root")

if (!rootEl) {
  throw new Error('Missing #root element')
}

void import('./App.tsx')
  .then(({ default: App }) => {
    createRoot(rootEl).render(
      <StrictMode>
        <App />
      </StrictMode>
    )
  })
  .catch((err) => {
    logger.error(err)
    rootEl.innerHTML = `
      <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:1.5rem;font-family:system-ui,sans-serif;">
        <p style="max-width:24rem;">The app failed to load. Check the browser console for details.</p>
      </div>`
  })

registerServiceWorker()
