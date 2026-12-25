/** In-game heads-up display: mission panel, status chips, crosshair + target pointer, ball tray, lure, toasts, catch card, overlays. */
import { useEffect, useMemo, useState, useRef } from 'react';
import { Ic, OBJECTIVE_ICONS, Target, Sparkles, Shiny, Hourglass, Swords, User, AlertTriangle, LifeBuoy, BookOpen, Settings, Play, Pause, Sun, Moon, Sunset, Smartphone, Heart, Waves, Crosshair, Gem, Zap, Map, Compass, Gamepad2, ArrowLeft, Info } from '../components/icons';
import { COMBAT } from '@/data/combatConfig';
import { useStore, SLOT_HOLD_MS, type SlotTip } from '@/state/store';
import { session } from '@/engine/GameSession';
import { BALL_ORDER, BALLS } from '@/data/balls';
import { BERRIES, BERRY_KEYS, berryBlurb, isHeldBerry } from '@/data/berries';
import { CHEST, CHEST_ICONS, LOOT, LOOT_KEYS, LOOT_ORDER } from '@/data/chest';
import { GAME } from '@/data/gameConfig';
import { SPECIES, baseSpeciesId, isShinyToken, tokenLabel } from '@/data/species';
import { BEHAVIOR_GROUPS } from '@/data/behaviorGroups';
import { objectiveDone } from '@/engine/sim/mission';
import { PokeballIcon, SpriteImg, TypeIcon, Panel } from '../components/common';
import { Wordmark } from '../components/Wordmark';
import { TYPE_COLORS, type MoveType } from '@/data/moves';
import { Audio } from '@/audio/AudioManager';
import { FullscreenButton } from '../components/FullscreenButton';
import { requestPointerLock } from '@/render/player/CameraRig';
import { CollectionView } from '../screens/CollectionScreen';
import { SettingsView } from '../screens/SettingsScreen';
import type { MissionObjective } from '@/engine/ecosystem/generator';

const ObjectiveIcon = ({ kind, size = 14 }: { kind: MissionObjective['kind']; size?: number }) => <Ic icon={OBJECTIVE_ICONS[kind] ?? Target} size={size} />;

/** The dialog's main button takes the keyboard focus (Enter and Esc work at once) WITHOUT scrolling to it: on a short
 *  screen `autoFocus` opened How to Play at its last line, the Back button (USER REPORT 2026-12-26). A stable
 *  function, so React calls it once, when the button mounts. */
const focusNoScroll = (el: HTMLButtonElement | null) => { el?.focus({ preventScroll: true }); };

function ObjectiveRow({ o, risk, index, siblings }: { o: MissionObjective; risk: boolean; index: number; siblings: number }) {
  const done = objectiveDone(o);
  const label = siblings > 1 ? `${o.label} ${String.fromCharCode(65 + index)}` : o.label;
  const chips = o.kind === 'stageCatch' ? o.candidateSpecies.slice(0, 4) : o.speciesId ? [] : o.candidateSpecies;
  return (
    <div className={`objective ${done ? 'done' : ''} ${risk && !done ? 'risk' : ''} ${o.kind === 'boss' ? 'boss' : ''}`}>
      <div className="check">{done ? '✓' : ''}</div>
      <div>
        <div className="label">
          <span><ObjectiveIcon kind={o.kind} /> {label}</span>
          {o.speciesId ? <span className="species"><SpriteImg id={o.speciesId} size={26} />{SPECIES[o.speciesId].name}</span>
            : <>{chips.map((c) => <span key={c} className="species"><SpriteImg id={c} size={26} />{SPECIES[c].name}</span>)}{o.kind === 'stageCatch' && o.candidateSpecies.length > 4 ? <span className="dim small">+{o.candidateSpecies.length - 4} more</span> : null}</>}
        </div>
        {o.guardianRequired && o.guardianSpeciesId && (
          <div className={`guardian ${o.guardianCaught ? 'done' : ''}`}>{o.guardianCaught ? '✓' : '□'} Guardian · <SpriteImg id={o.guardianSpeciesId} size={18} /> {SPECIES[o.guardianSpeciesId].name}</div>
        )}
      </div>
      <div className="count">{o.caught} / {o.required}{risk && !done && <small><Ic icon={AlertTriangle} size={10} color="var(--gold)" /></small>}</div>
    </div>
  );
}

export function MissionPanel({ compact, onToggle }: { compact: boolean; onToggle: () => void }) {
  const mission = useStore((s) => s.mission);
  const atRisk = useStore((s) => s.hud.atRisk);
  const collapsed = useStore((s) => s.save.settings.missionCollapsed);
  const setSettings = useStore((s) => s.setSettings);
  const isTouch = useStore((s) => s.isTouch);
  if (!mission) return null;
  const pct = mission.total ? (mission.caught / mission.total) * 100 : 0;
  // touch: no collapse-to-pill — the bar itself opens the mission modal
  if (collapsed && !isTouch) {
    return (
      <button className="mission-mini glass interactive" title="Show mission (M)" onClick={() => { Audio.uiClick(); setSettings({ missionCollapsed: false }); }}>
        <span><Ic icon={Target} size={14} /></span>
        <b className="mono">{mission.caught}<small> / {mission.total}</small></b>
        <i className="mini-bar"><em style={{ width: `${pct}%` }} /></i>
        <span className="kbd key-hint">M</span>
      </button>
    );
  }
  const schools = mission.objectives.filter((o) => o.kind === 'school').length;
  const passives = mission.objectives.filter((o) => o.kind === 'passive').length;
  let si = 0, pi = 0;
  return (
    <Panel className={`mission-panel interactive ${compact ? 'compact' : ''}`}>
      <div className="head">
        <button className="grow" style={{ textAlign: 'left', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }} onClick={onToggle} aria-expanded={!compact}>
          <span className="lvl">{compact ? `LEVEL ${session.level.id}` : session.level.title}</span>
          <span className="tot">{mission.caught} <small>/ {mission.total}</small></span>
        </button>
        {isTouch
          ? !compact && <button className="collapse-btn" aria-label="Close mission" onClick={() => { Audio.uiClick(); onToggle(); }}>✕</button>
          : <><span className="kbd key-hint" title="M hides the mission panel">M</span><button className="collapse-btn" title="Hide mission panel (M)" aria-label="Hide mission panel" onClick={() => { Audio.uiClick(); setSettings({ missionCollapsed: true }); }}>▾</button></>}
      </div>
      <div className="progress"><i style={{ width: `${pct}%` }} /></div>
      <div className="mission-list" style={{ marginTop: 6 }}>
        {mission.objectives.map((o) => {
          const idx = o.kind === 'school' ? si++ : o.kind === 'passive' ? pi++ : 0;
          const sib = o.kind === 'school' ? schools : o.kind === 'passive' ? passives : 1;
          return <ObjectiveRow key={o.id} o={o} risk={atRisk.includes(o.id)} index={idx} siblings={sib} />;
        })}
      </div>
      {compact && <div className="expand-hint">Tap for mission</div>}
    </Panel>
  );
}

/** Lifelines: four hearts under the mission label. Every KO dims one; losing the last wipes the level. */
function Lifelines() {
  const lives = useStore((s) => s.hud.lives);
  const max = Math.max(COMBAT.PLAYER_LIVES, lives); // a blue heart can push the row past four
  return (
    <div className={`lifelines glass ${lives <= 1 ? 'last' : ''}`} title={`Lifelines: ${lives} of ${max}. Lose them all and the level starts over.`} aria-label={`${lives} of ${max} lifelines left`}>
      {Array.from({ length: max }, (_, i) => <span key={i} className={`heart ${i < lives ? 'on' : 'off'}`}><Ic icon={Heart} size={16} /></span>)}
    </div>
  );
}

function BallChip() {
  const inv = useStore((s) => s.save.inventory);
  const ballType = useStore((s) => s.hud.ballType);
  const ballMode = useStore((s) => s.hud.ballMode);
  const isTouch = useStore((s) => s.isTouch);
  // with the chest's Ball Launcher in hand the chip counts its magazine, not the bag
  const magCount = useStore((s) => (s.hud.chest?.weapon === 'ballGun' && s.hud.chest.gunAmmo ? s.hud.chest.gunAmmo[s.hud.ballType] : null));
  const count = magCount ?? inv[ballType];
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // tap cycles (and pins) the ball; holding half a second hands control back to AUTO
  const down = () => { holdTimer.current = setTimeout(() => { holdTimer.current = null; session.clearBallPin(); }, 500); };
  const up = () => { if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; session.cycleBall(1); } };
  return (
    <button className="glass ball-chip interactive" onPointerDown={down} onPointerUp={up} onPointerCancel={up}
      aria-label={`${BALLS[ballType].name}, ${count} left${magCount !== null ? ' in the launcher' : ''} — ${ballMode === 'auto' ? 'picked automatically' : 'pinned'}`}
      title={isTouch ? undefined : 'Auto-picked for your target · 1–4 or Q to pin · hold to return to auto'}>
      <PokeballIcon ball={ballType} size={26} />
      <span className="count">{count}</span>
      <span className={`mode ${ballMode === 'pinned' ? 'pinned' : ''}`}>{ballMode === 'auto' ? 'AUTO' : BALLS[ballType].short}</span>
      {!isTouch && <span className="kbd key-hint" title="1–4 pick a ball">1–4</span>}
    </button>
  );
}

/** Touch devices — phones and tablets alike (USER RULING 2026-12-24: "Tablets will also get the top-right pill").
 *  There the berry and held-item bars leave the bottom of the screen, where they covered the third-person trainer,
 *  for the "Berries and Held Items" pill at the top right. Desktop keeps the bars. */
const usePouch = () => useStore((s) => s.isTouch);

/**
 * Press and hold a slot — mouse or finger — and its info card shows instead of the item being used (USER 2026-12-24).
 * A mouse resting on a slot shows the card too. `held()` tells the click that follows a hold to do nothing.
 * (The keys do the same in CameraRig: a tap uses the item, holding the key shows the card.)
 */
function useSlotHold() {
  const st = useRef<{ timer: ReturnType<typeof setTimeout> | null; linger: ReturnType<typeof setTimeout> | null; shown: boolean }>({ timer: null, linger: null, shown: false });
  useEffect(() => () => { const c = st.current; if (c.timer) clearTimeout(c.timer); if (c.linger) clearTimeout(c.linger); useStore.getState().setSlotTip(null); }, []);
  const show = (tip: SlotTip) => { const c = st.current; if (c.linger) { clearTimeout(c.linger); c.linger = null; } useStore.getState().setSlotTip(tip); };
  const end = (e: React.PointerEvent) => {
    const c = st.current;
    if (c.timer) { clearTimeout(c.timer); c.timer = null; }
    if (c.linger) clearTimeout(c.linger);
    // a finger leaves the card up a moment longer, so it can be read once the hand is out of the way
    if (e.pointerType === 'touch' && c.shown) c.linger = setTimeout(() => { c.linger = null; useStore.getState().setSlotTip(null); }, 1400);
    else { c.linger = null; useStore.getState().setSlotTip(null); }
  };
  return {
    held: () => { const was = st.current.shown; st.current.shown = false; return was; },
    bind: (tip: SlotTip) => ({
      onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') show(tip); },
      onPointerDown: () => {
        const c = st.current; c.shown = false;
        if (c.timer) clearTimeout(c.timer);
        c.timer = setTimeout(() => { c.timer = null; c.shown = true; show(tip); }, SLOT_HOLD_MS);
      },
      onPointerUp: end, onPointerCancel: end, onPointerLeave: end,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(), // a long press must not open the browser's own menu
    }),
  };
}

/** What a slot's info card says: the item, what it does, how many there are and how to use it. */
function useSlotInfo(tip: SlotTip | null): { icon: string; name: string; blurb: string; foot: string } | null {
  const b = useStore((s) => s.hud.berries);
  const c = useStore((s) => s.hud.chest);
  const isTouch = useStore((s) => s.isTouch);
  if (!tip) return null;
  if (tip.bar === 'berry') {
    const s = b?.slots[tip.i]; if (!b || !s) return null;
    const B = BERRIES[s.id];
    const verb = isHeldBerry(s.id) ? 'hold it' : 'eat it';
    const have = s.held !== null ? (s.count > 0 ? `Held now · ${s.count} more in the bag` : 'Held now') : s.count > 0 ? `${s.count} in the bag` : 'None in the bag yet';
    const how = s.count > 0 ? (isTouch ? `tap to ${verb}` : `press ${BERRY_KEYS[tip.i]} to ${verb}`) : 'found on the sea floor';
    return { icon: B.icon, name: B.name, blurb: berryBlurb(s.id, b.kind), foot: `${have} · ${how}` };
  }
  const s = c?.slots[tip.i]; if (!c || !s) return null;
  const L = LOOT[s.id];
  const owned = s.count !== null;
  const gun = s.id === 'ballGun' || s.id === 'laserGun';
  const verb = gun ? (c.weapon === s.id ? 'put it away' : 'equip it') : 'use it';
  const foot = owned ? `${c.weapon === s.id ? 'In hand · ' : ''}${s.count} left · ${isTouch ? `tap to ${verb}` : `press ${LOOT_KEYS[tip.i]} to ${verb}`}` : 'Not found yet · open the Treasure Chest';
  return { icon: L.icon, name: L.name, blurb: L.blurb, foot };
}

/** The info card of one bar, floating over the slot it describes. */
function SlotTipCard({ bar, n }: { bar: SlotTip['bar']; n: number }) {
  const tip = useStore((s) => (s.slotTip?.bar === bar ? s.slotTip : null));
  const info = useSlotInfo(tip);
  if (!tip || !info) return null;
  return (
    <div className="slot-tip" role="tooltip" style={{ '--i': tip.i, '--n': n } as React.CSSProperties}>
      <img src={info.icon} alt="" draggable={false} />
      <div><b>{info.name}</b><span className="tb">{info.blurb}</span><span className="tf">{info.foot}</span></div>
    </div>
  );
}

/** The five berry slots (R T Y U I): counts, held markers and effect timers. Tap to eat, hold to read. */
function BerrySlots({ onUsed }: { onUsed?: () => void }) {
  const b = useStore((s) => s.hud.berries);
  const isTouch = useStore((s) => s.isTouch);
  const hold = useSlotHold();
  if (!b) return null;
  return (
    <>
      {b.slots.map((s, i) => {
        const B = BERRIES[s.id];
        const fx = b.effects.find((e) => e.id === s.id);
        const held = s.held !== null;
        return (
          <button key={s.id} className={`berry-slot ${s.count === 0 ? 'empty' : ''} ${held ? 'held' : ''} ${fx ? 'active' : ''}`}
            aria-disabled={s.count === 0}
            aria-label={`${B.name}: ${s.count} in the bag${held ? ', held' : ''}${fx ? `, active for ${Math.ceil(fx.remaining)} s` : ''}. ${berryBlurb(s.id, b.kind)}`}
            {...hold.bind({ bar: 'berry', i })}
            onClick={() => { if (hold.held() || s.count === 0) return; session.useBerry(i); onUsed?.(); }}>
            <img src={B.icon} alt="" draggable={false} />
            {fx && <span className="cdp" style={{ background: `conic-gradient(rgba(5,11,23,.72) ${(1 - fx.remaining / (fx.total || 1)) * 360}deg, transparent 0deg)` }} />}
            {s.count > 0 && <span className="cnt">{s.count}</span>}
            {held && <span className="held-dot" aria-hidden />}
            {!isTouch && <span className="kbd">{BERRY_KEYS[i]}</span>}
          </button>
        );
      })}
    </>
  );
}

/** The four held-item slots (G H J K) — Ball Launcher, Catch Laser, Restock Timer, Blue Heart. Tap to use, hold to read. */
function LootSlots({ onUsed }: { onUsed?: () => void }) {
  const c = useStore((s) => s.hud.chest);
  const isTouch = useStore((s) => s.isTouch);
  const hold = useSlotHold();
  if (!c) return null;
  return (
    <>
      {c.slots.map((s, i) => {
        const L = LOOT[s.id];
        const owned = s.count !== null;
        const equipped = c.weapon === s.id;
        return (
          <button key={s.id} className={`berry-slot loot-slot ${owned ? '' : 'empty'} ${equipped ? 'equipped' : ''}`} aria-disabled={!owned}
            aria-label={`${L.name}${owned ? `: ${s.count} left` : ': not found yet'}${equipped ? ', equipped' : ''}. ${L.blurb}`}
            {...hold.bind({ bar: 'loot', i })}
            onClick={() => { if (hold.held() || !owned) return; session.useLoot(i); onUsed?.(); }}>
            <img src={L.icon} alt="" draggable={false} />
            {owned && <span className="cnt">{s.count}</span>}
            {!isTouch && <span className="kbd">{LOOT_KEYS[i]}</span>}
          </button>
        );
      })}
    </>
  );
}

/** This heart's berries as a bar (desktop; touch devices have them in the pill at the top right). */
function BerryBar() {
  const b = useStore((s) => s.hud.berries);
  const pouch = usePouch();
  if (!b || pouch) return null;
  return (
    <div className="berry-bar glass interactive" role="toolbar" aria-label="Berries">
      <BerrySlots />
      <SlotTipCard bar="berry" n={b.slots.length} />
    </div>
  );
}

/** The treasure chest's loot as a bar. Hidden until something is found (and on touch devices, where the pill has it). */
function LootBar() {
  const c = useStore((s) => s.hud.chest);
  const pouch = usePouch();
  if (!c || !c.active || pouch) return null;
  return (
    <div className="berry-bar loot-bar glass interactive" role="toolbar" aria-label="Held items">
      <LootSlots />
      <SlotTipCard bar="loot" n={c.slots.length} />
    </div>
  );
}

/**
 * Phones and tablets (USER 2026-12-24): the two bars sat over the swimming third-person trainer, so they live behind one pill at the
 * top right, under the pause row — the mirror of the mission pill at the top left. A tap opens both rows without
 * pausing; a tap on a slot uses it and closes the panel; holding a slot reads its info on the panel's last line; a tap
 * anywhere else closes it. Shown from the first berry or held item on, like the bars it replaces.
 */
function ItemPouch() {
  const touch = usePouch();
  const berriesOn = useStore((s) => !!s.hud.berries?.active);
  const lootOn = useStore((s) => !!s.hud.chest?.active && s.hud.catchMode);
  const weapon = useStore((s) => s.hud.chest?.weapon ?? 'hands');
  const lead = useStore((s) => s.hud.berries?.slots.find((x) => x.count > 0 || x.held !== null)?.id ?? null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const tip = useStore((s) => s.slotTip);
  const info = useSlotInfo(open ? tip : null);
  const shown = touch && (berriesOn || lootOn);
  useEffect(() => { if (!shown) setOpen(false); }, [shown]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open]);
  if (!shown) return null;
  const icon = weapon !== 'hands' ? LOOT[weapon].icon : lead ? BERRIES[lead].icon : lootOn ? CHEST_ICONS.open : BERRIES.oran.icon;
  const close = () => setOpen(false);
  return (
    <div className="pouch" ref={ref}>
      <button className={`pouch-pill glass interactive ${weapon !== 'hands' ? 'armed' : ''}`} aria-expanded={open} aria-haspopup="dialog"
        onClick={() => { Audio.uiClick(); setOpen((o) => !o); }}>
        <img src={icon} alt="" draggable={false} />
        <span>Berries and Held Items</span>
        <i className="chev" aria-hidden>▾</i>
      </button>
      {open && (
        <div className="pouch-panel glass interactive" role="dialog" aria-label="Berries and Held Items">
          <div className="pouch-groups">
            {lootOn && <div><div className="pouch-h">Held Items</div><div className="pouch-row"><LootSlots onUsed={close} /></div></div>}
            {berriesOn && <div><div className="pouch-h">Berries</div><div className="pouch-row"><BerrySlots onUsed={close} /></div></div>}
          </div>
          <div className={`pouch-info ${info ? 'on' : ''}`} role="status">
            {info ? <><b>{info.name}</b><span className="tb">{info.blurb}</span><span className="tf">{info.foot}</span></> : 'Tap to use · hold for info'}
          </div>
        </div>
      )}
    </div>
  );
}

/** Desktop: what is in hand, to the right of the ball chip — the launcher's magazine or the laser's rounds. */
function WeaponPanel() {
  const c = useStore((s) => s.hud.chest);
  const isTouch = useStore((s) => s.isTouch);
  const catchMode = useStore((s) => s.hud.catchMode);
  if (isTouch || !catchMode || !c || c.weapon === 'hands') return null;
  const L = LOOT[c.weapon];
  return (
    <div className={`weapon-panel glass ${c.weapon}`}>
      <img src={L.icon} alt="" draggable={false} />
      <div className="txt">
        <div className="name">{L.name}</div>
        {c.weapon === 'ballGun' && c.gunAmmo
          ? <div className="ammo">{BALL_ORDER.map((b) => <span key={b} title={BALLS[b].name}><PokeballIcon ball={b} size={12} />{c.gunAmmo![b]}</span>)}</div>
          : <div className="ammo"><b>{c.laser}</b> rounds</div>}
        <div className="hint">Left click fires · <span className="kbd">{LOOT_KEYS[LOOT_ORDER.indexOf(c.weapon)]}</span> puts it away</div>
      </div>
    </div>
  );
}

/** Ball controls live at bottom-centre — except underwater in companion levels, where the team fights. */
function BallCatchControls() {
  const catchMode = useStore((s) => s.hud.catchMode);
  if (!catchMode) return null;
  return <><LootBar /><BerryBar /><BallChip /></>;
}

/** First-run tutorial: one instruction at a time, progress dots, always skippable. */
function TutorialBanner() {
  const tut = useStore((s) => s.hud.tutorial);
  if (!tut) return null;
  return (
    <div className={`tutorial-banner glass interactive ${tut.step === 'done' ? 'done' : ''}`}>
      <div className="dots" aria-hidden>
        {Array.from({ length: tut.n }, (_, i) => <i key={i} className={i < tut.i ? 'past' : i === tut.i ? 'cur' : ''} />)}
      </div>
      <div className="txt">{tut.text}</div>
      {tut.step !== 'done' && <button className="skip" onClick={() => { Audio.uiClick(); session.skipTutorial(); }}>Skip</button>}
    </div>
  );
}

const MOVE_KEYS: [string, string][] = [['5', '6'], ['7', '8']];

function PartyBar() {
  const party = useStore((s) => s.hud.party);
  const isTouch = useStore((s) => s.isTouch);
  const catchMode = useStore((s) => s.hud.catchMode);
  if (!session.companionsEnabled || party.list.length === 0) return null;
  if (catchMode) return null; // solo levels: Poké Balls, no team
  const reserves = party.list.filter((t) => !party.active.some((a) => a?.token === t));
  return (
    <div className="party-bar interactive">
      <BerryBar />
      <div className="party-row">
      {party.active.map((a, slot) => a ? (
        <div key={slot} className={`q-card s${slot} ${a.dueling ? 'dueling' : ''}`}>
          {a.moves.map((mv, mi) => {
            const cd = a.cd[mi];
            const tc = TYPE_COLORS[a.moveTypes[mi] as MoveType] ?? '#94a3b8';
            const tile = (
              <button key={mi} className={`q-move ${cd > 0 ? 'cooling' : ''}`} disabled={cd > 0}
                style={{ '--tc': tc } as React.CSSProperties}
                onClick={() => session.castPartnerMove(slot as 0 | 1, mi as 0 | 1)}>
                <span className="tile">
                  <TypeIcon type={a.moveTypes[mi]} size={28} />
                  {cd > 0 && <span className="cdp" style={{ background: `conic-gradient(rgba(5,11,23,.72) ${Math.min(1, cd / (a.cdMax[mi] || 1)) * 360}deg, transparent 0deg)` }} />}
                  {cd <= 0 && !isTouch && <span className="kbd">{MOVE_KEYS[slot][mi]}</span>}
                </span>
                <span className="q-mn">{mv}</span>
              </button>
            );
            // Quest layout: move tile · Pokémon · move tile
            return mi === 0 ? [tile, (
              <div key="mid" className="q-mid">
                <SpriteImg id={a.speciesId} shiny={a.shiny} size={46} />
                <span className="q-name">{a.shiny && <Ic icon={Shiny} size={11} color="var(--gold)" />}{SPECIES[a.speciesId].name}</span>
                <HpBar className="q-hp" hp={a.hp} maxHp={a.maxHp} def={a.def} spDef={a.spDef} />
              </div>
            )] : tile;
          })}
        </div>
      ) : (
        <div key={slot} className="party-card glass empty">
          <div className="muted small">Slot {slot + 1} empty{reserves.length > 0 && !isTouch ? <span className="dim"> · press <span className="kbd">{MOVE_KEYS[slot][0]}</span></span> : ''}</div>
          {reserves.length > 0 && <button className="btn ghost" style={{ minHeight: 30, padding: '0 10px', fontSize: 12 }} onClick={() => session.sendNextReserve(slot as 0 | 1)}>Send out</button>}
        </div>
      ))}
      {reserves.length > 0 && (
        <div className="reserves">
          {reserves.map((t) => {
            const down = party.downed.includes(t);
            return (
              <button key={t} className={`reserve-chip ${down ? 'down' : ''}`} disabled={down} title={down ? `${tokenLabel(t)} is exhausted` : `Send out ${tokenLabel(t)}`}
                onClick={() => {
                  const slot = party.active[0] === null ? 0 : party.active[1] === null ? 1 : 0;
                  session.swapPartner(slot as 0 | 1, t);
                }}>
                <SpriteImg id={baseSpeciesId(t)} shiny={isShinyToken(t)} size={28} unseen={down} />
              </button>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}

function SwapPrompt() {
  const prompt = useStore((s) => s.hud.swapPrompt);
  const isTouch = useStore((s) => s.isTouch);
  if (!prompt) return null;
  const key = prompt.slot === 0 ? '9' : '0';
  return (
    <button className="swap-prompt glass strong interactive" onClick={() => session.swapSlotWithBest(prompt.slot)}>
      <SpriteImg id={baseSpeciesId(prompt.from)} shiny={isShinyToken(prompt.from)} size={34} />
      <div className="txt">
        <b>{tokenLabel(prompt.from)} is weak!</b>
        <span>{isTouch ? 'Tap here' : <>Press <span className="kbd">{key}</span></>} to swap in {tokenLabel(prompt.to)}</span>
      </div>
      <SpriteImg id={baseSpeciesId(prompt.to)} shiny={isShinyToken(prompt.to)} size={34} />
    </button>
  );
}

function PlayerVitals() {
  const hp = useStore((s) => s.hud.playerHp);
  const hitSeq = useStore((s) => s.hud.playerHitSeq);
  const frac = Math.max(0, Math.min(1, hp / 100));
  return (
    <>
      <div className="player-hp glass" title="Your health">
        <span className="ic">{frac > 0.6 ? <Ic icon={User} size={15} /> : frac > 0.3 ? <Ic icon={AlertTriangle} size={15} color="var(--gold)" /> : <Ic icon={LifeBuoy} size={15} color="var(--red)" />}</span>
        <div className="bar"><i style={{ width: `${frac * 100}%`, background: frac > 0.6 ? 'linear-gradient(90deg,#35d0ff,#7ff0c9)' : frac > 0.3 ? 'linear-gradient(90deg,#ffd166,#ff9f43)' : 'linear-gradient(90deg,#ff7a7a,#f43f5e)' }} /></div>
        <b className="mono">{Math.round(hp)}</b>
      </div>
      {hitSeq > 0 && <div key={hitSeq} className="hit-vignette" />}
    </>
  );
}

function RecoveryOverlay() {
  const recovering = useStore((s) => Math.ceil(Math.max(0, s.hud.recovering)));   // whole seconds: it is shown as a count
  const koBy = useStore((s) => s.hud.koBy);
  if (recovering <= 0) return null;
  return (
    <div className="recovery-overlay">
      <div className="inner">
        <div className="eyebrow" style={koBy ? { color: 'var(--red)' } : undefined}>
          {koBy ? `${koBy.sky ? 'Sky Legendary ' : ''}${koBy.name} KO'd you!` : "You're exhausted…"}
        </div>
        <div className="count">{Math.ceil(recovering)}</div>
        <div className="muted small">{koBy ? `Taking you somewhere safe in ${Math.ceil(recovering)}s…` : 'Recovering — the current is carrying you to safety'}</div>
      </div>
    </div>
  );
}

/** The hotkey stable: a corner panel that never pauses the dive — Z/X/C/V mounts (tap works on touch). */
function RideStable({ isTouch }: { isTouch: boolean }) {
  const open = useStore((s) => s.hud.ridePicker);
  if (!open) return null;
  const options = session.rideOptions.slice(0, 4);
  const KEYS = ['Z', 'X', 'C', 'V'];
  return (
    <Panel className="ride-stable interactive strong">
      <div className="eyebrow">Choose your ride</div>
      {options.map((id, i) => (
        <button key={id} className="ride-row" onClick={() => { Audio.uiConfirm(); session.mount(id); }}>
          {!isTouch && <span className="kbd">{KEYS[i]}</span>}
          <SpriteImg id={id} size={26} />
          <span className="rn">{SPECIES[id].name}</span>
          <span className="rs">{Math.round(Math.max(9, SPECIES[id].speed))} m/s</span>
        </button>
      ))}
      <div className="dim small">{isTouch ? 'Tap to take off' : 'Press a key to take off · B closes'}</div>
    </Panel>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const pop = useStore((s) => s.popToast);
  useEffect(() => {
    if (!toasts.length) return;
    const t = toasts[0];
    const id = setTimeout(() => pop(t.id), t.ttl * 1000);
    return () => clearTimeout(id);
  }, [toasts, pop]);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <Panel key={t.id} className={`toast ${t.kind}`}>
          {t.speciesId && <SpriteImg id={t.speciesId} shiny={t.shiny} size={40} />}
          {t.icon && !t.speciesId && <img className="item" src={t.icon} alt="" />}
          <div><div className="t">{t.title}</div>{t.body && <div className="b">{t.body}</div>}</div>
        </Panel>
      ))}
    </div>
  );
}

function CatchCard() {
  const last = useStore((s) => s.lastCatch);
  const clear = useStore((s) => s.setLastCatch);
  useEffect(() => { if (!last) return; const id = setTimeout(() => clear(null), 2600); return () => clearTimeout(id); }, [last, clear]);
  if (!last) return null;
  const s = SPECIES[last.speciesId];
  return (
    <Panel className={`toast catch-toast ${last.shiny ? 'shiny' : ''}`}>
      <SpriteImg id={last.speciesId} shiny={last.shiny} size={40} className={last.shiny ? 'shiny-glow' : ''} />
      <div>
        <div className="t">{last.shiny ? `Shiny ${s.name} caught!` : `${s.name} caught!`}</div>
        <div className="b"><Ic icon={BookOpen} size={12} /> ✓{last.missionTarget ? <> · <Ic icon={Target} size={12} /> {last.objectiveLabel} ✓</> : ''}</div>
      </div>
    </Panel>
  );
}

/** Screen-space heading of a world offset around the crosshair: `ahead` (1 = dead ahead) and the arrow angle. */
function headingOf(dx: number, dz: number) {
  const yaw = session.player.yaw;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const dxz = Math.hypot(dx, dz) || 1;
  const nx = dx / dxz, nz = dz / dxz;
  const ahead = nx * fx + nz * fz, right = nx * rx + nz * rz;
  return { ahead, deg: (Math.atan2(right, ahead) * 180) / Math.PI }; // 0 = straight ahead
}

/** The gold arrow to the next mission target, and the smaller green one to a berry within 50 m. */
function TargetPointer() {
  const t = useStore((s) => s.hud.nearestTarget);
  const berry = useStore((s) => s.hud.berries?.nearest ?? null);
  const chest = useStore((s) => s.hud.chest);
  const [, force] = useState(0);
  useEffect(() => { const id = setInterval(() => force((n) => n + 1), 100); return () => clearInterval(id); }, []);
  const dwelling = !!chest && chest.state === 'unlocked' && chest.dwell01 > 0;
  if (!t && !berry && !chest?.nearest && !chest?.drop && !dwelling) return null;
  let target: React.ReactNode = null;
  if (t) {
    const h = headingOf(t.dx, t.dz);
    const inView = h.ahead > 0.94 && t.distance < 60;
    target = (
      <>
        {!inView && <div className="target-ring"><div className="target-arrow" style={{ transform: `rotate(${h.deg}deg)` }}><i /></div></div>}
        <div className="target-label"><SpriteImg id={t.speciesId} size={28} />{SPECIES[t.speciesId].name} · {Math.round(t.distance)} m</div>
      </>
    );
  }
  let pick: React.ReactNode = null;
  if (berry) {
    const h = headingOf(berry.dx, berry.dz);
    const inView = h.ahead > 0.94 && berry.distance < 40;
    const B = BERRIES[berry.id];
    pick = (
      <>
        {!inView && <div className="berry-ring"><div className="berry-arrow" style={{ transform: `rotate(${h.deg}deg)` }}><i /></div></div>}
        <div className="berry-label"><img src={B.icon} alt="" />{B.name} · {Math.round(berry.distance)} m</div>
      </>
    );
  }
  let loot: React.ReactNode = null;
  if (chest?.nearest) {
    const n = chest.nearest;
    const h = headingOf(n.dx, n.dz);
    const inView = h.ahead > 0.94 && n.distance < 40;
    loot = (
      <>
        {!inView && <div className="chest-ring"><div className="chest-arrow" style={{ transform: `rotate(${h.deg}deg)` }}><i /></div></div>}
        <div className="chest-label"><img src={chest.state === 'unlocked' ? CHEST_ICONS.closed : CHEST_ICONS.open} alt="" />{chest.state === 'unlocked' ? 'Treasure chest' : 'Open chest'} · {Math.round(n.distance)} m</div>
      </>
    );
  } else if (chest?.drop) {
    // the stray reef drop: a chest item lying on the sand, pointed at like a berry but in the chest's gold
    const n = chest.drop;
    const h = headingOf(n.dx, n.dz);
    const inView = h.ahead > 0.94 && n.distance < 40;
    loot = (
      <>
        {!inView && <div className="chest-ring"><div className="chest-arrow" style={{ transform: `rotate(${h.deg}deg)` }}><i /></div></div>}
        <div className="chest-label"><img src={LOOT[n.id].icon} alt="" />{LOOT[n.id].name} · {Math.round(n.distance)} m</div>
      </>
    );
  }
  const dwell = dwelling && chest ? (
    <div className="dwell-ring" style={{ background: `conic-gradient(var(--gold) ${chest.dwell01 * 360}deg, rgba(255,255,255,.14) 0deg)` }} aria-label="Opening the chest">
      <span>{Math.ceil((1 - chest.dwell01) * CHEST.DWELL_SECONDS)}</span>
    </div>
  ) : null;
  return <>{target}{pick}{loot}{dwell}</>;
}

function BossIntro() {
  const intro = useStore((s) => s.hud.bossIntro);
  if (!intro) return null;
  const anyShiny = intro.bosses.some((b) => b.shiny);
  return (
    <div className="overlay boss-intro" style={{ zIndex: 45 }}>
      <Panel className={`panel strong center boss-intro-panel ${intro.bosses.length > 1 ? 'duo' : ''}`} style={{ borderColor: anyShiny ? 'rgba(255,209,102,.6)' : 'rgba(244,63,94,.45)' }}>
        <div className="boss-intro-sprites">
          {intro.bosses.map((b) => <SpriteImg key={b.speciesId} id={b.speciesId} shiny={b.shiny} size={intro.bosses.length > 1 ? 96 : 128} className={b.shiny ? 'shiny-glow' : ''} />)}
        </div>
        {anyShiny && <div className="shiny-banner"><Ic icon={Shiny} size={14} /> SHINY <Ic icon={Shiny} size={14} /></div>}
        <div className="eyebrow boss-intro-eyebrow" style={{ color: intro.final ? 'var(--gold)' : 'var(--red)' }}>{intro.final ? 'Final Boss Encounter' : 'Boss Encounter'}</div>
        <h2 className="title boss-intro-title">{intro.bosses.map((b) => (b.shiny ? `Shiny ${SPECIES[b.speciesId].name}` : SPECIES[b.speciesId].name)).join(' & ')}</h2>
        <p className="subtitle boss-intro-text">{intro.text}</p>
        <p className="muted small boss-intro-tip">{anyShiny ? 'A shiny ruler — three times the power, three times the glory. Defeat it and its shiny form joins your collection forever.' : 'They hit hard and charge without mercy. Keep moving, command your companions, and swap reserves when they fall.'}</p>
        <button className="btn primary big block" ref={focusNoScroll} onClick={() => { Audio.uiConfirm(); session.startBossBattle(); requestPointerLock(); }}><Ic icon={Swords} size={16} /> I'm ready — battle!</button>
      </Panel>
    </div>
  );
}

function BossBar() {
  const boss = useStore((s) => s.hud.bossBar);
  if (!boss) return null;
  return (
    <div className="boss-bar glass strong">
      <div className="row between"><span className="bn"><Ic icon={Swords} size={13} /> {boss.name}</span><span className="mono small muted">{boss.hp} / {boss.maxHp}</span></div>
      <HpBar className="bhp" hp={boss.hp} maxHp={boss.maxHp} def={boss.def} spDef={boss.spDef} fill="boss" />
      <div className="barmor"><span className="d">Def {Math.round(boss.def * 100)}%</span><span className="s">Sp. Def {Math.round(boss.spDef * 100)}%</span></div>
    </div>
  );
}

/** ONE health bar with the armour inside it (COMBAT.ARMOR, USER RULING 2026-12-21: no separate strips): the Defense band runs along
 *  the top edge (steel), the Sp. Def band along the bottom (violet), the HP fill between them — each band drains as that side is
 *  hit. `fill` 'boss' keeps the boss bar's red gradient (styled by its class). */
export function HpBar({ hp, maxHp, def, spDef, className = 'q-hp', fill = 'hp' }: { hp: number; maxHp: number; def: number; spDef: number; className?: string; fill?: 'hp' | 'boss' }) {
  const f = Math.max(0, Math.min(1, maxHp > 0 ? hp / maxHp : 0));
  const hpColor = fill === 'boss' ? undefined : f > 0.5 ? 'var(--green)' : f > 0.25 ? 'var(--gold)' : 'var(--red)';
  return (
    <span className={`${className} hpbar`} title={`HP ${Math.round(f * 100)}% · Defense ${Math.round(def * 100)}% · Sp. Def ${Math.round(spDef * 100)}%`}>
      <i className="ad" style={{ width: `${def * 100}%` }} />
      <i className="hp" style={{ width: `${f * 100}%`, background: hpColor }} />
      <i className="as" style={{ width: `${spDef * 100}%` }} />
    </span>
  );
}

/** Over the shoulder / through the trainer's eyes (V): the one control for it on a phone, a reminder of the key on desktop. */
function ViewButton({ isTouch }: { isTouch: boolean }) {
  const view = useStore((s) => s.save.settings.view);
  const setSettings = useStore((s) => s.setSettings);
  const riding = useStore((s) => s.hud.riding);
  if (riding) return null; // on a bird's back the view is always the rider's own
  return (
    <button className={`icon-btn interactive ${view === 'third' ? 'on' : ''}`} title={view === 'third' ? 'Third-person view · V for first-person' : 'First-person view · V for third-person'} aria-pressed={view === 'third'}
      onClick={() => setSettings({ view: view === 'third' ? 'first' : 'third' })}>
      <Ic icon={User} size={16} />{!isTouch && <span className="kbd key-badge">V</span>}
    </button>
  );
}

function StatusChips() {
  // one selector per SHOWN value (performance pass, 2026-12-24): this used to read the whole hud object, so every
  // push from the engine — several a second, each frame in a boss fight — re-rendered it, changed or not
  const zoneLabel = useStore((s) => s.hud.zoneLabel);
  const depthShown = useStore((s) => (s.hud.depth < 1 ? -1 : Math.round(s.hud.depth)));   // −1 = at the surface
  const predatorAlert = useStore((s) => s.hud.predatorAlert);
  const huntingSpecies = useStore((s) => s.hud.huntingSpecies);
  const lureSeconds = useStore((s) => Math.ceil(s.hud.lureRemaining));
  const riding = useStore((s) => s.hud.riding);
  const rideOffered = useStore((s) => s.hud.rideAvail && s.hud.depth < 1.2);
  const timeLabel = useStore((s) => s.hud.timeLabel);
  const hud = { zoneLabel, predatorAlert, huntingSpecies, riding };
  const isTouch = useStore((s) => s.isTouch);
  const overlay = useStore((s) => s.setOverlay);
  return (
    <div className="hud-top-right">
      <div className="row" style={{ gap: 8 }}>
        <span className="chip mono"><span>{timeLabel === 'Night' ? <Ic icon={Moon} size={13} /> : timeLabel === 'Evening' || timeLabel === 'Dawn' ? <Ic icon={Sunset} size={13} /> : <Ic icon={Sun} size={13} />}</span><span>{!isTouch && <><b>{timeLabel}</b> · {hud.zoneLabel} · </>}{depthShown < 0 ? 'Surface' : `${depthShown} m`}</span></span>
        <FullscreenButton variant="icon" className="interactive" hint={isTouch ? undefined : 'F'} />
        <ViewButton isTouch={isTouch} />
        <button className="icon-btn interactive" title="Pause (Esc · P)" onClick={() => { session.pause(); overlay('pause'); document.exitPointerLock?.(); }}><Ic icon={Pause} size={16} />{!isTouch && <span className="kbd key-badge">Esc</span>}</button>
      </div>
      <ItemPouch />
      {hud.predatorAlert && hud.huntingSpecies && <span className="chip alert"><Ic icon={AlertTriangle} size={13} /> <SpriteImg id={hud.huntingSpecies} size={22} /> {isTouch ? SPECIES[hud.huntingSpecies].name : `${SPECIES[hud.huntingSpecies].name} is hunting nearby`}</span>}
      {lureSeconds > 0 && <span className="chip lure-active"><Ic icon={Sparkles} size={13} /> {isTouch ? '' : 'Lure active · '}{lureSeconds}s</span>}
      {(hud.riding || rideOffered) && (
        <button className="chip ride-chip interactive" onClick={() => { Audio.uiClick(); session.toggleRide(); }}>
          {hud.riding
            ? <><SpriteImg id={hud.riding} size={22} /> Riding <b>{SPECIES[hud.riding].name}</b>{!isTouch && <span className="kbd">B</span>}</>
            : <>🕊 Ride a Sky Legendary{!isTouch && <span className="kbd">B</span>}</>}
        </button>
      )}
      <RideStable isTouch={isTouch} />
      <RestoreBanner />
      <CatchCard />
      <Toasts />
    </div>
  );
}

function RestoreBanner() {
  // dive-time seconds, ticked by the session only while playing — a pause or a hidden tab freezes the count
  const left = useStore((s) => s.hud.restockLeft);
  const boosted = useStore((s) => !!s.hud.chest?.restockBoosted);
  if (left === null) return null;
  const s = Math.ceil(left);
  return <Panel className="restore-banner strong"><div className="eyebrow">Restocking Poké Balls{boosted && <span className="boost">−{CHEST.TIMER_CUT} s</span>}</div><b>{Math.floor(s / 60)}:{(s % 60).toString().padStart(2, '0')}</b><div className="muted small">Counts down while you dive</div></Panel>;
}

/**
 * "How to Play" — the pre-dive guide (2026-12-16, USER FEEDBACK: the old Controls card read like a
 * cheat sheet; first-timers should learn the game in plain words). Seven short cards, every hotkey
 * shown as the same key chip the HUD uses; touch devices get the same cards with their own gestures.
 * The pause menu opens the same guide from its "How to Play" button (HowToPlayOverlay); the old key legend and its
 * "Veteran shortcuts" drawer are gone (USER FEEDBACK 2026-12-23).
 */
export function HowToPlay({ isTouch }: { isTouch: boolean }) {
  // the info cards (USER 2026-12-24): each of the two item cards closes on a tip line that teaches hold-for-info
  const Tip = ({ children }: { children: React.ReactNode }) => <span className="htp-tip"><Ic icon={Info} size={13} /><span>{children}</span></span>;
  const K = ({ k }: { k: string }) => <span className="kbd">{k}</span>;
  const Keys = ({ ks, sep = '' }: { ks: readonly string[]; sep?: string }) => (
    <span className="htp-keys">{ks.map((k, i) => <span key={k}>{i > 0 && sep && <span className="dim"> {sep} </span>}<K k={k} /></span>)}</span>
  );
  const Step = ({ icon, title, badge, wide, children }: { icon: React.ComponentProps<typeof Ic>['icon']; title: string; badge?: React.ReactNode; wide?: boolean; children: React.ReactNode }) => (
    <div className={`htp-step${wide ? ' wide' : ''}`}>
      <div className="htp-ic"><Ic icon={icon} size={18} /></div>
      <div className="htp-body"><h4>{title}{badge}</h4>{children}</div>
    </div>
  );
  // the real in-game art beside the words (USER FEEDBACK 2026-12-16): balls, berries, the chest and its loot
  const Img = ({ src, name, lg }: { src: string; name: string; lg?: boolean }) => <img className={`htp-img${lg ? ' lg' : ''}`} src={src} alt={name} title={name} draggable={false} />;
  const Ball = ({ id }: { id: (typeof BALL_ORDER)[number] }) => <span className="htp-ball"><PokeballIcon ball={id} size={15} />{BALLS[id].short}</span>;
  // the guide's names for the loot (the user's wording; the HUD calls the laser "Catch Laser")
  const LOOT_WORDS: Record<(typeof LOOT_ORDER)[number], string> = { ballGun: 'Ball Launcher', laserGun: 'Laser Gun', timer: 'Restock Timer', blueHeart: 'Blue Heart' };
  const Loot = ({ id }: { id: (typeof LOOT_ORDER)[number] }) => <b className="htp-item"><Img src={LOOT[id].icon} name={LOOT_WORDS[id]} />{LOOT_WORDS[id]}</b>;
  const balls = BALL_ORDER.map((b, i) => <span key={b}>{i > 0 && <span className="dim"> · </span>}<Ball id={b} /></span>);
  return (
    <div className="htp">
      <p className="htp-intro">Welcome to <Wordmark className="logo-inline" />, where Pokémon live wild and free in their surroundings! Catch them, build your team and defeat the <b>Boss Overlords</b>.</p>

      <Step icon={Waves} title="Swim">
        {isTouch
          ? <>Swim with the <b>left joystick</b>. Drag the screen to change direction.</>
          : <>Swim with <Keys ks={['↑', '↓', '←', '→']} /> or <Keys ks={['W', 'A', 'S', 'D']} />. You swim where your mouse pointer points.</>}
      </Step>

      <Step icon={Crosshair} title="Throw">
        {isTouch
          ? <>Aim and throw from the <b>Poké Ball circle</b> on the right. Tap the <b>Poké Ball button beside it</b> to switch between {balls}, otherwise they pick themselves.</>
          : <>Throw a Poké Ball with <b>Left click</b>. Pick {balls} with <Keys ks={['1', '2', '3', '4']} />, otherwise they pick themselves.</>}
      </Step>

      <Step icon={Pause} title="Pause">
        {isTouch
          ? <>Tap <b>⏸</b> at the top right to pause the game and save your progress.</>
          : <>Press <Keys ks={['Esc', 'P']} sep="/" /> to pause the game and save your progress.</>}
      </Step>

      <Step icon={Heart} title="Berries" badge={<span className="htp-strip">{Object.values(BERRIES).map((b) => <Img key={b.id} src={b.icon} name={b.name} />)}</span>}>
        Every level washes <b>HP</b>, <b>Speed</b> and <b>Catching</b> berries onto the sea floor. Swim over them to pick them up{isTouch
          ? <>, then tap a berry to eat it when its moment comes.</>
          : <>, then eat one with <Keys ks={['R', 'T', 'Y', 'U', 'I']} /> when its moment comes.</>}
        <Tip>{isTouch
          ? <>Open <b>Berries and Held Items</b> at the top right. <b>Tap and hold</b> a berry to read what it does. A quick tap eats it.</>
          : <><b>Hold its key</b> or hover it for its info. A quick press eats it.</>}</Tip>
      </Step>

      <Step icon={Gem} title="Treasure chest" badge={<Img src={CHEST_ICONS.closed} name="Treasure Chest" lg />} wide>
        A <b>Treasure Chest</b> sits at the centre of the reef, guarded by a <b>Shiny Feraligatr</b> and a <b>Shiny Blastoise</b>. Catch them with Poké Balls, then stand on the chest for <b>{CHEST.DWELL_SECONDS} seconds</b> to open it. The chest is dear to the nearby reef Pokémon, so they attack you until you leave the area. Be wary of them.
      </Step>

      <Step icon={Zap} title="Chest loot">
        The open chest gives you held items: <Loot id="ballGun" />, <Loot id="laserGun" />, <Loot id="timer" /> and <Loot id="blueHeart" />. {isTouch
          ? <>Tap one to use it wisely.</>
          : <>Use them wisely with <Keys ks={['G', 'H', 'J', 'K']} />.</>}
        <Tip>{isTouch
          ? <>They sit under <b>Berries and Held Items</b> too. <b>Tap and hold</b> one to read what it does. A quick tap uses it.</>
          : <><b>Hold its key</b> or hover it for its info. A quick press uses it.</>}</Tip>
      </Step>

      <Step icon={Compass} title="Mission & collection">
        {isTouch
          ? <>The <b>mission panel</b> shows what this level asks of you. Your <b>Pokémon collection</b> waits in the pause menu.</>
          : <>Press <Keys ks={['Tab', 'M']} sep="/" /> to see the mission details for this level. Press <K k="C" /> to check your Pokémon collection.</>}
      </Step>
    </div>
  );
}

function PauseOverlay({ onQuit }: { onQuit: () => void }) {
  const setOverlay = useStore((s) => s.setOverlay);
  const resume = () => { setOverlay('none'); session.resume(); requestPointerLock(); };
  return (
    <div className="overlay">
      <Panel className="panel strong">
        <div className="eyebrow">Paused</div>
        <h2 className="title" style={{ fontSize: 30, margin: '4px 0 14px' }}>{session.level.title}</h2>
        <div className="menu-list">
          <button className="btn primary big block" onClick={resume}><Ic icon={Play} size={16} /> Resume</button>
          <div className="row" style={{ gap: 10 }}>
            <button className="btn ghost block" onClick={() => setOverlay('collection')}><Ic icon={BookOpen} size={15} /> Collection</button>
            <button className="btn ghost block" onClick={() => setOverlay('settings')}><Ic icon={Settings} size={15} /> Settings</button>
          </div>
          <button className="btn ghost block" onClick={() => { Audio.uiClick(); setOverlay('howto'); }}><Ic icon={Gamepad2} size={15} /> How to Play</button>
          <FullscreenButton variant="block" />
          <button className="btn ghost block" onClick={onQuit}>Quit to menu · progress is saved</button>
        </div>
      </Panel>
    </div>
  );
}

/** "How to Play" from the pause menu (USER FEEDBACK 2026-12-23): the same guide a first dive opens with, and a Back
 *  button (or Esc / Backspace) to the pause menu. The dive stays paused underneath. */
function HowToPlayOverlay() {
  const setOverlay = useStore((s) => s.setOverlay);
  const isTouch = useStore((s) => s.isTouch);
  const back = () => { Audio.uiClick(); setOverlay('pause'); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.code === 'Escape' || e.code === 'Backspace') { e.preventDefault(); e.stopPropagation(); setOverlay('pause'); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [setOverlay]);
  return (
    <div className="overlay controls-prompt">
      <Panel className="panel strong">
        <div className="eyebrow">Paused</div>
        <h2 className="title" style={{ fontSize: 28, margin: '4px 0 12px' }}>How to Play</h2>
        <HowToPlay isTouch={isTouch} />
        <button className="btn ghost big block" style={{ marginTop: 14 }} onClick={back} ref={focusNoScroll}><Ic icon={ArrowLeft} size={16} /> Back {!isTouch && <span className="kbd">Esc</span>}</button>
      </Panel>
    </div>
  );
}

export function HUD({ onQuit }: { onQuit: () => void }) {
  const overlay = useStore((s) => s.overlay);
  const setOverlay = useStore((s) => s.setOverlay);
  const isTouch = useStore((s) => s.isTouch);
  const hint = useStore((s) => s.hud.hint);
  const lureOn = useStore((s) => s.hud.lureRemaining > 0);
  const paused = useStore((s) => s.paused);
  const restocking = useStore((s) => s.hud.restockLeft !== null);
  const small = () => window.innerWidth < 760 || window.innerHeight < 560;
  const [compact, setCompact] = useState(() => isTouch || small());
  useEffect(() => { const f = () => setCompact(isTouch || small()); f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, [isTouch]);
  const missionExpanded = overlay === 'mission';
  const berriesHud = useStore((s) => s.hud.berries);
  const berryBar = !!berriesHud && !isTouch; // the bar's height lifts the swap prompt (--berry-h); touch devices have no bar down there

  return (
    <>
      <div className={`hud ${isTouch ? 'touch' : ''} ${restocking ? 'restocking' : ''} ${berryBar ? 'berries' : ''}`}>
        <div className="hud-top-left">
          {!missionExpanded && <MissionPanel compact={compact} onToggle={() => setOverlay('mission')} />}
          <Lifelines />
        </div>
        <StatusChips />
        <TutorialBanner />
        <BossBar />
        {!paused && <div className={`crosshair ${lureOn ? 'lure' : ''}`} />}
        {!paused && <TargetPointer />}
        <div className="hud-bottom">
          <div className="hud-bottom-col"><BallCatchControls /></div>
          <WeaponPanel />
        </div>
        <PlayerVitals />
        <PartyBar />
        <SwapPrompt />
        {hint && !isTouch && <div className="hud-hint"><Ic icon={Sparkles} size={13} /> {hint}</div>}
        {hint && isTouch && <div className="hud-hint touch-hint"><Ic icon={Sparkles} size={13} /> {hint}</div>}
      </div>
      {missionExpanded && (
        <div className="overlay" onClick={() => { setOverlay('none'); if (!isTouch && session.phase === 'paused') { session.resume(); requestPointerLock(); } }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 'min(100%, 520px)' }}>
            <MissionPanel compact={false} onToggle={() => setOverlay('none')} />
            <p className="center muted small" style={{ marginTop: 10 }}>{isTouch ? 'Tap anywhere outside to close' : 'Click anywhere to return'}</p>
          </div>
        </div>
      )}
      <BossIntro />
      <RecoveryOverlay />
      {overlay === 'pause' && <PauseOverlay onQuit={onQuit} />}
      {overlay === 'howto' && <HowToPlayOverlay />}
      {overlay === 'collection' && <div className="overlay"><CollectionView embedded onClose={() => { setOverlay('pause'); }} /></div>}
      {overlay === 'settings' && <div className="overlay"><div style={{ width: 'min(100%, 600px)' }}><SettingsView embedded onClose={() => setOverlay('pause')} /></div></div>}
    </>
  );
}

/**
 * Phones play PokeWorld in landscape: in-game portrait shows a full-screen rotate prompt
 * (animated tilting phone) and holds the simulation. Rotating back resumes on its own —
 * unless the pause menu was already open, which stays the player's pause. Tablets
 * (shortest side >= 768px) are exempt; menus are portrait-friendly everywhere.
 */
export function RotateGate() {
  const isTouch = useStore((s) => s.isTouch);
  const [portrait, setPortrait] = useState(false);
  const wePaused = useRef(false);
  useEffect(() => {
    if (!isTouch) return;
    const check = () => setPortrait(Math.min(window.innerWidth, window.innerHeight) < 768 && window.innerHeight > window.innerWidth);
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    // some browsers settle innerWidth/innerHeight late during rotation — the media query is the truth
    const mq = window.matchMedia('(orientation: portrait)');
    mq.addEventListener?.('change', check);
    return () => { window.removeEventListener('resize', check); window.removeEventListener('orientationchange', check); mq.removeEventListener?.('change', check); };
  }, [isTouch]);
  useEffect(() => {
    if (portrait && session.phase === 'playing') { session.pause(); wePaused.current = true; }
    else if (!portrait && wePaused.current) {
      wePaused.current = false;
      if (session.phase === 'paused' && useStore.getState().overlay === 'none') session.resume();
    }
  }, [portrait]);
  if (!isTouch || !portrait) return null;
  return (
    <div className="rotate-gate">
      <div>
        <div className="phone"><Ic icon={Smartphone} size={72} color="var(--aqua)" /></div>
        <h2>Please rotate your phone.</h2>
        <p>PokeWorld is played in landscape mode.</p>
      </div>
    </div>
  );
}

export function ControlsPrompt({ onDive, isTouch }: { onDive: () => void; isTouch: boolean }) {
  const seen = useStore((s) => s.save.settings.controlsSeen);
  const setSettings = useStore((s) => s.setSettings);
  const dive = () => { Audio.init(); if (!seen) setSettings({ controlsSeen: true }); onDive(); };
  // Returning players dive straight in: the "Enter Reef" click on the brief was the user
  // gesture (Audio unlocked there, and its activation window still covers the pointer-lock
  // request this triggers). If a browser refuses the lock, the first click on the reef
  // acquires it — the standard recapture path players already know from pausing.
  useEffect(() => { if (seen) onDive(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (seen) return;
    const onKey = (e: KeyboardEvent) => { if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); dive(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDive, seen, isTouch]); // eslint-disable-line react-hooks/exhaustive-deps
  if (seen) return null;
  return (
    <div className="overlay controls-prompt" style={{ zIndex: 30 }}>
      <Panel className="panel strong">
        <div className="eyebrow">Before you dive</div>
        <h2 className="title" style={{ fontSize: 28, margin: '4px 0 12px' }}>How to Play</h2>
        <HowToPlay isTouch={isTouch} />
        <p className="muted small" style={{ margin: '10px 0 12px' }}>{isTouch ? 'Balls pick themselves for whatever you aim at. Catch the Pokémon your mission asks for — and watch out for predators.' : 'Your mouse will be captured while you play; press Esc to pause at any time.'}</p>
        <button className="btn primary big block" onClick={() => { Audio.uiConfirm(); dive(); }} ref={focusNoScroll}><Ic icon={Play} size={16} /> Dive in {!isTouch && <span className="kbd">Enter</span>}</button>
      </Panel>
    </div>
  );
}
