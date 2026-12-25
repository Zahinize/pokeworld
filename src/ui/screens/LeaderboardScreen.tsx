/**
 * The Hall of Fame from /api/leaderboard: six global boards, then four boards for the level
 * picked on the L1–L4 pills. Values arrive raw (counts, seconds, percents) and are formatted here.
 * Guests get a sign-in nudge; network failure shows a friendly error; an older server response
 * missing a board renders it empty.
 */
import { useEffect, useRef, useState } from 'react';
import { OceanBackdrop, Panel, Portrait, RankBadge, Avatar, type PortraitEmotion } from '../components/common';
import { apiLeaderboard, apiBoard, type BoardData, type BoardKey, type GlobalBoardKey, type LeaderboardData, type LeaderboardRow, type LevelBoardKey } from '@/net/api';
import { useAuth } from '@/state/auth';
import { useStore } from '@/state/store';
import { Audio } from '@/audio/AudioManager';
import { LEVELS } from '@/data/levels';
import { tokenLabel } from '@/data/species';
import { GLOBAL_BOARDS, LEVEL_BOARDS, SPECIES_TOTAL, fmtValue, type BoardDef } from './boards';
import { Ic, ArrowLeft, LogIn, Info, ChevronRight } from '../components/icons';
import { DEEP } from '../theme';
import { DeepWindow, DeepChip, Head } from '../components/DeepWindow';

/** The (i) beside a board title: tap or click to open a short note, tap anywhere else to close it. */
function InfoTip({ title, text }: { title: string; text: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <span ref={ref} className={`info-tip${open ? ' open' : ''}`}>
      <button type="button" aria-label={`What is ${title}?`} aria-expanded={open} title={open ? undefined : text}
        onClick={() => { Audio.uiClick(); setOpen((o) => !o); }}>
        <Ic icon={Info} size={15} />
      </button>
      {open && <span role="note" className="info-pop">{text}</span>}
    </span>
  );
}

/** Species in the dex (shiny forms are the same species). */

/** The Catchers boards draw the party that caught the boss as PMD Sprite Collab portraits, in a mood by rank:
 *  gold Joyous, silver Happy, bronze Determined, the rest Normal (USER FEEDBACK 2026-12-13). */
const MOOD_BY_RANK: PortraitEmotion[] = ['Joyous', 'Happy', 'Determined'];
const PARTY_BOARDS = new Set<string>(['kyogre', 'wailord']);
/** Rows a board shows on the Hall of Fame before "Show more…" (the server's bundle cap). */
export const BOARD_PREVIEW = 15;

/** One trainer's line on a board: rank · framed avatar · name (opens their card) · the catching party · the value. */
function BoardRow<K extends string>({ def, r, rank, mine, onOpen }: { def: BoardDef<K>; r: LeaderboardRow; rank: number; mine: boolean; onOpen: (username: string) => void }) {
  const { unit, fmt } = def;
  const i = rank - 1;
  const detail = def.key === 'speciesCollectors' ? `/ ${SPECIES_TOTAL} species` : r.detail;
  const party = PARTY_BOARDS.has(def.key) && r.party?.length ? r.party.slice(0, 6) : null;
  return (
    <div className={`row between lb-row${mine ? ' mine' : ''}`} style={{
      padding: '6px 10px', borderRadius: 10, marginBottom: 2,
      background: mine ? 'rgba(53,208,255,.14)' : i % 2 ? 'rgba(255,255,255,.03)' : 'transparent',
      border: mine ? '1px solid rgba(53,208,255,.4)' : '1px solid transparent',
    }}>
      <div className="row lb-left" style={{ gap: 8, minWidth: 0 }}>
        <RankBadge rank={rank} size={16} trophy={26} />
        <Avatar avatar={r.avatar ?? null} frame={r.avatar?.frame} size={28} />
        <button type="button" className="lb-name" style={{ fontWeight: mine ? 800 : 600 }} onClick={() => { Audio.uiClick(); onOpen(r.username); }} title={`${r.displayName}'s trainer card`}>
          {r.displayName}{mine ? ' (you)' : ''}
        </button>
        {party && (
          <span className="lb-party" role="img" aria-label={`Team: ${party.map(tokenLabel).join(', ')}`}>
            {party.map((t, k) => <Portrait key={k} token={t} emotion={MOOD_BY_RANK[i] ?? 'Normal'} size={26} />)}
          </span>
        )}
      </div>
      <div className="row" style={{ gap: 8, flexShrink: 0 }}>
        {detail && <span className="dim small">{detail}</span>}
        <b style={{ color: 'var(--aqua)', fontVariantNumeric: 'tabular-nums' }}>{fmtValue(r.value, fmt)}{unit === '×' ? '×' : ''}</b>
        {unit !== '×' && unit !== '' && <span className="dim small">{unit}</span>}
      </div>
    </div>
  );
}

function Board<K extends string>({ def, rows, me, levelId }: { def: BoardDef<K>; rows: LeaderboardRow[]; me: string | null; levelId?: number }) {
  const { icon, title, blurb } = def;
  const openProfile = useStore((s) => s.openProfile);
  const openBoard = useStore((s) => s.openBoard);
  const shown = rows.slice(0, BOARD_PREVIEW);
  return (
    <Panel className="dw-board" style={{ padding: 18 }}>
      <div className="row" style={{ marginBottom: 10 }}>
        <Ic icon={icon} size={20} color="var(--aqua)" />
        <b className="lb-title" style={{ fontFamily: 'var(--font-display)' }}>{title}</b>
        <InfoTip title={title} text={blurb} />
      </div>
      {rows.length === 0 && <p className="dim small" style={{ margin: 0 }}>No trainers on this board yet — be the first!</p>}
      {shown.map((r, i) => <BoardRow key={r.username} def={def} r={r} rank={i + 1} mine={me !== null && r.username === me} onOpen={openProfile} />)}
      {rows.length >= BOARD_PREVIEW && (
        <button className="btn ghost lb-more" onClick={() => { Audio.uiClick(); openBoard(def.key as BoardKey, levelId); }}>Show more… <Ic icon={ChevronRight} size={14} /></button>
      )}
    </Panel>
  );
}

/** One board in full: up to 100 trainers, with your own row pinned underneath when you rank past the page. */
export function BoardScreen() {
  const view = useStore((s) => s.boardView);
  const setScreen = useStore((s) => s.setScreen);
  const openProfile = useStore((s) => s.openProfile);
  const { user } = useAuth();
  const me = user?.username ?? null;
  const [data, setData] = useState<BoardData | null | 'error'>(null);
  const def = (view && ([...GLOBAL_BOARDS, ...LEVEL_BOARDS] as BoardDef<string>[]).find((b) => b.key === view.key)) ?? null;
  const level = view?.levelId !== undefined ? LEVELS.find((l) => l.id === view.levelId) : undefined;
  useEffect(() => {
    if (!view) return;
    setData(null);
    apiBoard(view.key, view.levelId).then((d) => setData(d ?? 'error'));
  }, [view]);
  const back = () => { Audio.uiClick(); setScreen('leaderboard'); };
  const pinned = data && data !== 'error' && data.me && data.me.rank > data.rows.length ? data.me : null;
  if (DEEP) return (
    <>
      <OceanBackdrop />
      <DeepWindow title={def?.title ?? 'Board'} active="leaderboard" onClose={() => setScreen('leaderboard')} closeLabel="Back to the Hall of Fame"
        footer={<>
          <span className="dw-tip"><span>{level ? `Level ${level.id}, ${level.subtitle}` : 'Across the Sea World'}{data && data !== 'error' ? ` · ${data.total} trainer${data.total === 1 ? '' : 's'}${data.total > data.rows.length ? `, top ${data.rows.length} shown` : ''}` : ''}</span></span>
          {data && data !== 'error' && data.me && <span className="badge gold">You are #{data.me.rank}</span>}
        </>}>
        {def && <p className="dw-it" style={{ fontSize: 15 }}>{def.blurb}</p>}
        {!def && <p className="dw-it">No such board.</p>}
        {def && data === null && <p className="dw-it">Fetching the board…</p>}
        {def && data === 'error' && <p className="dw-it">Board unavailable. Check your connection and try again.</p>}
        {def && data !== null && data !== 'error' && (
          <Panel className="dw-board full" style={{ padding: 18 }}>
            <div className="row" style={{ marginBottom: 10 }}><Ic icon={def.icon} size={20} color="var(--aqua)" /><b className="lb-title">{def.title}</b></div>
            {data.rows.length === 0 && <p className="dim small" style={{ margin: 0 }}>No trainers on this board yet. Be the first.</p>}
            {data.rows.map((r, i) => <BoardRow key={r.username} def={def} r={r} rank={i + 1} mine={me !== null && r.username === me} onOpen={openProfile} />)}
            {pinned && user && (
              <div className="lb-pinned">
                <BoardRow def={def} r={{ username: user.username, displayName: user.displayName, value: pinned.value }} rank={pinned.rank} mine onOpen={openProfile} />
              </div>
            )}
          </Panel>
        )}
      </DeepWindow>
    </>
  );
  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner" style={{ maxWidth: 720 }}>
          <div className="row between wrap" style={{ marginBottom: 14 }}>
            <div>
              <div className="eyebrow">{level ? `Hall of Fame · L${level.id} · ${level.subtitle}` : 'Hall of Fame · Global'}</div>
              <h1 className="title" style={{ fontSize: 'clamp(24px,4vw,38px)' }}>{def ? <>{<Ic icon={def.icon} size={28} color="var(--aqua)" />} {def.title}</> : 'Board'}</h1>
              {def && <p className="muted small" style={{ margin: '4px 0 0', maxWidth: 560 }}>{def.blurb}</p>}
            </div>
            <button className="btn ghost" onClick={back}><Ic icon={ArrowLeft} size={15} /> Leaderboard</button>
          </div>
          {!def && <Panel style={{ padding: 22 }}><p className="muted center" style={{ margin: 0 }}>No such board.</p></Panel>}
          {def && data === null && <Panel style={{ padding: 22 }}><p className="muted center" style={{ margin: 0 }}>Fetching the board…</p></Panel>}
          {def && data === 'error' && <Panel style={{ padding: 22 }}><p className="muted center" style={{ margin: 0 }}>Board unavailable — check your connection and try again.</p></Panel>}
          {def && data !== null && data !== 'error' && (
            <Panel style={{ padding: 18 }}>
              <div className="row between" style={{ marginBottom: 10 }}>
                <span className="dim small">{data.total} trainer{data.total === 1 ? '' : 's'} on this board{data.total > data.rows.length ? ` · top ${data.rows.length} shown` : ''}</span>
                {data.me && <span className="badge aqua">You're #{data.me.rank}</span>}
              </div>
              {data.rows.length === 0 && <p className="dim small" style={{ margin: 0 }}>No trainers on this board yet — be the first!</p>}
              {data.rows.map((r, i) => <BoardRow key={r.username} def={def} r={r} rank={i + 1} mine={me !== null && r.username === me} onOpen={openProfile} />)}
              {pinned && user && (
                <div className="lb-pinned">
                  <BoardRow def={def} r={{ username: user.username, displayName: user.displayName, value: pinned.value }} rank={pinned.rank} mine onOpen={openProfile} />
                </div>
              )}
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}

const GRID = { display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))' } as const;

export function LeaderboardScreen() {
  const setScreen = useStore((s) => s.setScreen);
  const unlockedLevel = useStore((s) => s.save.progression.unlockedLevel);
  const { status, user } = useAuth();
  const [data, setData] = useState<LeaderboardData | null | 'error'>(null);
  const [levelId, setLevelId] = useState(() => Math.min(Math.max(1, unlockedLevel), LEVELS.length));
  const me = user?.username ?? null;

  useEffect(() => { apiLeaderboard().then((d) => setData(d ?? 'error')); }, []);

  const levelRows = data !== null && data !== 'error' ? data.levels?.[String(levelId)] ?? {} : {};
  // the Deepwater preview: one tab at a time — the world's boards, or one level's
  const [tab, setTab] = useState<'global' | 'level'>('global');

  if (DEEP) {
    const level = LEVELS.find((l) => l.id === levelId);
    return (
      <>
        <OceanBackdrop />
        <DeepWindow title="Hall of Fame" active="leaderboard" onClose={() => setScreen('worlds')} closeLabel="Back to Worlds"
          chips={<>
            <DeepChip on={tab === 'global'} onClick={() => setTab('global')}>The Sea World</DeepChip>
            {LEVELS.map((lv) => <DeepChip key={lv.id} on={tab === 'level' && lv.id === levelId} title={lv.subtitle} onClick={() => { setTab('level'); setLevelId(lv.id); }}>Level {lv.id}</DeepChip>)}
          </>}
          footer={status !== 'authed'
            ? <><span className="dw-tip"><span>You are diving as a guest. Sign in to claim your place on the boards.</span></span><button className="btn primary" onClick={() => { Audio.uiClick(); setScreen('login'); }}><Ic icon={LogIn} size={12} /> Sign in</button></>
            : <span className="dw-tip"><span>Signed in as <b>{user?.displayName}</b>. Your own rows carry the brass mark.</span></span>}>
          {data === null && <p className="dw-it">Fetching the Hall of Fame…</p>}
          {data === 'error' && <p className="dw-it">The Hall of Fame is unavailable. Check your connection and try again.</p>}
          {data !== null && data !== 'error' && (
            <section className="dw-sec">
              <Head title={tab === 'global' ? 'Across the Sea World' : level?.subtitle ?? `Level ${levelId}`} note={`Top ${BOARD_PREVIEW} on each board`} />
              <div className="dw-boards">
                {tab === 'global'
                  ? GLOBAL_BOARDS.map((b) => <Board key={b.key} def={b} rows={data.boards[b.key] ?? []} me={me} />)
                  : LEVEL_BOARDS.map((b) => <Board key={`${levelId}-${b.key}`} def={b} rows={levelRows[b.key] ?? []} me={me} levelId={levelId} />)}
              </div>
            </section>
          )}
        </DeepWindow>
      </>
    );
  }

  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner" style={{ maxWidth: 860 }}>
          <div className="row between wrap" style={{ marginBottom: 14 }}>
            <div>
              <div className="eyebrow">Hall of Fame</div>
              <h1 className="title" style={{ fontSize: 'clamp(24px,4vw,38px)' }}>Leaderboard</h1>
            </div>
            <button className="btn ghost" onClick={() => { Audio.uiClick(); setScreen('worlds'); }}><Ic icon={ArrowLeft} size={15} /> Worlds</button>
          </div>
          {status !== 'authed' && (
            <Panel style={{ padding: '12px 18px', marginBottom: 14 }}>
              <div className="row between wrap">
                <span className="muted small">You're playing as a guest — sign in to claim your place on the board.</span>
                <button className="btn primary" style={{ minHeight: 36 }} onClick={() => { Audio.uiClick(); setScreen('login'); }}><Ic icon={LogIn} size={15} /> Sign in</button>
              </div>
            </Panel>
          )}
          {data === null && <Panel style={{ padding: 22 }}><p className="muted center" style={{ margin: 0 }}>Fetching the hall of fame…</p></Panel>}
          {data === 'error' && <Panel style={{ padding: 22 }}><p className="muted center" style={{ margin: 0 }}>Leaderboard unavailable — check your connection and try again.</p></Panel>}
          {data !== null && data !== 'error' && (
            <>
              <div className="eyebrow" style={{ marginBottom: 10 }}>Global</div>
              <div style={GRID}>
                {GLOBAL_BOARDS.map((b) => <Board key={b.key} def={b} rows={data.boards[b.key] ?? []} me={me} />)}
              </div>
              <div className="row between wrap" style={{ margin: '26px 0 10px', gap: 10 }}>
                <div className="eyebrow" style={{ margin: 0 }}>By level</div>
                <div className="row wrap" style={{ gap: 6 }}>
                  {LEVELS.map((lv) => (
                    <button key={lv.id} className={`stat-filter${lv.id === levelId ? ' active' : ''}`} aria-pressed={lv.id === levelId}
                      onClick={() => { Audio.uiClick(); setLevelId(lv.id); }}>
                      L{lv.id} · {lv.subtitle}
                    </button>
                  ))}
                </div>
              </div>
              <div style={GRID}>
                {LEVEL_BOARDS.map((b) => <Board key={`${levelId}-${b.key}`} def={b} rows={levelRows[b.key] ?? []} me={me} levelId={levelId} />)}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
