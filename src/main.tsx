import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './index.css'
import App from './App.tsx'
import { loadPreferences } from './game/profile/settings'
import { loadBorders } from './geo/borders'
import { loadGeoData } from './geo/facts'
import { preloadDayTexture } from './globe/textures'
import { AppCrashed, ErrorBoundary } from './ui/ErrorBoundary'

// Start fetching the 3D scene, geography data, borders and Earth texture immediately in parallel
// with app boot so they do not wait behind React mount or WebGL context setup.
void import('./app/GlobeView')
void loadGeoData().catch(() => {})
preloadDayTexture()
if (loadPreferences().showBorders) void loadBorders().catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary fallback={({ id, reset }) => <AppCrashed id={id} reset={reset} />}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
