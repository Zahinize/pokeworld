/**
 * The welcome card: one place to play as a guest, log in or sign up — and, for a returning trainer, the
 * resume/dive button with the menu and leaderboard a tap away. `mode: 'landing'` is the start page (the
 * hero button dives); `mode: 'auth'` is the sign-in screen reached from the menus (done → `onDone`).
 * The game never blocks on this card's network: guests keep everything local.
 */
import { useEffect, useState, type FormEvent } from 'react';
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
    const s = useStore.getState();
    if (!s.save.trainer) { s.setScreen('trainer'); return; }
    if (run) onResume?.(); else onPlay?.(nextId);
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

/** The top three of every global board, one board at a time, sliding every six seconds (USER FEEDBACK 2026-12-13).
 *  Hovering or focusing the card holds the slide; the dots jump to a board. */
function TopBoards({ data, onOpen, onTrainer }: { data: LeaderboardData; onOpen: () => void; onTrainer: (username: string) => void }) {
  const slides = GLOBAL_BOARDS.filter((b) => (data.boards[b.key]?.length ?? 0) > 0);
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || slides.length < 2) return;
    const t = setInterval(() => setI((k) => (k + 1) % slides.length), SLIDE_MS);
    return () => clearInterval(t);
  }, [held, slides.length]);
  if (slides.length === 0) return null;
  const b = slides[i % slides.length];
  const rows = (data.boards[b.key] ?? []).slice(0, 3);
  const value = (v: number) => b.key === 'speciesCollectors' ? `${v} / ${SPECIES_TOTAL} species` : `${fmtValue(v, b.fmt)}${b.unit === '×' ? '×' : b.unit ? ` ${b.unit}` : ''}`;
  return (
    <div className="lb-teaser" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)} aria-live="polite">
      <div key={b.key} className="lb-slide">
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
      {slides.length > 1 && (
        <div className="lb-dots" role="tablist" aria-label="Boards">
          {slides.map((s, k) => <button key={s.key} role="tab" aria-selected={k === i % slides.length} aria-label={s.title} className={k === i % slides.length ? 'on' : ''} onClick={() => { Audio.uiClick(); setI(k); }} />)}
        </div>
      )}
      <button className="btn ghost block" style={{ minHeight: 32, fontSize: 13 }} onClick={onOpen}>View full leaderboard <Ic icon={ChevronRight} size={14} /></button>
    </div>
  );
}
