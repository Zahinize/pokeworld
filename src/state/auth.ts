/**
 * Account state, beside the game save. The auth choice persists in localStorage: 'guest' or { username } — a
 * stored account re-validates in the background via /me and silently degrades to guest-with-a-badge when the
 * network is down. Never blocks play. Every auth change also picks the save the game plays from: each account
 * has its own on a device and the guest another (bindSave; USER RULING 2026-12-08) — and a login or re-validation
 * brings the account's cloud save down when this device has none or an older one (adoptCloudSave, 2026-12-16).
 */
import { create } from 'zustand';
import { apiLogin, apiLogout, apiMe, apiSignup, type SessionData } from '@/net/api';
import { adoptCloudSave, pushStats } from '@/net/sync';
import { setSaveOwner } from '@/persistence';
import { useStore } from './store';

const AUTH_KEY = 'pokeworld:auth:v1';

export type AuthStatus = 'unknown' | 'anon' | 'guest' | 'authed';

interface AuthState {
  status: AuthStatus;
  user: { username: string; displayName: string } | null;
  /** Set when a stored account could not be re-validated (offline). */
  offline: boolean;
  busy: boolean;
  error: string | null;
  init(): void;
  signup(username: string, password: string, displayName: string): Promise<boolean>;
  login(username: string, password: string): Promise<boolean>;
  logout(): Promise<void>;
  playAsGuest(): void;
}

function remember(v: 'guest' | { username: string; displayName: string } | null) {
  try {
    if (v === null) localStorage.removeItem(AUTH_KEY);
    else localStorage.setItem(AUTH_KEY, JSON.stringify(v));
  } catch { /* private mode */ }
}
function recall(): 'guest' | { username: string; displayName: string } | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (v === 'guest') return 'guest';
    if (v && typeof v.username === 'string') return { username: v.username, displayName: String(v.displayName ?? v.username) };
    return null;
  } catch { return null; }
}

/** Point the game at this trainer's save (null = the guest's) and load it: every auth change goes through here. */
function bindSave(username: string | null) {
  setSaveOwner(username);
  useStore.getState().boot();
}

export const useAuth = create<AuthState>((set, get) => ({
  status: 'unknown',
  user: null,
  offline: false,
  busy: false,
  error: null,

  init() {
    const stored = recall();
    bindSave(stored && stored !== 'guest' ? stored.username : null);
    if (stored === 'guest') { set({ status: 'guest' }); return; }
    if (!stored) { set({ status: 'anon' }); return; }
    // optimistic: show the remembered account, re-validate in the background
    set({ status: 'authed', user: stored });
    apiMe().then((r: SessionData | null) => {
      if (r) {
        set({ user: { username: r.user.username, displayName: r.user.displayName }, offline: false });
        adoptCloudSave(r.save); // played elsewhere since this device last saved? take that save
        pushStats(true);
      } else set({ offline: true }); // network down or session expired — keep playing
    });
  },

  async signup(username, password, displayName) {
    set({ busy: true, error: null });
    const r = await apiSignup(username, password, displayName);
    if (!r.ok) { set({ busy: false, error: r.message }); return false; }
    const user = { username: r.user.username, displayName: r.user.displayName };
    remember(user);
    bindSave(user.username); // a new trainer starts from their own, empty save — the guest's progress stays the guest's
    set({ busy: false, status: 'authed', user, offline: false, error: null });
    pushStats(true);
    return true;
  },

  async login(username, password) {
    set({ busy: true, error: null });
    const r = await apiLogin(username, password);
    if (!r.ok) { set({ busy: false, error: r.message }); return false; }
    const user = { username: r.user.username, displayName: r.user.displayName };
    remember(user);
    bindSave(user.username); // this trainer's save on this device (empty if they have never played here)…
    adoptCloudSave(r.save);  // …so the cloud save takes over on a fresh device, or when it is the newer one
    set({ busy: false, status: 'authed', user, offline: false, error: null });
    pushStats(true);
    return true;
  },

  async logout() {
    remember(null);
    bindSave(null);
    set({ status: 'anon', user: null, offline: false, error: null });
    await apiLogout();
  },

  playAsGuest() {
    remember('guest');
    set({ status: 'guest', user: null, error: null });
  },
}));

/** True once the player has made any auth choice (account or guest). */
export const authChoiceMade = () => recall() !== null;
