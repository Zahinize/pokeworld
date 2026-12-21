import React from 'react';
import ReactDOM from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import App from './App';
import './styles/global.css';

// DEV: `#portraits` shows the trainer models and renders their portrait PNGs instead of booting the game
const devPortraits = import.meta.env.DEV && window.location.hash === '#portraits';
const DevPortraits = devPortraits ? React.lazy(() => import('./ui/screens/TrainerPortraits')) : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {DevPortraits ? <React.Suspense fallback={null}><DevPortraits /></React.Suspense> : <App />}
    <Analytics />
  </React.StrictMode>,
);
