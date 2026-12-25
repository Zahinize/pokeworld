/**
 * "Deepwater" — PokeWorld's dark theme, in PREVIEW (USER REQUEST 2026-12-25).
 *
 * A dev-only switch: `?theme=deepwater` turns it on for this tab (kept across reloads in sessionStorage),
 * `?theme=off` turns it off. With it on, <html data-theme="deepwater"> is set, the theme's stylesheet and its serif
 * are loaded, and the four previewed pages (Landing, Menu, Profile, Leaderboard) render in the new look. With it off
 * — and always in a production build — nothing here runs and those pages are exactly as before.
 */
const KEY = 'pw-theme';

function read(): boolean {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(window.location.search).get('theme');
  try {
    if (q === 'deepwater') sessionStorage.setItem(KEY, q);
    else if (q !== null) sessionStorage.removeItem(KEY);
    return sessionStorage.getItem(KEY) === 'deepwater';
  } catch { return q === 'deepwater'; }
}

/** Is the Deepwater preview on? Fixed for the life of the page. */
export const DEEP: boolean = import.meta.env.DEV && read();

if (import.meta.env.DEV && DEEP) {
  document.documentElement.dataset.theme = 'deepwater';
  void import('../styles/theme-deepwater.css');
  // the titles' serif — fetched only when the preview is on
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400..700&display=swap';
  document.head.appendChild(link);
}
