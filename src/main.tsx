import React from 'react';
import ReactDOM from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import App from './App';
import './styles/global.css';
import './styles/theme-deepwater.css'; // every rule scoped to <html data-theme="deepwater">
import { DEEP } from './ui/theme'; // the Deepwater preview (dev only): sets <html data-theme> before the first render

// DEV: `#portraits` shows the trainer models and renders their portrait PNGs instead of booting the game
const devPortraits = import.meta.env.DEV && window.location.hash === '#portraits';
const DevPortraits = devPortraits ? React.lazy(() => import('./ui/screens/TrainerPortraits')) : null;
// DEV: `?theme=deepwater#system` shows the theme's system sheet instead of booting the game
const DevSheet = import.meta.env.DEV && DEEP && window.location.hash === '#system' ? React.lazy(() => import('./ui/screens/DeepSpecimen')) : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {DevSheet ? <React.Suspense fallback={null}><DevSheet /></React.Suspense> : DevPortraits ? <React.Suspense fallback={null}><DevPortraits /></React.Suspense> : <App />}
    <Analytics />
  </React.StrictMode>,
);
