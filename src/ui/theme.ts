/**
 * "Deepwater" — PokeWorld's look (USER RULING 2026-12-25: "The new theme looks great! Let's apply it everywhere").
 *
 * It is on for everyone. The look before it stays reachable in DEV builds only, as a safety net while the full pass
 * settles: `?theme=classic` turns Deepwater off for this tab (kept across reloads in sessionStorage), `?theme=deepwater`
 * turns it back on. With it on, <html data-theme="deepwater"> is set and src/styles/theme-deepwater.css (every rule of
 * which is scoped to that attribute) restyles the game; the screens that were rebuilt for it branch on `DEEP`.
 */
const KEY = 'pw-theme';

function classic(): boolean {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(window.location.search).get('theme');
  try {
    if (q === 'classic' || q === 'off') sessionStorage.setItem(KEY, 'classic');
    else if (q !== null) sessionStorage.removeItem(KEY);
    return sessionStorage.getItem(KEY) === 'classic';
  } catch { return q === 'classic' || q === 'off'; }
}

/** Is Deepwater on? Always in production; in dev unless `?theme=classic`. Fixed for the life of the page. */
export const DEEP: boolean = import.meta.env.DEV ? !classic() : true;

if (DEEP && typeof document !== 'undefined') document.documentElement.dataset.theme = 'deepwater';
