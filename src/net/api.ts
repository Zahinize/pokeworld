/**
 * Thin client for the account/leaderboard API. Every call soft-fails: a typed result or
 * null, never a throw — the game must keep playing with the network down.
 */
import type { FrameId, ProfileAvatar, Profile } from '@/data/frames';

export interface ApiUser { username: string; displayName: string; /** When the account was created (ms epoch); absent from older servers. */ createdAt?: number; stats?: unknown }
/** The account's cloud save as the server holds it: the raw save object and when that device last wrote it. */
export interface CloudSave { at: number; data: unknown }
/** A session response: the user and their cloud save (null until a device has synced one). */
export interface SessionData { user: ApiUser; save: CloudSave | null }
/** The framed avatar drawn on a leaderboard row. */
export type RowAvatar = ProfileAvatar & { frame: FrameId };
export interface LeaderboardRow {
  username: string; displayName: string; value: number; detail?: string;
  /** The Catchers boards: the party (≤ 6 species tokens) fielded when that boss was last caught — drawn as portraits. */
  party?: string[];
  /** The trainer's profile avatar + frame, when they have set one. */
  avatar?: RowAvatar;
}
/** The global boards. Values are counts. */
export type GlobalBoardKey = 'topCatchers' | 'levelCompletion' | 'kyogre' | 'wailord' | 'shinyHunters' | 'speciesCollectors';
/** One level's boards. `fastestDive` is seconds; the rest are counts. */
export type LevelBoardKey = 'fastestDive' | 'fewestBalls' | 'flawless' | 'biggestHaul';
export interface LeaderboardData {
  generatedAt: number;
  boards: Partial<Record<GlobalBoardKey, LeaderboardRow[]>>;
  /** Keyed by level id ('1'..'4'). Absent from older server responses. */
  levels?: Record<string, Partial<Record<LevelBoardKey, LeaderboardRow[]>>>;
}
export type BoardKey = GlobalBoardKey | LevelBoardKey;
/** One board in full (`GET /api/leaderboard?board=`): up to 100 rows, how many trainers are on it, and the viewer's own rank. */
export interface BoardData { generatedAt: number; board: BoardKey; level?: number; rows: LeaderboardRow[]; total: number; me?: { rank: number; value: number } }
/** A partner's synced career line and the public stats a profile page reads (mirrors the server's UserStats). */
export interface CareerPartner { t: string; dealt: number; kos: number; dives: number }
export interface PublicStats {
  totalCaught: number; distinctSpecies: number; shinyCaught: number; completedLevels: number[]; bestTimes: Record<string, number>;
  kyogreCaught: number; wailordCaught: number; levels: Record<string, { flawless: number; bestBalls: number; bestHaul: number }>;
  bossParties?: { kyogre?: string[]; wailord?: string[] };
  bossCatches?: { kyogre?: { party: string[]; at: number }[]; wailord?: { party: string[]; at: number }[] };
  caught?: string[];
  career?: { damageDealt: number; kos: number; dives: number; partners: CareerPartner[]; moves: { m: string; n: number }[] };
  profile?: Profile;
}
export interface PublicProfile { username: string; displayName: string; createdAt: number; title: string; stats: PublicStats }

export type AuthResult = ({ ok: true } & SessionData) | { ok: false; message: string };

async function req(path: string, init?: RequestInit, keepalive = false): Promise<{ status: number; json: any } | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 6000);
  try {
    // keepalive: a push fired as the page hides may outlive it (the browser caps such bodies at 64 KB; a save is far smaller)
    const r = await fetch(path, { ...init, credentials: 'same-origin', signal: ctl.signal, keepalive, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
    return { status: r.status, json: await r.json().catch(() => null) };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const cloudSaveOf = (v: unknown): CloudSave | null =>
  v && typeof v === 'object' && typeof (v as CloudSave).at === 'number' && (v as CloudSave).data ? { at: (v as CloudSave).at, data: (v as CloudSave).data } : null;

const authCall = async (path: string, body: unknown): Promise<AuthResult> => {
  const r = await req(path, { method: 'POST', body: JSON.stringify(body) });
  if (!r) return { ok: false, message: 'Network unavailable — try again, or play as Guest.' };
  if (r.json?.user) return { ok: true, user: r.json.user, save: cloudSaveOf(r.json.save) };
  return { ok: false, message: r.json?.message ?? 'Something went wrong — try again.' };
};

export const apiSignup = (username: string, password: string, displayName: string) =>
  authCall('/api/auth/signup', { username, password, displayName });
export const apiLogin = (username: string, password: string) =>
  authCall('/api/auth/login', { username, password });
export const apiLogout = () => req('/api/auth/logout', { method: 'POST' });
/** What the Google button's ID token yields: a session (a linked trainer), or the ticket for the choose-a-name step (a new one). */
export type GoogleStart = ({ kind: 'session' } & SessionData) | { kind: 'register'; ticket: string; suggest: string; name: string } | { kind: 'error'; message: string };
export const apiGoogleStart = async (credential: string): Promise<GoogleStart> => {
  const r = await req('/api/auth/google', { method: 'POST', body: JSON.stringify({ credential }) });
  if (!r) return { kind: 'error', message: 'Network unavailable — try again, or play as Guest.' };
  if (r.json?.register === true && typeof r.json.ticket === 'string') return { kind: 'register', ticket: r.json.ticket, suggest: String(r.json.suggest ?? ''), name: String(r.json.name ?? '') };
  if (r.json?.user) return { kind: 'session', user: r.json.user, save: cloudSaveOf(r.json.save) };
  return { kind: 'error', message: r.json?.message ?? 'Google sign-in failed — try again.' };
};
/** Is a trainer name free? 'unknown' when the network is down (the server still decides at submit). */
export const apiUsernameFree = async (username: string): Promise<'free' | 'taken' | 'invalid' | 'unknown'> => {
  const r = await req(`/api/auth/username?u=${encodeURIComponent(username)}`);
  if (!r || (r.status !== 200 && r.status !== 400)) return 'unknown';
  if (r.json?.valid === false) return 'invalid';
  return r.json?.available ? 'free' : 'taken';
};
/** The second Google step: claim a trainer name with the ticket. */
export const apiGoogleRegister = (ticket: string, username: string, displayName: string) =>
  authCall('/api/auth/google', { ticket, username, displayName });
export const apiMe = async (): Promise<SessionData | null> => {
  const r = await req('/api/auth/me');
  return r?.json?.user ? { user: r.json.user, save: cloudSaveOf(r.json.save) } : null;
};
export const apiPushStats = (snapshot: unknown, keepalive = false) => req('/api/stats', { method: 'POST', body: JSON.stringify(snapshot) }, keepalive);
export const apiLeaderboard = async (): Promise<LeaderboardData | null> => {
  const r = await req('/api/leaderboard');
  return r?.status === 200 ? (r.json as LeaderboardData) : null;
};
export const apiBoard = async (key: BoardKey, level?: number): Promise<BoardData | null> => {
  const r = await req(`/api/leaderboard?board=${encodeURIComponent(key)}${level === undefined ? '' : `&level=${level}`}`);
  return r?.status === 200 ? (r.json as BoardData) : null;
};
/** Another trainer's public card; `status` 404 = no such trainer, 0 = network. */
export const apiProfile = async (username: string): Promise<{ ok: true; user: PublicProfile } | { ok: false; status: number }> => {
  const r = await req(`/api/profile?u=${encodeURIComponent(username)}`);
  if (!r) return { ok: false, status: 0 };
  return r.status === 200 && r.json?.user ? { ok: true, user: r.json.user as PublicProfile } : { ok: false, status: r.status };
};
