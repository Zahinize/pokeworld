/**
 * Account state, beside the game save. The auth choice persists in localStorage: 'guest' or { username } — a
 * stored account re-validates in the background via /me and silently degrades to guest-with-a-badge when the
 * network is down. Never blocks play. Every auth change also picks the save the game plays from: each account
 * has its own on a device and the guest another (bindSave; USER RULING 2026-12-08) — and a login or re-validation
 * brings the account's cloud save down when this device has none or an older one (adoptCloudSave, 2026-12-16).
 */
import { DEV_HOOKS } from '@/devHooks';
import { create } from 'zustand';
import { apiGoogleRegister, apiGoogleStart, apiLogin, apiLogout, apiMe, apiSignup, type SessionData } from '@/net/api';
import { forgetGoogleChoice } from '@/net/google';
import { adoptCloudSave, pushStats } from '@/net/sync';
import { resetGame, setSaveOwner } from '@/persistence';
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
  /** A Google sign-in waiting for its trainer name (USER REQUEST 2026-12-20: a new Google user picks a username). */
  pendingGoogle: { ticket: string; suggest: string; name: string } | null;
  init(): void;
  /** The Google button's ID token: 'done' = signed in, 'register' = pick a trainer name (pendingGoogle set), 'failed' = see error. */
  googleSignIn(credential: string): Promise<'done' | 'register' | 'failed'>;
  /** The second Google step: claim the trainer name. */
  googleRegister(username: string, displayName: string): Promise<boolean>;
  cancelGoogle(): void;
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

/** A local save may be this much older than its account before it counts as a leftover (device clocks drift). */
const SAVE_BEFORE_ACCOUNT_SLACK_MS = 60 * 60 * 1000;

/** Point the game at this trainer's save (null = the guest's) and load it: every auth change goes through here.
 *  `accountCreatedAt` (the server's clock) lets a login reject a leftover: an account's save is created at sign-up or
 *  later, so a save under that name that is OLDER than the account belonged to some earlier account of the same name
 *  (a wiped dev store, a deleted trainer) and is discarded — the account's own cloud save is adopted right after
 *  (BUG 2026-12-21: @zahingamer, deleted and re-made, logged back into the old trainer's 1,241 catches). */
function bindSave(username: string | null, accountCreatedAt?: number) {
  setSaveOwner(username);
  useStore.getState().boot();
  const after = useStore.getState(); // the state AS BOOTED (a zustand snapshot taken before boot() would be stale)
  if (username && accountCreatedAt && after.loadStatus !== 'new' && after.save.createdAt + SAVE_BEFORE_ACCOUNT_SLACK_MS < accountCreatedAt) {
    resetGame();
    after.boot();
  }
}
/** A brand-new account starts from NOTHING: the server just confirmed the name was free, so whatever this device holds
 *  under that name is a leftover of some earlier account (a wiped dev store, a deleted trainer) — it must not become the
 *  new trainer's progress, nor be pushed up as their cloud save (BUG 2026-12-20: a Google sign-up inherited 1,233 catches). */
function bindFreshSave(username: string) {
  setSaveOwner(username);
  resetGame();
  useStore.getState().boot();
}

export const useAuth = create<AuthState>((set, get) => ({
  status: 'unknown',
  user: null,
  offline: false,
  busy: false,
  error: null,
  pendingGoogle: null,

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
        if (r.user.createdAt) bindSave(r.user.username, r.user.createdAt); // a leftover save older than the account goes now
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
    bindFreshSave(user.username); // a new trainer starts from their own, EMPTY save — the guest's progress stays the guest's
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
    bindSave(user.username, r.user.createdAt); // this trainer's save on this device (empty if they have never played here, or if what is here predates the account)…
    adoptCloudSave(r.save);  // …so the cloud save takes over on a fresh device, or when it is the newer one
    set({ busy: false, status: 'authed', user, offline: false, error: null });
    pushStats(true);
    return true;
  },

  async googleSignIn(credential) {
    set({ busy: true, error: null, pendingGoogle: null });
    const r = await apiGoogleStart(credential);
    if (r.kind === 'error') { set({ busy: false, error: r.message }); return 'failed'; }
    if (r.kind === 'register') { set({ busy: false, pendingGoogle: { ticket: r.ticket, suggest: r.suggest, name: r.name } }); return 'register'; }
    const user = { username: r.user.username, displayName: r.user.displayName };
    remember(user);
    bindSave(user.username, r.user.createdAt); // as login: this trainer's save on this device, never a leftover older than the account…
    adoptCloudSave(r.save);  // …and the cloud save when it is the newer one
    set({ busy: false, status: 'authed', user, offline: false, error: null });
    pushStats(true);
    return 'done';
  },

  async googleRegister(username, displayName) {
    const pending = get().pendingGoogle;
    if (!pending) return false;
    set({ busy: true, error: null });
    const r = await apiGoogleRegister(pending.ticket, username, displayName);
    if (!r.ok) { set({ busy: false, error: r.message }); return false; }
    const user = { username: r.user.username, displayName: r.user.displayName };
    remember(user);
    bindFreshSave(user.username); // as signup: a new trainer starts from their own, EMPTY save
    set({ busy: false, status: 'authed', user, offline: false, error: null, pendingGoogle: null });
    pushStats(true);
    return true;
  },

  cancelGoogle() { set({ pendingGoogle: null, error: null }); },

  async logout() {
    remember(null);
    bindSave(null);
    forgetGoogleChoice();
    set({ status: 'anon', user: null, offline: false, error: null, pendingGoogle: null });
    await apiLogout();
  },

  playAsGuest() {
    remember('guest');
    set({ status: 'guest', user: null, error: null });
  },
}));

/** True once the player has made any auth choice (account or guest). */
export const authChoiceMade = () => recall() !== null;

if (typeof window !== 'undefined' && DEV_HOOKS) (window as any).pwAuth = useAuth; // DEV handle, like window.pw
