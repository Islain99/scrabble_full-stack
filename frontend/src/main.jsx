import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { initMonitoring } from './monitoring.js'
import { registerPWA } from './pwa.js'

// Suivi des erreurs (Sentry) : chargé à part, seulement si VITE_SENTRY_DSN est défini
initMonitoring()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {/* Dernier filet : un plantage hors des pages affiche un écran de secours */}
    <ErrorBoundary name="root" fullPage>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

registerPWA()
