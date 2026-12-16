/**
 * The welcome card: one place to play as a guest, log in or sign up — and, for a returning trainer, the
 * resume/dive button with the menu and leaderboard a tap away. `mode: 'landing'` is the start page (the
 * hero button dives); `mode: 'auth'` is the sign-in screen reached from the menus (done → `onDone`).
 * The game never blocks on this card's network: guests keep everything local.
 */
import { useEffect, useState, type FormEvent, useRef, type PointerEvent } from 'react';
import { useStore } from '@/state/store';
import { useAuth } from '@/state/auth';
import { apiLeaderboard, type LeaderboardData } from '@/net/api';
import { deriveCounts, ownAvatar } from '@/net/sync';
import { GLOBAL_BOARDS, SPECIES_TOTAL, fmtValue } from '../screens/boards';
import { getTrainer } from '@/data/trainers';
import { SITE } from '@/data/site';
import { nextLevelId } from '@/state/nextLevel';
import { Audio } from '@/audio/AudioManager';
import { RankBadge, Avatar } from './common';
import { Ic, Zap, Save, Trophy, Play, Home, LogOut, Waves, User, ChevronRight } from './icons';
import { DEX_SIZE } from '@/data/species';
import { LEVELS } from '@/data/levels';
import { seasonActive } from '@/data/season';

type Tab = 'play' | 'login' | 'signup';
const PERK_ICON = { zap: Zap, save: Save, trophy: Trophy } as const;

let boardsOnce: Promise<LeaderboardData | null> | null = null;
/** The leaderboard bundle, fetched once per page load (soft-fails to null offline). */
const boards = () => (boardsOnce ??= apiLeaderboard().catch(() => null));
/** How long each board stays on the landing card's carousel. */
const SLIDE_MS = 6000;
const N_SPECIES = DEX_SIZE;
const N_LEVELS = LEVELS.filter((l) => l.status === 'playable').length;

export function AuthCard({ mode, onPlay, onResume, onDone }: {
  mode: 'landing' | 'auth';
  onPlay?: (levelId: number) => void;
  onResume?: () => void;
  onDone?: () => void;
}) {
  const save = useStore((s) => s.save);
  const setScreen = useStore((s) => s.setScreen);
  const { status, user, busy, error, signup, login, logout, playAsGuest } = useAuth();
  const [tab, setTab] = useState<Tab>(mode === 'auth' ? 'login' : 'play');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const openProfile = useStore((s) => s.openProfile);
  const [lb, setLb] = useState<LeaderboardData | null>(null);
  useEffect(() => { let on = true; boards().then((d) => { if (on) setLb(d); }); return () => { on = false; }; }, []);

  const trainer = getTrainer(save.trainer?.id);
  const run = save.currentRun && save.currentRun.total > 0 ? save.currentRun : null;
  const { id: nextId, worldDone } = nextLevelId(save);
  const caughtSpecies = deriveCounts(save).distinctSpecies; // distinct species: a shiny form is the same species (USER FEEDBACK 2026-12-13: "110 / 103")
  const name = (status === 'authed' && user?.displayName) || trainer?.name || 'Trainer';
  const greeting = status === 'anon' ? 'Welcome, Trainer!' : `Welcome back, ${name}!`;

  /** The hero button: guests are made on the spot, a first-timer picks a trainer, a run resumes, otherwise the next level. */
  const dive = () => {
    Audio.init(); Audio.uiConfirm();
    if (useAuth.getState().status === 'anon') playAsGuest();
    const s = useStore.getState(); // the store as it is NOW, not this render's: a login just above may have adopted the cloud save
    if (!s.save.trainer) { s.setScreen('trainer'); return; }
    const liveRun = s.save.currentRun && s.save.currentRun.total > 0 ? s.save.currentRun : null;
    if (liveRun) onResume?.(); else onPlay?.(nextLevelId(s.save).id);
  };
  const hero = status === 'anon' ? { label: 'Dive in as a guest', icon: Waves, badge: '' }
    : run ? { label: `Resume Level ${run.levelId}`, icon: Play, badge: `${run.caught} / ${run.total}` }
    : { label: worldDone ? 'Replay Level 1' : `Dive in · Level ${nextId}`, icon: Waves, badge: '' };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    Audio.init(); Audio.uiConfirm();
    const ok = tab === 'signup'
      ? await signup(username.trim(), password, displayName.trim() || username.trim())
      : await login(username.trim(), password);
    if (!ok) return;
    if (mode === 'auth') onDone?.(); else dive();
  };
  const pick = (t: Tab) => { Audio.uiClick(); setTab(t); };
  const toLeaderboard = () => { Audio.uiClick(); setScreen('leaderboard'); };

  const tabs: { id: Tab; label: string }[] = mode === 'auth'
    ? [{ id: 'login', label: 'Log in' }, { id: 'signup', label: 'Sign up' }]
    : status === 'authed' ? []
    : [{ id: 'play', label: status === 'anon' ? 'Guest' : 'Play' }, { id: 'login', label: 'Log in' }, { id: 'signup', label: 'Sign up' }];

  return (
    <div className={`auth-card glass strong ${mode} ${seasonActive() ? 'festive' : ''}`}>
      <div className="auth-ribbon"><span className="pokeball-icon" aria-hidden /> <span>{greeting}</span></div>
      {tabs.length > 0 && (
        <div className="pill-tabs" role="tablist">
          {tabs.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={`pill ${tab === t.id ? 'on' : ''}`} onClick={() => pick(t.id)}>{t.label}</button>)}
        </div>
      )}

      {tab === 'play' && mode === 'landing' && (
        <div className="auth-body">
          {status === 'anon' ? (
            <ul className="perks">
              {SITE.perks.map((p) => <li key={p.text}><span className="perk-ic"><Ic icon={PERK_ICON[p.icon]} size={15} /></span>{p.text}</li>)}
            </ul>
          ) : (
            <div className="row between wrap trainer-chip">
              <button type="button" className="row card-chip" onClick={() => { Audio.uiClick(); openProfile(null); }} title="Your trainer card">
                <Avatar avatar={ownAvatar(save)} frame={save.profile.frame} size={42} />
                <div>
                  <div className="chip-name">{name}{status === 'guest' && <span className="badge" style={{ marginLeft: 8 }}>Guest</span>}</div>
                  <div className="muted small">{caughtSpecies} / {N_SPECIES} caught · Level {Math.min(save.progression.unlockedLevel, N_LEVELS)} of {N_LEVELS}</div>
                  <div className="chip-bar" role="progressbar" aria-valuemin={0} aria-valuemax={N_SPECIES} aria-valuenow={caughtSpecies}><i style={{ width: `${Math.max(2, Math.round((caughtSpecies / N_SPECIES) * 100))}%` }} /></div>
                </div>
              </button>
              {status === 'authed' && <button className="btn ghost" style={{ minHeight: 34, padding: '0 12px', fontSize: 13 }} onClick={() => { Audio.uiClick(); void logout(); }}><Ic icon={LogOut} size={14} /> Log out</button>}
            </div>
          )}
          <button className="btn primary big block start-btn" onClick={dive} autoFocus>
            <Ic icon={hero.icon} size={20} /> {hero.label}
            {hero.badge && <span className="badge hero-badge">{hero.badge}</span>}
          </button>
          {status !== 'anon' && (
            <div className="row" style={{ gap: 8 }}>
              <button className="btn ghost block" onClick={() => { Audio.uiClick(); setScreen('menu'); }}><Ic icon={Home} size={15} /> Menu</button>
              <button className="btn ghost block" onClick={toLeaderboard}><Ic icon={Trophy} size={15} /> Leaderboard</button>
            </div>
          )}
        </div>
      )}

      {(tab === 'login' || tab === 'signup') && (
        <form className="auth-body" onSubmit={(e) => { void submit(e); }}>
          <input className="text-input" placeholder={tab === 'signup' ? 'Trainer name (3–20 letters, numbers, _)' : 'Trainer name'} value={username} autoFocus
            autoComplete="username" onChange={(e) => setUsername(e.target.value)} />
          <input className="text-input" placeholder={tab === 'signup' ? 'Password (8+ characters)' : 'Password'} type="password" value={password}
            autoComplete={tab === 'signup' ? 'new-password' : 'current-password'} onChange={(e) => setPassword(e.target.value)} />
          {tab === 'signup' && (
            <input className="text-input" placeholder="Display name (optional — shown on the leaderboard)" value={displayName}
              onChange={(e) => setDisplayName(e.target.value)} maxLength={24} />
          )}
          {error && <div className="small" style={{ color: 'var(--red)' }}>{error}</div>}
          <button className="btn primary big block" type="submit" disabled={busy || !username || !password}>
            {busy ? '…' : tab === 'signup' ? 'Create account & dive in' : 'Log in & dive in'}
          </button>
          {mode === 'auth' && (
            <button type="button" className="btn ghost block" onClick={() => { Audio.uiClick(); playAsGuest(); onDone?.(); }}><Ic icon={User} /> Play as Guest</button>
          )}
          <p className="dim small center" style={{ margin: 0 }}>
            {tab === 'signup' ? 'Accounts climb the leaderboard. Every trainer keeps their own progress on this device.' : 'Your progress on this device stays with your trainer name.'}
          </p>
        </form>
      )}

      {lb && <TopBoards data={lb} onOpen={toLeaderboard} onTrainer={(u) => { Audio.uiClick(); openProfile(u); }} />}
    </div>
  );
}

/** A finger has to travel this far sideways to turn the board; less is a tap or a wobble. */
const SWIPE_PX = 40;

/** The top three of every global board, one board at a time, sliding every six seconds (USER FEEDBACK 2026-12-13).
 *  Hovering or focusing the card holds the slide; the dots jump to a board. On touch the board follows the finger:
 *  swipe left / right for the next / previous board, tap the board for the next one, and a vertical drag still
 *  scrolls the page (USER FEEDBACK 2026-12-16). A manual change restarts the six-second clock. */
function TopBoards({ data, onOpen, onTrainer }: { data: LeaderboardData; onOpen: () => void; onTrainer: (username: string) => void }) {
  const slides = GLOBAL_BOARDS.filter((b) => (data.boards[b.key]?.length ?? 0) > 0);
  const n = slides.length;
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [held, setHeld] = useState(false);
  const slideEl = useRef<HTMLDivElement>(null);
  const touch = useRef<{ id: number; x0: number; y0: number; dx: number; axis: 'x' | 'y' | null } | null>(null);
  useEffect(() => {
    if (held || n < 2) return;
    const t = setInterval(() => { setDir(1); setI((k) => (k + 1) % n); }, SLIDE_MS);
    return () => clearInterval(t);
  }, [held, n, i]);
  if (n === 0) return null;
  const go = (k: number, d: 1 | -1) => { setDir(d); setI(((k % n) + n) % n); };
  const settle = (snap: boolean) => {
    const el = slideEl.current;
    if (!el) return;
    el.style.transition = snap ? 'transform .2s ease' : '';
    el.style.transform = '';
  };
  // Touch only: mouse users keep the hover-hold and the dots (USER FEEDBACK 2026-12-16).
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch' || n < 2) return;
    touch.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, axis: null };
    setHeld(true);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const t = touch.current;
    if (!t || t.id !== e.pointerId) return;
    const dx = e.clientX - t.x0, dy = e.clientY - t.y0;
    if (!t.axis) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      t.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (t.axis === 'y') { touch.current = null; setHeld(false); return; } // a scroll — let the page have it
    }
    t.dx = dx;
    const el = slideEl.current;
    if (el) { el.style.animation = 'none'; el.style.transition = 'none'; el.style.transform = `translateX(${dx}px)`; }
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const t = touch.current;
    if (!t || t.id !== e.pointerId) return;
    touch.current = null;
    setHeld(false);
    if (t.axis === 'x') {
      if (Math.abs(t.dx) >= SWIPE_PX) { Audio.uiClick(); go(i + (t.dx < 0 ? 1 : -1), t.dx < 0 ? 1 : -1); settle(false); }
      else settle(true);
    } else if (!(e.target as HTMLElement).closest('button')) { Audio.uiClick(); go(i + 1, 1); } // a tap on the board
  };
  const cancel = (e: PointerEvent<HTMLDivElement>) => {
    if (touch.current?.id !== e.pointerId) return;
    touch.current = null;
    setHeld(false);
    settle(true);
  };
  const b = slides[i % n];
  const rows = (data.boards[b.key] ?? []).slice(0, 3);
  const value = (v: number) => b.key === 'speciesCollectors' ? `${v} / ${SPECIES_TOTAL} species` : `${fmtValue(v, b.fmt)}${b.unit === '×' ? '×' : b.unit ? ` ${b.unit}` : ''}`;
  return (
    <div className="lb-teaser" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} aria-live="polite">
      <div className="lb-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
        <div key={b.key} ref={slideEl} className="lb-slide" data-dir={dir}>
          <div className="lb-head"><Ic icon={b.icon} size={14} /> <span className="dim">{b.title}</span></div>
          <ol className="lb-top">
            {rows.map((r, k) => (
              <li key={r.username}>
                <RankBadge rank={k + 1} size={13} />
                <Avatar avatar={r.avatar ?? null} frame={r.avatar?.frame} size={22} />
                <b><button type="button" className="lb-name" onClick={() => onTrainer(r.username)} title={`${r.displayName}'s trainer card`}>{r.displayName}</button></b>
                <span className="muted">{value(r.value)}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      {n > 1 && (
        <div className="lb-dots" role="tablist" aria-label="Boards">
          {slides.map((s, k) => <button key={s.key} role="tab" aria-selected={k === i % n} aria-label={s.title} className={k === i % n ? 'on' : ''} onClick={() => { Audio.uiClick(); go(k, k >= i % n ? 1 : -1); }} />)}
        </div>
      )}
      <button className="btn ghost block" style={{ minHeight: 32, fontSize: 13 }} onClick={onOpen}>View full leaderboard <Ic icon={ChevronRight} size={14} /></button>
    </div>
  );
}
