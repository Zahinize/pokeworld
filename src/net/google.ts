/**
 * The Google Identity Services button (USER REQUEST 2026-12-20): the script loads on demand the first time a
 * sign-in form shows, the official button is rendered into a host element, and its ID token goes to the auth
 * store. Nothing here runs when VITE_GOOGLE_CLIENT_ID is unset (the dev default): the forms then simply have
 * no Google button. No One Tap prompt — the button is the only entry.
 */
// `import.meta.env` is Vite's; the Node bundles (npm run check / sim) that reach this module through the store have none
export const GOOGLE_CLIENT_ID: string = ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GOOGLE_CLIENT_ID ?? '').trim();
export const googleEnabled = () => GOOGLE_CLIENT_ID.length > 0;

interface GsiButtonOptions {
  type?: 'standard' | 'icon'; theme?: 'outline' | 'filled_blue' | 'filled_black'; size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin'; shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  logo_alignment?: 'left' | 'center'; width?: number; locale?: string;
}
interface GsiId {
  initialize(cfg: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: 'popup' | 'redirect'; auto_select?: boolean; cancel_on_tap_outside?: boolean; itp_support?: boolean; use_fedcm_for_button?: boolean }): void;
  renderButton(el: HTMLElement, opts: GsiButtonOptions): void;
  disableAutoSelect(): void;
}
declare global { interface Window { google?: { accounts?: { id?: GsiId } } } }

const SRC = 'https://accounts.google.com/gsi/client';
let loading: Promise<GsiId | null> | null = null;

/** The GIS `google.accounts.id` namespace, loading the script once (null offline or when blocked). */
export function loadGoogle(): Promise<GsiId | null> {
  if (!googleEnabled()) return Promise.resolve(null);
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  return (loading ??= new Promise((resolve) => {
    const done = () => resolve(window.google?.accounts?.id ?? null);
    const s = document.createElement('script');
    s.src = SRC; s.async = true; s.defer = true;
    s.onload = done;
    s.onerror = () => { loading = null; resolve(null); };
    document.head.appendChild(s);
    setTimeout(() => resolve(window.google?.accounts?.id ?? null), 8000);
  }));
}

let onCredential: ((credential: string) => void) | null = null;
/** initialize() must run once per PAGE: the flag lives on the window so a hot reload of this module does not call it again. */
const initFlag = window as Window & { __pwGsiInit?: boolean };

/** Render the Google button into `host` (a block element; the button takes its width, ≤ 400 px). Resolves false when GIS is unavailable. */
export async function renderGoogleButton(host: HTMLElement, text: GsiButtonOptions['text'], cb: (credential: string) => void): Promise<boolean> {
  const id = await loadGoogle();
  if (!id || !host.isConnected) return false;
  onCredential = cb; // one live form at a time; the latest render wins the callback
  if (!initFlag.__pwGsiInit) {
    // the classic popup flow, not FedCM for the button: it does not depend on the browser's third-party sign-in setting
    id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => onCredential?.(r.credential), ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true, itp_support: true, use_fedcm_for_button: false });
    initFlag.__pwGsiInit = true;
  }
  // GIS attaches its iframe a tick after renderButton returns, so a render goes into its own wrapper: a later call
  // (React's dev-mode double effect, a tab change) replaces the wrapper and a late iframe lands in a detached node
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';
  host.replaceChildren(wrap);
  id.renderButton(wrap, { type: 'standard', theme: 'filled_black', size: 'large', shape: 'pill', text, logo_alignment: 'left', width: Math.min(400, Math.max(200, Math.floor(host.clientWidth || 320))) });
  return true;
}

/** After a logout: the next Google sign-in asks which account again. */
export const forgetGoogleChoice = () => { try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* not loaded */ } };
