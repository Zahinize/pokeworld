/**
 * The trainer card: a framed avatar (a caught Pokémon's PMD Collab portrait in a mood, or the trainer picture),
 * the title earned, lifetime stats, per-level records, the boss-catching teams and the partner career. Your own card
 * reads the local save and lets you pick the avatar and frame; another trainer's comes from GET /api/profile.
 * (Profile page, USER FEEDBACK 2026-12-13; references: PokéBonk's trainer card, PokéSurvivor's profile.)
 */
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '@/state/store';
import { BOSS_CATCHES_KEPT } from '@/persistence/schema';
import { useAuth } from '@/state/auth';
import { apiProfile, type PublicProfile } from '@/net/api';
import { frameInputsFromSave, ownAvatar } from '@/net/sync';
import { FRAME_ORDER, FRAME_RULES, PORTRAIT_EMOTIONS, frameUnlocked, titleFor, type FrameId, type FrameInputs, type PortraitEmotion, type ProfileAvatar } from '@/data/frames';
import { SPECIES, SPECIES_LIST, DEX_SIZE, baseSpeciesId, isShinyToken, makeToken, tokenLabel } from '@/data/species';
import { movesFor, getMove } from '@/data/moves';
import { TRAINERS, getTrainer } from '@/data/trainers';
import { LEVELS } from '@/data/levels';
import { Audio } from '@/audio/AudioManager';
import { OceanBackdrop, Panel, Avatar, Portrait, SpriteImg, Segmented, TrainerAvatar, fmtTime } from '../components/common';
import { Ic, ArrowLeft, Shiny, Lock, Target, BookOpen, Sparkles, Waves, Anchor, Shield, Gem, Crosshair, Swords, Skull, Timer, Fish, User, Trophy } from '../components/icons';

interface Tile { icon: typeof Target; label: string; value: string; sub?: string }
interface Partner { t: string; dealt: number; taken?: number; kos: number; dives: number }
interface Card {
  username: string | null; displayName: string; title: string;
  /** When the trainer joined (an account's creation, or this device's save); null while unknown. */
  since: number | null; sinceNote: string;
  avatar: ProfileAvatar | null; frame: FrameId; inputs: FrameInputs;
  tiles: Tile[];
  levels: { id: number; name: string; bestTime?: number; bestBalls: number; bestHaul: number; flawless: number }[];
  /** The latest catches per boss, newest first; `at` is null for a party recorded before catches were timestamped. */
  bossTeams: Record<'kyogre' | 'wailord', { party: string[]; at: number | null }[]>;
  /** Lifetime catches per boss — catches beyond the recorded teams are noted as "team not recorded". */
  bossCaught: Record<'kyogre' | 'wailord', number>;
  career: { damageDealt: number; kos: number; dives: number; partners: Partner[]; moves: { m: string; n: number }[] };
}

const n = (v: number) => v.toLocaleString();
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');
const monthYear = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
/** "13 Dec 2026, 7:34 PM" in the viewer's locale. */
const whenCaught = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
/** The latest few catches per boss; a save or document from before catches were timestamped still shows its last party, undated. */
function bossTeams(catches: { kyogre?: { party: string[]; at: number }[]; wailord?: { party: string[]; at: number }[] } | undefined, parties: { kyogre?: string[]; wailord?: string[] } | undefined): Card['bossTeams'] {
  const one = (b: 'kyogre' | 'wailord') => {
    const list = catches?.[b] ?? [];
    if (list.length) return list.map((c) => ({ party: c.party, at: c.at > 0 ? c.at : null }));
    const p = parties?.[b];
    return p?.length ? [{ party: p, at: null }] : [];
  };
  return { kyogre: one('kyogre'), wailord: one('wailord') };
}

/** Your own card, from the local save (and the account for the name). */
function ownCard(save: ReturnType<typeof useStore.getState>['save'], user: { username: string; displayName: string } | null, since: number | null): Card {
  const inputs = frameInputsFromSave(save);
  const st = save.stats, pr = save.progression;
  const trainer = getTrainer(save.trainer?.id);
  const tiles: Tile[] = [
    { icon: Target, label: 'Caught', value: n(st.totalCaught) },
    { icon: BookOpen, label: 'Species', value: `${inputs.distinctSpecies} / ${DEX_SIZE}` },
    { icon: Sparkles, label: 'Shinies', value: n(inputs.shinyCaught) },
    { icon: Fish, label: 'Dives', value: n(st.runsEnded) },
    { icon: Crosshair, label: 'Throw accuracy', value: pct(st.ballCatches, st.ballsThrown), sub: `${n(st.ballCatches)} of ${n(st.ballsThrown)} balls` },
    { icon: Shield, label: 'Flawless clears', value: n(inputs.flawless) },
    { icon: Gem, label: 'Treasures', value: n(st.treasures) },
    { icon: Waves, label: 'Kyogre', value: `${inputs.kyogreCaught}×` },
    { icon: Anchor, label: 'Wailord', value: `${inputs.wailordCaught}×` },
    { icon: Swords, label: 'Damage dealt', value: n(save.career.damageDealt) },
    { icon: Skull, label: 'Knock-outs', value: n(save.career.kos) },
  ];
  return {
    username: user?.username ?? null, displayName: user?.displayName ?? trainer?.name ?? 'Trainer', title: titleFor(inputs),
    since, sinceNote: user ? '' : 'on this device',
    avatar: ownAvatar(save), frame: save.profile.frame, inputs, tiles,
    levels: LEVELS.map((l) => ({ id: l.id, name: l.subtitle, bestTime: pr.bestTimes[String(l.id)], ...(pr.levels[String(l.id)] ?? { bestBalls: 0, bestHaul: 0, flawless: 0 }) })),
    bossTeams: bossTeams(save.bossCatches, save.bossParties),
    bossCaught: { kyogre: inputs.kyogreCaught, wailord: inputs.wailordCaught },
    career: {
      damageDealt: save.career.damageDealt, kos: save.career.kos, dives: st.runsEnded,
      partners: Object.entries(save.career.partners).map(([t, p]) => ({ t, ...p })).sort((a, b) => b.dealt - a.dealt),
      moves: Object.entries(save.career.moves).map(([m, n]) => ({ m, n })).sort((a, b) => b.n - a.n),
    },
  };
}
/** Another trainer's card, from the API (the server has no ball or treasure counts — those tiles are left out). */
function publicCard(u: PublicProfile): Card {
  const s = u.stats;
  const flawless = Object.values(s.levels ?? {}).reduce((a, l) => a + (l?.flawless ?? 0), 0);
  const inputs: FrameInputs = { completedLevels: s.completedLevels ?? [], kyogreCaught: s.kyogreCaught ?? 0, wailordCaught: s.wailordCaught ?? 0, flawless, shinyCaught: s.shinyCaught ?? 0, distinctSpecies: s.distinctSpecies ?? 0, caught: s.caught ?? [] };
  const c = s.career;
  const tiles: Tile[] = [
    { icon: Target, label: 'Caught', value: n(s.totalCaught) },
    { icon: BookOpen, label: 'Species', value: `${inputs.distinctSpecies} / ${DEX_SIZE}` },
    { icon: Sparkles, label: 'Shinies', value: n(inputs.shinyCaught) },
    ...(c ? [{ icon: Fish, label: 'Dives', value: n(c.dives) }] : []),
    { icon: Shield, label: 'Flawless clears', value: n(flawless) },
    { icon: Waves, label: 'Kyogre', value: `${inputs.kyogreCaught}×` },
    { icon: Anchor, label: 'Wailord', value: `${inputs.wailordCaught}×` },
    ...(c ? [{ icon: Swords, label: 'Damage dealt', value: n(c.damageDealt) }, { icon: Skull, label: 'Knock-outs', value: n(c.kos) }] : []),
  ];
  return {
    username: u.username, displayName: u.displayName, title: u.title, since: u.createdAt, sinceNote: '',
    avatar: s.profile?.avatar ?? null, frame: s.profile?.frame ?? 'driftwood', inputs, tiles,
    levels: LEVELS.map((l) => { const r = s.levels?.[String(l.id)]; return { id: l.id, name: l.subtitle, bestTime: s.bestTimes?.[String(l.id)], bestBalls: r?.bestBalls ?? 0, bestHaul: r?.bestHaul ?? 0, flawless: r?.flawless ?? 0 }; }),
    bossTeams: bossTeams(s.bossCatches, s.bossParties),
    bossCaught: { kyogre: inputs.kyogreCaught, wailord: inputs.wailordCaught },
    career: { damageDealt: c?.damageDealt ?? 0, kos: c?.kos ?? 0, dives: c?.dives ?? 0, partners: c?.partners ?? [], moves: c?.moves ?? [] },
  };
}

export function ProfileScreen() {
  const subject = useStore((s) => s.profileUser);
  const from = useStore((s) => s.profileFrom);
  const setScreen = useStore((s) => s.setScreen);
  const save = useStore((s) => s.save);
  const setProfile = useStore((s) => s.setProfile);
  const { status, user } = useAuth();
  const me = status === 'authed' ? user : null;
  const own = subject === null || (me !== null && subject === me.username);
  const [remote, setRemote] = useState<PublicProfile | null | 'missing' | 'error'>(null);
  const [picker, setPicker] = useState<'none' | 'avatar' | 'frame'>('none');
  const [copied, setCopied] = useState(false);

  // another trainer's card, or your own account's "since" date
  useEffect(() => {
    setRemote(null);
    const name = own ? me?.username : subject;
    if (!name) return;
    let live = true;
    apiProfile(name).then((r) => { if (live) setRemote(r.ok ? r.user : r.status === 404 ? 'missing' : 'error'); });
    return () => { live = false; };
  }, [own, subject, me?.username]);

  const card = useMemo<Card | null>(() => {
    if (own) return ownCard(save, me, remote && typeof remote === 'object' ? remote.createdAt : me ? null : save.createdAt);
    return remote && typeof remote === 'object' ? publicCard(remote) : null;
  }, [own, save, me, remote]);

  const back = () => { Audio.uiClick(); setScreen(from === 'profile' ? 'menu' : from); };
  const copyLink = () => {
    if (!card?.username) return;
    const url = `${location.origin}${location.pathname}#trainer/${card.username}`;
    void navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); });
  };

  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner profile" style={{ maxWidth: 860 }}>
          <div className="row between wrap" style={{ marginBottom: 14 }}>
            <div>
              <div className="eyebrow">Trainer card</div>
              <h1 className="title" style={{ fontSize: 'clamp(24px,4vw,38px)' }}>{own ? 'Your profile' : 'Trainer profile'}</h1>
            </div>
            <button className="btn ghost" onClick={back}><Ic icon={ArrowLeft} size={15} /> Back</button>
          </div>

          {!own && remote === null && <Panel style={{ padding: 22 }}><p className="muted center" style={{ margin: 0 }}>Fetching the trainer card…</p></Panel>}
          {!own && remote === 'missing' && <Panel style={{ padding: 22 }}><p className="muted center" style={{ margin: 0 }}>No trainer called @{subject} — the card may have been removed.</p></Panel>}
          {!own && remote === 'error' && <Panel style={{ padding: 22 }}><p className="muted center" style={{ margin: 0 }}>Trainer card unavailable — check your connection and try again.</p></Panel>}

          {card && (
            <>
              <Panel className="profile-card" style={{ padding: 22 }}>
                <div className="row wrap" style={{ gap: 18, alignItems: 'center' }}>
                  <Avatar avatar={card.avatar} frame={card.frame} size={104} title={FRAME_RULES[card.frame].label} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row wrap" style={{ gap: 8 }}>
                      <span className="profile-name">{card.displayName}</span>
                      <span className="badge gold"><Ic icon={Trophy} size={12} /> {card.title}</span>
                      {own && status === 'guest' && <span className="badge">Guest</span>}
                    </div>
                    <div className="muted small" style={{ marginTop: 4 }}>
                      {card.username ? `@${card.username} · ` : ''}
                      {card.since ? `Trainer since ${monthYear(card.since)}${card.sinceNote ? ` ${card.sinceNote}` : ''}` : 'Trainer'}
                      {own && ` · Level ${save.progression.unlockedLevel} unlocked`}
                      {!own && card.inputs.completedLevels.length > 0 && ` · ${card.inputs.completedLevels.length} of ${LEVELS.length} levels cleared`}
                    </div>
                    <div className="muted small" style={{ marginTop: 2 }}>Frame: {FRAME_RULES[card.frame].label} · {FRAME_RULES[card.frame].hint}</div>
                    {own && (
                      <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
                        <button className={`btn ghost ${picker === 'avatar' ? 'on' : ''}`} style={{ minHeight: 34 }} onClick={() => { Audio.uiClick(); setPicker(picker === 'avatar' ? 'none' : 'avatar'); }}><Ic icon={User} size={14} /> Change avatar</button>
                        <button className={`btn ghost ${picker === 'frame' ? 'on' : ''}`} style={{ minHeight: 34 }} onClick={() => { Audio.uiClick(); setPicker(picker === 'frame' ? 'none' : 'frame'); }}><Ic icon={Sparkles} size={14} /> Change frame</button>
                        {card.username && <button className="btn ghost" style={{ minHeight: 34 }} onClick={() => { Audio.uiClick(); copyLink(); }}>{copied ? 'Link copied' : 'Copy card link'}</button>}
                        {!card.username && <span className="dim small">Sign in to share your card and show it on the leaderboard.</span>}
                      </div>
                    )}
                  </div>
                </div>
                {own && picker === 'avatar' && <AvatarPicker save={save} current={card.avatar} onPick={(avatar) => setProfile({ ...save.profile, avatar })} />}
                {own && picker === 'frame' && <FramePicker avatar={card.avatar} current={card.frame} inputs={card.inputs} onPick={(frame) => setProfile({ ...save.profile, frame })} />}
              </Panel>

              <div className="eyebrow" style={{ margin: '18px 0 8px' }}>Lifetime</div>
              <div className="stat-tiles">
                {card.tiles.map((t) => (
                  <div key={t.label} className="stat-tile">
                    <Ic icon={t.icon} size={16} color="var(--aqua)" />
                    <b>{t.value}</b>
                    <span>{t.label}</span>
                    {t.sub && <small className="dim">{t.sub}</small>}
                  </div>
                ))}
              </div>

              <div className="eyebrow" style={{ margin: '18px 0 8px' }}>Level records</div>
              <Panel style={{ padding: '10px 14px' }}>
                <div className="lvl-rec head"><span>Level</span><span><Ic icon={Timer} size={12} /> Best time</span><span><Ic icon={Crosshair} size={12} /> Fewest balls</span><span><Ic icon={Fish} size={12} /> Biggest haul</span><span><Ic icon={Shield} size={12} /> Flawless</span></div>
                {card.levels.map((l) => {
                  const cleared = card.inputs.completedLevels.includes(l.id);
                  return (
                    <div key={l.id} className={`lvl-rec ${cleared ? '' : 'dim'}`}>
                      <span><b>L{l.id}</b> <span className="muted">{l.name}</span></span>
                      <span>{l.bestTime ? fmtTime(l.bestTime) : '—'}</span>
                      <span>{l.bestBalls > 0 ? l.bestBalls : '—'}</span>
                      <span>{l.bestHaul > 0 ? l.bestHaul : '—'}</span>
                      <span>{l.flawless > 0 ? `${l.flawless}×` : '—'}</span>
                    </div>
                  );
                })}
              </Panel>

              {(card.bossTeams.kyogre.length || card.bossTeams.wailord.length) ? (
                <>
                  <div className="eyebrow" style={{ margin: '18px 0 8px' }}>Boss teams</div>
                  <Panel style={{ padding: '12px 14px' }}>
                    <div className="muted small" style={{ marginBottom: 8 }}>The latest {BOSS_CATCHES_KEPT} teams that caught each boss, newest first.</div>
                    {(['kyogre', 'wailord'] as const).map((b) => card.bossTeams[b].length ? (
                      <div key={b} className="bteams">
                        <span className="bteams-boss"><Ic icon={b === 'kyogre' ? Waves : Anchor} size={14} color="var(--aqua)" /> <b>{b === 'kyogre' ? 'Kyogre' : 'Wailord'}</b> <span className="muted small">caught with</span></span>
                        <ol className="bteams-list">
                          {card.bossTeams[b].map((c, i) => (
                            <li key={i} className="bteam">
                              <span className="lb-party spaced" role="img" aria-label={c.party.map(tokenLabel).join(', ')}>
                                {c.party.map((t, k) => <Portrait key={k} token={t} emotion={i === 0 ? 'Joyous' : 'Happy'} size={34} />)}
                              </span>
                              <span className="bteam-when muted small">{c.at === null ? 'earlier' : <time dateTime={new Date(c.at).toISOString()}>{whenCaught(c.at)}</time>}{i === 0 && c.at !== null ? <span className="badge" style={{ marginLeft: 8 }}>Latest</span> : null}</span>
                            </li>
                          ))}
                          {card.bossCaught[b] > card.bossTeams[b].length && card.bossTeams[b].length < BOSS_CATCHES_KEPT ? (
                            <li className="bteam-note muted small">{card.bossCaught[b] - card.bossTeams[b].length} earlier {card.bossCaught[b] - card.bossTeams[b].length === 1 ? 'catch' : 'catches'} · team not recorded</li>
                          ) : null}
                        </ol>
                      </div>
                    ) : null)}
                  </Panel>
                </>
              ) : null}

              <div className="eyebrow" style={{ margin: '18px 0 8px' }}>Partner career</div>
              <Panel style={{ padding: '12px 14px' }}>
                {card.career.partners.length === 0 ? (
                  <p className="muted small" style={{ margin: 0 }}>{own ? 'Dive with a party (Level 3 and 4) and your partners\' lifetime damage, knock-outs and favourite moves show up here.' : 'No party dives on record yet.'}</p>
                ) : <PartnerCareer career={card.career} />}
              </Panel>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/** How many partners the career table lists (USER FEEDBACK 2026-12-13: top 10, not 6). The sync carries 12. */
const PARTNERS_SHOWN = 10;

function PartnerCareer({ career }: { career: Card['career'] }) {
  const top = career.partners.slice(0, PARTNERS_SHOWN);
  const mvp = top[0];
  const mostFielded = [...career.partners].sort((a, b) => b.dives - a.dives)[0];
  const fav = career.moves[0];
  const castsOf = (id: string) => career.moves.find((m) => m.m === id)?.n;
  return (
    <>
      <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
        {mvp && <span className="badge gold"><Ic icon={Swords} size={12} /> MVP · {tokenLabel(mvp.t)} · {n(mvp.dealt)} dmg</span>}
        {mostFielded && <span className="badge aqua"><Ic icon={Fish} size={12} /> Most fielded · {tokenLabel(mostFielded.t)} · {mostFielded.dives} dive{mostFielded.dives === 1 ? '' : 's'}</span>}
        {fav && <span className="badge violet"><Ic icon={Sparkles} size={12} /> Favourite move · {getMove(fav.m).name} · {n(fav.n)} casts</span>}
      </div>
      <div className="career-head"><span>Partner</span><span>Damage</span><span>KOs</span><span>Dives</span><span>Moves</span></div>
      {top.map((p) => {
        const base = baseSpeciesId(p.t);
        const kit = SPECIES[base] ? movesFor(base) : [];
        return (
          <div key={p.t} className="career-row">
            <span className="row" style={{ gap: 8, minWidth: 0 }}>
              <Portrait token={p.t} emotion="Normal" size={30} />
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{isShinyToken(p.t) && <Ic icon={Shiny} size={11} color="var(--gold)" />} {tokenLabel(p.t)}</span>
            </span>
            <span>{n(p.dealt)}</span>
            <span>{n(p.kos)}</span>
            <span>{n(p.dives)}</span>
            <span className="career-moves">{kit.map((m) => { const c = castsOf(m.id); return <span key={m.id} className="badge" style={{ padding: '2px 8px' }}>{m.name}{c ? <span className="dim"> ×{n(c)}</span> : null}</span>; })}</span>
          </div>
        );
      })}
    </>
  );
}

/** Pick a face: any Pokémon you have caught (shiny forms when you caught the shiny), in one of four moods, or a trainer. */
function AvatarPicker({ save, current, onPick }: { save: ReturnType<typeof useStore.getState>['save']; current: ProfileAvatar | null; onPick: (a: ProfileAvatar) => void }) {
  const [mood, setMood] = useState<PortraitEmotion>(current?.kind === 'pokemon' ? current.emotion : 'Normal');
  const caught = useMemo(() => {
    const list = SPECIES_LIST.filter((s) => !s.trial);
    const have: string[] = [], locked: string[] = [];
    for (const s of list) {
      if ((save.collection[s.id]?.caught ?? 0) > 0) have.push(s.id); else locked.push(s.id);
      const sh = makeToken(s.id, true);
      if ((save.collection[sh]?.caught ?? 0) > 0) have.push(sh);
    }
    return { have, locked };
  }, [save.collection]);
  const is = (a: ProfileAvatar) => JSON.stringify(a) === JSON.stringify(current);
  return (
    <div className="picker">
      <div className="row between wrap" style={{ gap: 10, marginBottom: 10 }}>
        <div className="muted small">Your avatar: a Pokémon you've caught, in a mood — or your trainer. {caught.locked.length > 0 && `${caught.locked.length} more to discover.`}</div>
        <Segmented value={mood} options={PORTRAIT_EMOTIONS.map((e) => ({ value: e, label: e }))} onChange={(m) => { Audio.uiClick(); setMood(m); if (current?.kind === 'pokemon') onPick({ ...current, emotion: m }); }} />
      </div>
      <div className="picker-grid">
        {TRAINERS.map((t) => {
          const a: ProfileAvatar = { kind: 'trainer', id: t.id };
          return (
            <button key={t.id} className={`card clickable pick ${is(a) ? 'selected' : ''}`} onClick={() => { Audio.uiClick(); onPick(a); }}>
              <TrainerAvatar trainer={t} size={44} />
              <span className="n">{t.name.split(' ')[0]}</span>
            </button>
          );
        })}
        {caught.have.map((t) => {
          const a: ProfileAvatar = { kind: 'pokemon', token: t, emotion: mood };
          return (
            <button key={t} className={`card clickable pick ${is(a) ? 'selected' : ''}`} onClick={() => { Audio.uiClick(); onPick(a); }} title={tokenLabel(t)}>
              <Portrait token={t} emotion={mood} size={44} />
              <span className="n">{isShinyToken(t) && <Ic icon={Shiny} size={10} color="var(--gold)" />}{SPECIES[baseSpeciesId(t)].name}</span>
            </button>
          );
        })}
        {caught.locked.map((id) => (
          <span key={id} className="card pick locked" title={`Catch ${SPECIES[id].name} to use its face`}>
            <SpriteImg id={id} size={44} unseen />
            <span className="n"><Ic icon={Lock} size={10} /> #{SPECIES[id].dexId}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Pick a frame: every ring, each unlocked by a milestone; locked ones say what it takes. */
function FramePicker({ avatar, current, inputs, onPick }: { avatar: ProfileAvatar | null; current: FrameId; inputs: FrameInputs; onPick: (f: FrameId) => void }) {
  return (
    <div className="picker">
      <div className="muted small" style={{ marginBottom: 10 }}>Frames are earned by milestones — the highest one you've reached names your title.</div>
      <div className="picker-grid frames">
        {FRAME_ORDER.map((id) => {
          const ok = frameUnlocked(id, inputs);
          const r = FRAME_RULES[id];
          return (
            <button key={id} className={`card clickable pick frame ${current === id ? 'selected' : ''} ${ok ? '' : 'locked'}`} disabled={!ok} onClick={() => { Audio.uiClick(); onPick(id); }} title={r.hint}>
              <Avatar avatar={avatar} frame={id} size={52} />
              <span className="n">{ok ? r.label : <><Ic icon={Lock} size={10} /> {r.label}</>}</span>
              <span className="c">{ok ? r.title : r.hint}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
