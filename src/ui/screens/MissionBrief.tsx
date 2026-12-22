import { preloadTrainerModel } from '@/render/player/trainerVrm';
import { ARRIVAL_LEVEL } from '@/engine/cinematic/arrival';
import { TRAINERS } from '@/data/trainers';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Ic, OBJECTIVE_ICONS, Fish, Waves, Search, Gem, Shield, Star, Swords, Shiny, Lightbulb, X } from '../components/icons';
import type { LucideIcon } from 'lucide-react';
import { getLevel, missionTotal } from '@/data/levels';
import { session } from '@/engine/GameSession';
import { useStore } from '@/state/store';
import { OceanBackdrop, Panel, fmtTime } from '../components/common';
import { Audio } from '@/audio/AudioManager';
import type { CurrentRun } from '@/persistence';
import type { MissionObjective } from '@/engine/ecosystem/generator';
import { SPECIES_LIST, SPECIES, makeToken, baseSpeciesId, isShinyToken, tokenLabel, speciesTokenOf, kitIndexOf, withKit } from '@/data/species';
import { SpriteImg } from '../components/common';
import { COMBAT } from '@/data/combatConfig';
import { TYPE_COLORS, getMove, type MoveConfig } from '@/data/moves';
import { kitOfToken, describeMove, moveTag } from '@/data/kits';
import { memberStats, rateTeam, adviseTeam, statBand, BAND_LABEL, BANDS } from './teamStrength';

type StatKey = 'atk' | 'hp' | 'def' | 'spDef';
/** Roster order: strongest-first by a stat, or only the sky Pokémon you have caught (sorted by Attack). */
type RosterSort = StatKey | 'sky';
const STAT_SUFFIX: Record<StatKey, string> = { atk: 'Atk', hp: 'HP', def: 'Def', spDef: 'SpD' };

/** The roster-sort stat for a species token — boss trophies show their real (multiplied) battle values, shiny reef
 *  companions their doubled HP/Attack (teamStrength.memberStats). Atk is the better of Attack and Sp. Atk. */
function statOf(token: string, key: StatKey): number {
  const m = memberStats(token);
  return key === 'atk' ? Math.max(m.atk, m.spAtk) : m[key];
}
/** The lineup's mini bars: HP · Atk · Def, each as a share of the strongest Pokémon the trainer owns. */
const BAR_KEYS: StatKey[] = ['hp', 'atk', 'def'];

/** The two moves this Pokémon brings to THIS dive (rolled kits, kits.ts): one slim chip each — the name on its type
 *  colour and a single tag (a damage move's power, a utility's effect); the full line lives in the tooltip
 *  (USER FEEDBACK 2026-12-20: only the necessary details on a card). */
function KitChips({ kit }: { kit: MoveConfig[] | null }) {
  if (!kit) return <span className="kit" aria-hidden />;
  return (
    <span className="kit" aria-label={kit.map((m) => `${m.name}: ${describeMove(m)}`).join('; ')}>
      {kit.map((m) => (
        <i key={m.id} className="mv" title={`${m.name} — ${describeMove(m)}`} style={{ borderLeftColor: TYPE_COLORS[m.type], background: `${TYPE_COLORS[m.type]}22` }}>
          <b>{m.name}</b>
          <small>{moveTag(m)}</small>
        </i>
      ))}
    </span>
  );
}

export function MissionBrief({ levelId, seed, resume, onEnter, onBack }: { levelId: number; seed?: number; resume?: CurrentRun | null; onEnter: () => void; onBack: () => void }) {
  const level = getLevel(levelId);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isTouch = useStore((s) => s.isTouch);
  const mission = useStore((s) => s.mission);
  const collection = useStore((s) => s.save.collection);
  const savedParty = useStore((s) => s.save.party);
  const setSavedParty = useStore((s) => s.setSavedParty);
  // Roster sort: strongest first by the chosen stat, with its value shown on every cell.
  const [sortBy, setSortBy] = useState<RosterSort>('atk');
  // the roster search (USER FEEDBACK 2026-12-20): a name filter beside the sort, over the reef/sky roster and the bosses alike
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const matches = (t: string) => !q || tokenLabel(t).toLowerCase().includes(q) || baseSpeciesId(t).includes(q);
  // one party pick per caught INDIVIDUAL: a species token with k distinct caught kits is k cards (`tok#k`); a legacy
  // entry without kits is one (USER RULING 2026-12-20: two Gyarados can carry two different pairs, each for life)
  const individuals = (tok: string): string[] => Array.from({ length: Math.max(1, collection[tok]?.kits?.length ?? 1) }, (_, k) => withKit(tok, k));
  const siblings = (t: string) => collection[speciesTokenOf(t)]?.kits?.length ?? 1;
  const statKey: StatKey = sortBy === 'sky' ? 'atk' : sortBy;
  // Regular roster vs Boss Pokémon: bosses (and their shiny forms) are trophies — you may field ONE at a time.
  // every caught reef/sky form, shiny trophies as their own picks beside the plain form
  const caught = useMemo(() => {
    const out: string[] = [];
    for (const sp of SPECIES_LIST) {
      if (sp.bossOnly || sp.trial) continue;
      if (sortBy === 'sky' && !sp.skyOnly) continue; // the Sky filter: flyers only
      if ((collection[sp.id]?.caught ?? 0) > 0 && matches(sp.id)) out.push(...individuals(sp.id));
      if ((collection[makeToken(sp.id, true)]?.caught ?? 0) > 0 && matches(makeToken(sp.id, true))) out.push(...individuals(makeToken(sp.id, true)));
    }
    const stage = (t: string) => SPECIES[baseSpeciesId(t)].stage, dex = (t: string) => SPECIES[baseSpeciesId(t)].dexId;
    return out.sort((a, b) => statOf(b, statKey) - statOf(a, statKey) || stage(b) - stage(a) || dex(a) - dex(b) || kitIndexOf(a) - kitIndexOf(b));
  }, [collection, sortBy, statKey, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const bossTokens = useMemo(() => {
    const out: string[] = [];
    for (const sp of SPECIES_LIST) {
      if (!sp.bossOnly) continue;
      if ((collection[sp.id]?.caught ?? 0) > 0 && matches(sp.id)) out.push(...individuals(sp.id));
      if ((collection[makeToken(sp.id, true)]?.caught ?? 0) > 0 && matches(makeToken(sp.id, true))) out.push(...individuals(makeToken(sp.id, true)));
    }
    return out.sort((a, b) => statOf(b, statKey) - statOf(a, statKey));
  }, [collection, statKey, q]); // eslint-disable-line react-hooks/exhaustive-deps
  // everything the trainer owns, unfiltered: the lineup bars scale to the strongest of it, the advice picks from it
  const owned = useMemo(() => {
    const out: string[] = [];
    for (const sp of SPECIES_LIST) {
      if (sp.trial) continue;
      if ((collection[sp.id]?.caught ?? 0) > 0) out.push(sp.id);
      if ((collection[makeToken(sp.id, true)]?.caught ?? 0) > 0) out.push(makeToken(sp.id, true));
    }
    return out;
  }, [collection]);
  const isBossToken = (t: string) => !!SPECIES[baseSpeciesId(t)]?.bossOnly;
  const shinyCount = (list: string[]) => list.filter(isShinyToken).length;
  // at most PARTY_SHINY_MAX shinies per party, a shiny boss included (six shinies steamrolled L3/L4)
  const capShinies = (list: string[]) => { let n = 0; return list.filter((t) => !isShinyToken(t) || ++n <= COMBAT.PARTY_SHINY_MAX); };
  const [party, setParty] = useState<string[]>(() => (level.companions ? capShinies(savedParty.filter((t) => (collection[speciesTokenOf(t)]?.caught ?? 0) > 0 && kitIndexOf(t) < siblings(t))).slice(0, COMBAT.PARTY_SIZE) : []));
  // the two moves each caught Pokémon keeps for life (its collection entry, kits.kitOfToken; USER RULING 2026-12-20)
  const kitFor = (t: string): MoveConfig[] => kitOfToken(t, collection).map(getMove);
  const partyShinies = shinyCount(party);
  // the red "limit reached" note shows only when a FOURTH shiny is actually picked; it clears on the next party
  // change or after a few seconds
  const [shinyBlocked, setShinyBlocked] = useState(false);
  useEffect(() => { if (!shinyBlocked) return; const id = setTimeout(() => setShinyBlocked(false), 4000); return () => clearTimeout(id); }, [shinyBlocked]);
  const toggleParty = (t: string) => {
    Audio.uiClick();
    setParty((prev) => {
      if (prev.includes(t)) { setShinyBlocked(false); return prev.filter((x) => x !== t); }
      if (prev.length >= COMBAT.PARTY_SIZE) return prev;
      // only one Boss Pokémon may be fielded at a time — picking a new one replaces the old
      const next = isBossToken(t) ? prev.filter((x) => !isBossToken(x)) : prev;
      if (isShinyToken(t) && shinyCount(next) >= COMBAT.PARTY_SHINY_MAX) { setShinyBlocked(true); return prev; } // the shiny cap holds
      setShinyBlocked(false);
      return [...next, t];
    });
  };
  // Team strength against this level's bosses, and who to add (teamStrength.ts)
  const rating = useMemo(() => (level.companions ? rateTeam(party, levelId) : null), [party, levelId, level.companions]);
  const advice = useMemo(() => (rating ? adviseTeam(party, owned, rating) : null), [party, owned, rating]);
  // Drag a lineup row onto another slot to reorder (pointer events: mouse, pen and touch alike). The row under the
  // pointer is found with elementFromPoint, so the one- and two-column lineups both work.
  const lineupRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const slotAt = (x: number, y: number): number => {
    const el = document.elementFromPoint(x, y)?.closest('.lineup-row') as HTMLElement | null;
    if (!el || !lineupRef.current?.contains(el)) return -1;
    return Number(el.dataset.slot ?? -1);
  };
  const dragEnd = () => {
    if (!drag) return;
    const { from, over } = drag;
    setDrag(null);
    if (over < 0 || over === from) return;
    Audio.uiClick();
    setParty((prev) => { const next = [...prev]; const [m] = next.splice(from, 1); next.splice(Math.min(over, next.length), 0, m); return next; });
  };
  const enter = () => {
    if (level.companions) { setSavedParty(party); session.setParty(party); }
    onEnter();
  };

  // the trainer's model (megabytes) starts downloading while the brief is read — and the two friends' as well when
  // this dive will open with the arrival (a fresh Level 1 dive), so the boat scene is not left waiting for them
  useEffect(() => {
    const st = useStore.getState().save;
    const mine = st.trainer?.id; if (!mine) return;
    preloadTrainerModel(mine);
    if (levelId === ARRIVAL_LEVEL && !resume && !st.settings.reducedMotion) for (const t of TRAINERS) if (t.id !== mine) preloadTrainerModel(t.id);
  }, [levelId, resume]);

  useEffect(() => {
    let cancelled = false;
    const off = session.onChange(() => { if (!cancelled) setProgress(session.prepareProgress); });
    session.prepare(levelId, seed, resume).then(() => { if (!cancelled) { setReady(true); setProgress(1); } }).catch((e) => { console.error(e); if (!cancelled) setError(String(e?.message ?? e)); });
    return () => { cancelled = true; off(); };
  }, [levelId, seed, resume]);

  const m = level.mission;
  const total = missionTotal(m);
  const objectives = mission?.levelId === levelId ? mission.objectives : null;

  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className={`screen-inner ${level.companions ? 'brief-wide' : ''}`} style={level.companions ? undefined : { maxWidth: 640 }}>
          <Panel className={`brief ${level.companions ? 'cols' : ''}`}>
            <div className="brief-left">
            <div className="eyebrow">{level.title}</div>
            <h1 className="title brief-title" style={{ margin: '4px 0 2px' }}>{level.subtitle}</h1>
            <p className="subtitle">Mission · {total} Pokémon required</p>
            <div className="hr" style={{ margin: '10px 0' }} />
            <div className="mission-list">
              {m.schoolGroups.map((g, i) => <BriefRow key={`s${i}`} icon={Fish} label={`Schooling Fish${m.schoolGroups.length > 1 ? ` ${String.fromCharCode(65 + i)}` : ''}`} count={g.members} guardian={g.guardian} o={objectives?.find((o) => o.id === `school-${i}`)} />)}
              {m.passiveGroups.map((g, i) => <BriefRow key={`p${i}`} icon={Waves} label={`Passive Drifters${m.passiveGroups.length > 1 ? ` ${String.fromCharCode(65 + i)}` : ''}`} count={g.members} guardian={g.guardian} o={objectives?.find((o) => o.id === `passive-${i}`)} />)}
              {m.curious > 0 && <BriefRow icon={Search} label="Curious Explorer" count={m.curious} o={objectives?.find((o) => o.id === 'curious')} />}
              {m.bottom > 0 && <BriefRow icon={Gem} label="Bottom Dweller" count={m.bottom} o={objectives?.find((o) => o.id === 'bottom')} />}
              {m.defensive > 0 && <BriefRow icon={Shield} label="Defensive Fish" count={m.defensive} o={objectives?.find((o) => o.id === 'defensive')} />}
              {m.stageCatch && <BriefRow icon={Star} label={`Stage ${m.stageCatch.minStage}+ Pokémon`} count={objectives?.find((o) => o.id === 'stageCatch')?.required ?? m.stageCatch.max} o={objectives?.find((o) => o.id === 'stageCatch')} />}
              {(level.bossPhases ?? []).flatMap((ph) => ph.bosses).map((b) => (
                <div key={b} className="objective boss">
                  <div><Ic icon={Swords} size={18} color="var(--red)" /></div>
                  <div><div className="label">Defeat {SPECIES[b].name}</div></div>
                  <div className="count"><SpriteImg id={b} size={30} /></div>
                </div>
              ))}
            </div>
            {level.companions && (
              <>
              <div className="row between" style={{ margin: '16px 0 6px', alignItems: 'baseline' }}>
                <div className="eyebrow">Your Lineup</div>
                <span className="muted small lineup-hint">{party.length > 1 ? 'drag to reorder · the first two swim with you' : 'the first two swim with you'}</span>
              </div>
              <div className={`lineup ${drag ? 'dragging' : ''}`} ref={lineupRef}>
                {Array.from({ length: COMBAT.PARTY_SIZE }, (_, i) => {
                  const t = party[i];
                  const st = t ? memberStats(t) : null;
                  return t && st ? (
                    <div
                      key={i} data-slot={i}
                      className={`lineup-row ${drag?.from === i ? 'drag-src' : ''} ${drag && drag.over === i && drag.from !== i ? 'drag-over' : ''}`}
                      title="Drag to reorder"
                      onPointerDown={(e) => { if (e.button !== 0 && e.pointerType === 'mouse') return; e.currentTarget.setPointerCapture(e.pointerId); setDrag({ from: i, over: i }); }}
                      onPointerMove={(e) => { if (!drag || drag.from !== i) return; const o = slotAt(e.clientX, e.clientY); if (o >= 0 && o !== drag.over) setDrag({ from: i, over: o }); }}
                      onPointerUp={dragEnd} onPointerCancel={() => setDrag(null)}
                    >
                      <b className="ln">{i + 1}</b>
                      <SpriteImg id={baseSpeciesId(t)} shiny={isShinyToken(t)} size={28} />
                      <span className="nm-col">
                        <span className="nm">{tokenLabel(t)}{siblings(t) > 1 && <small className="indiv">№{kitIndexOf(t) + 1}</small>}</span>
                        <span className="lr-kit">{kitFor(t).map((m) => m.name).join(' · ')}</span>
                      </span>
                      {i < 2 && <span className="badge aqua lr-active">Active</span>}
                      <span className="bars" aria-label={`HP ${st.hp}, Attack ${Math.max(st.atk, st.spAtk)}, Defense ${st.def}`}>
                        {BAR_KEYS.map((k) => { const b = statBand(t, k); return (
                          <span key={k} className={`bar ${k} ${b.band}`} title={`${STAT_SUFFIX[k]} ${b.value} · ${BAND_LABEL[b.band]} for this reef`}><small>{STAT_SUFFIX[k]}</small><i><em style={{ width: `${Math.round(100 * b.fill)}%` }} /></i></span>
                        ); })}
                      </span>
                      <span className="grip" aria-hidden>⋮⋮</span>
                      {/* remove from the party (USER REQUEST 2026-12-23): a small ✕ pinned to the row's top-right corner,
                          out of the layout; its own pointer-down never starts the row's drag */}
                      <button
                        type="button" className="lr-x interactive" aria-label={`Remove ${tokenLabel(t)} from the party`} title="Remove from the party"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => { e.stopPropagation(); toggleParty(t); }}
                      ><Ic icon={X} size={10} /></button>
                    </div>
                  ) : (
                    <div key={i} data-slot={i} className={`lineup-row empty ${drag && drag.over === i ? 'drag-over' : ''}`}>
                      <b className="ln">{i + 1}</b>
                      <span className="nm"><span className="nm-long">— pick from your collection —</span><span className="nm-short">— empty —</span></span>
                    </div>
                  );
                })}
              </div>
              {rating && advice && (
                <div className={`team-strength ${rating.band}`}>
                  <div className="row between" style={{ alignItems: 'baseline' }}>
                    <div className="eyebrow">Team strength</div>
                    <b className="ts-band">{party.length ? BAND_LABEL[rating.band] : '—'}</b>
                  </div>
                  <div className="ts-track" role="meter" aria-label="Team strength against this level's bosses" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(rating.fill * 100)}
                    style={{ '--weak': `${(BANDS.weak / BANDS.full) * 100}%`, '--strong': `${(BANDS.strong / BANDS.full) * 100}%` } as React.CSSProperties}>
                    <i style={{ width: `${Math.round(rating.fill * 100)}%` }} />
                  </div>
                  <p className="ts-note small"><b>{advice.demands}</b> {advice.reorder ? <><span className="ts-reorder">{advice.reorder}</span> </> : null}{advice.plan}</p>
                </div>
              )}
              </>
            )}
            <p className="muted small brief-flavor">
              <b className="tip-tag"><Ic icon={Lightbulb} size={13} /> Tip:</b>{' '}
              {level.companions
                ? 'The species are drawn fresh for every dive. Your team does the fighting, under the reef and on the swell — a knocked-out wild Pokémon is caught. Elite predators hunt the team.'
                : 'The species are drawn fresh for every dive. Predators roam the reef — catch what you need before they get there first. Missed Poké Balls are lost.'}
              {resume ? ` Resuming your previous dive — ${fmtTime(resume.elapsed ?? 0)} on the clock so far; the dive time counts every sitting.` : ''}
            </p>
            </div>
            {level.companions && (
              <div className="brief-right">
                <div className="row between wrap">
                  <div>
                    <div className="eyebrow">Your Party</div>
                    <div className="muted small">Pick up to {COMBAT.PARTY_SIZE} from your collection — the first two swim at your side. Their moves weaken wild Pokémon for easier catches.</div>
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <input className="stat-filter roster-search" type="search" placeholder="Search…" aria-label="Search your collection by name" value={query} onChange={(e) => setQuery(e.target.value)} />
                    <select className="stat-filter" value={sortBy} aria-label="Sort or filter the roster" onChange={(e) => { Audio.uiClick(); setSortBy(e.target.value as RosterSort); }}>
                      <option value="atk">Max Atk</option>
                      <option value="hp">Max HP</option>
                      <option value="def">Max Def</option>
                      <option value="spDef">Max Sp. Def</option>
                      <option value="sky">Sky</option>
                    </select>
                    {party.length > 0 && (
                      <button className="btn ghost" style={{ minHeight: 32, padding: '0 10px' }} onClick={() => { Audio.uiClick(); setParty([]); }}>
                        Reset All
                      </button>
                    )}
                    <span className={`badge ${party.length ? 'aqua' : 'red'}`}>{party.length} / {COMBAT.PARTY_SIZE}</span>
                  </div>
                </div>
                {partyShinies > 0 && (
                  <p className={`shiny-note ${shinyBlocked ? 'limit' : ''}`} role="status">
                    <Ic icon={Shiny} size={12} color="currentColor" /> {shinyBlocked
                      ? `Shiny limit reached — ${partyShinies} of ${COMBAT.PARTY_SHINY_MAX}. Drop one to pick another shiny.`
                      : `Shiny limit: up to ${COMBAT.PARTY_SHINY_MAX} shiny Pokémon per party, a shiny Boss Pokémon included (${partyShinies} of ${COMBAT.PARTY_SHINY_MAX}).`}
                  </p>
                )}
                {q && caught.length === 0 && (sortBy === 'sky' || bossTokens.length === 0) ? (
                  <p className="muted small" style={{ marginTop: 10 }}>Nothing in your collection matches “{query.trim()}”.</p>
                ) : sortBy === 'sky' && caught.length === 0 ? (
                  <p className="muted small" style={{ marginTop: 10 }}>No sky Pokémon caught yet — they circle above the waves on every level.</p>
                ) : caught.length === 0 && bossTokens.length === 0 ? (
                  <p className="muted small" style={{ marginTop: 10 }}>You haven't caught any Pokémon yet — replay an earlier level to build a team.</p>
                ) : (
                  <div className="party-scroll">
                    {bossTokens.length > 0 && sortBy !== 'sky' && (
                      <>
                        <div className="row between">
                          <div className="eyebrow" style={{ color: 'var(--gold)' }}>Boss Pokémon</div>
                          <span className="badge gold">field one at a time</span>
                        </div>
                        <div className="party-grid">
                          {bossTokens.map((t) => {
                            const idx = party.indexOf(t);
                            const shiny = isShinyToken(t);
                            return (
                              <button key={t} className={`card clickable party-cell boss-cell ${idx >= 0 ? 'selected' : ''}`} onClick={() => toggleParty(t)} aria-pressed={idx >= 0}>
                                <SpriteImg id={baseSpeciesId(t)} shiny={shiny} size={48} className={shiny ? 'shiny-glow' : ''} />
                                <span className="n">{shiny && <Ic icon={Shiny} size={12} color="var(--gold)" />}{tokenLabel(t)}{siblings(t) > 1 && <small className="indiv" title="One of several you caught — each keeps its own moves">№{kitIndexOf(t) + 1}</small>}</span>
                                <span className="stat">{statOf(t, statKey)} {STAT_SUFFIX[statKey]}</span>
                                <KitChips kit={kitFor(t)} />
                                {idx >= 0 && <span className={`slot ${idx < 2 ? 'active' : ''}`}>{idx < 2 ? `Active ${idx + 1}` : `#${idx + 1}`}</span>}
                              </button>
                            );
                          })}
                        </div>
                        {caught.length > 0 && <div className="eyebrow" style={{ marginTop: 14 }}>Your Collection</div>}
                      </>
                    )}
                    <div className="party-grid">
                      {caught.map((t) => {
                        const idx = party.indexOf(t);
                        const shiny = isShinyToken(t);
                        return (
                          <button key={t} className={`card clickable party-cell ${shiny ? 'shiny-cell' : ''} ${idx >= 0 ? 'selected' : ''}`} onClick={() => toggleParty(t)} aria-pressed={idx >= 0}>
                            <SpriteImg id={baseSpeciesId(t)} shiny={shiny} size={48} className={shiny ? 'shiny-glow' : ''} />
                            <span className="n">{shiny && <Ic icon={Shiny} size={12} color="var(--gold)" />}{tokenLabel(t)}{siblings(t) > 1 && <small className="indiv" title="One of several you caught — each keeps its own moves">№{kitIndexOf(t) + 1}</small>}</span>
                            <span className="stat">{statOf(t, statKey)} {STAT_SUFFIX[statKey]}</span>
                            <KitChips kit={kitFor(t)} />
                            {idx >= 0 && <span className={`slot ${idx < 2 ? 'active' : ''}`}>{idx < 2 ? `Active ${idx + 1}` : `#${idx + 1}`}</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="brief-foot">
              <div className="hr" />
              {error ? (
                <div className="row between"><span className="badge red">Could not prepare the reef: {error}</span><button className="btn ghost" onClick={onBack}>Back</button></div>
              ) : (
                <div className="row between wrap">
                  <div className="grow">
                    <div className="progress"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
                    <div className={`small reef-status ${ready ? 'ready' : ''}`} style={{ marginTop: 6 }}>{ready ? 'Reef is Ready!' : 'Reef is loading…'}</div>
                  </div>
                  <div className="row">
                    <button className="btn ghost" onClick={() => { Audio.uiClick(); onBack(); }}>← Back</button>
                    <button className="btn primary big" disabled={!ready || (level.companions && party.length === 0)} onClick={() => { Audio.uiConfirm(); enter(); }}>{isTouch ? 'Dive in' : 'Enter Reef'} →</button>
                  </div>
                </div>
              )}
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}

/** How many candidate sprites a pool objective (curious / bottom / defensive / stage) shows before "+n". */
const CAST_MAX = 5;

/** One mission entry. Once the reef is prepared the rolled Pokémon stand in front of the count — the group's species
 *  × members, then its guardian — so the trainer sees exactly who to catch (USER FEEDBACK 2026-12-16); pool objectives
 *  show every species that can satisfy them. Until then (the first second of the brief) only the words show. */
function BriefRow({ icon, label, count, guardian, o }: { icon: LucideIcon; label: string; count: number; guardian?: boolean; o?: MissionObjective }) {
  const c = o?.caught ?? 0;
  const cast = o ? (o.speciesId ? [o.speciesId] : o.candidateSpecies.slice(0, CAST_MAX)) : [];
  const more = o && !o.speciesId ? o.candidateSpecies.length - cast.length : 0;
  const g = o?.guardianRequired ? o.guardianSpeciesId : undefined;
  return (
    <div className="objective">
      <div><Ic icon={icon} size={18} color="var(--aqua)" /></div>
      <div>
        <div className="label">{label}</div>
        {o ? (
          <div className="cast" aria-label={`${cast.map((id) => SPECIES[id].name).join(', ')} × ${count}${g ? `, guardian ${SPECIES[g].name}` : ''}`}>
            {cast.map((id) => <SpriteImg key={id} id={id} size={28} className="cast-sprite" />)}
            {more > 0 && <span className="dim">+{more} more</span>}
            <span className="cast-n">× {count}</span>
            {g && <><span className="dim">·</span><SpriteImg id={g} size={28} className="cast-sprite" /><span className={`cast-g ${o.guardianCaught ? 'done' : ''}`}>{o.guardianCaught ? '✓' : '□'} guardian</span></>}
          </div>
        ) : guardian && <div className="guardian">□ Their guardian</div>}
      </div>
      <div className="count">{c} / {count}</div>
    </div>
  );
}
