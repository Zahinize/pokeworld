/**
 * The Move Dojo (DEV, via #arena): pick any rostered Pokémon, it swims at your side in
 * companion mode, and an immortal Dondozo dummy holds still 14m ahead. Sky Pokémon are on
 * the roster too: pick one and the stage rises to the waterline — the bird hovers over the
 * swell beside you and the dummy surfaces to take its moves. The bosses are rostered as
 * well (their true kits, at companion scale), so a boss move can be rebuilt and reviewed here. Left click (or
 * the move buttons) casts move 1 at the dummy, right click casts move 2 — a guaranteed
 * target, zero stakes — so every move's design, animation and feel can be reviewed fast.
 * Target: me parks the companion across the stage and has it shoot at YOU (your HP never
 * drops here), so a ranged move's bolt can be dodged and its speed and line judged first-hand.
 * Knock out fells the companion on the spot to review its FAINT choreography (personality.ts); it is re-fielded once the
 * body is gone.
 */
import { useEffect, useMemo, useState } from 'react';
import { armorShown } from '@/engine/sim/combat';
import { HpBar } from '../hud/HUD';
import { session } from '@/engine/GameSession';
import { useStore } from '@/state/store';
import { SPECIES_LIST } from '@/data/species';
import { SPECIES_MOVES, getMove, TYPE_COLORS } from '@/data/moves';
import { BOSS_TUNING } from '@/data/combatConfig';
import { Ic, LogOut, Target, Skull } from '../components/icons';
import { SpriteImg, TypeIcon } from '../components/common';

export function ArenaScreen({ onExit }: { onExit: () => void }) {
  const party = useStore((s) => s.hud.party);
  const [species, setSpecies] = useState('corsola');
  const [atMe, setAtMe] = useState(session.arenaTarget === 'me');
  const [bossFrac, setBossFrac] = useState(1);
  const [bossArmor, setBossArmor] = useState({ def: 1, spDef: 1 });
  const roster = useMemo(
    () => SPECIES_LIST.filter((sp) => SPECIES_MOVES[sp.id] && !sp.trial).sort((a, b) => a.name.localeCompare(b.name)),
    [],
  );
  const reef = roster.filter((sp) => !sp.skyOnly && !sp.bossOnly), sky = roster.filter((sp) => sp.skyOnly), bosses = roster.filter((sp) => sp.bossOnly || BOSS_TUNING[sp.id]); // every boss, Basculegion included (it is a reef wild too)
  // dummy HP readout (and proof hits land) at a gentle poll
  useEffect(() => {
    const t = setInterval(() => {
      const boss = session.eco?.byId.get(session.arenaBossId);
      if (boss) { setBossFrac(boss.hp / boss.maxHp); setBossArmor({ def: armorShown(boss.armor.def), spDef: armorShown(boss.armor.spDef) }); }
    }, 150);
    return () => clearInterval(t);
  }, []);
  const active = party.active[0];
  // the session is the truth: buttons and dropdown always reflect the FIELDED Pokémon
  const fielded = active?.speciesId ?? species;
  const kit = SPECIES_MOVES[fielded] ?? [];

  return (
    <div className="arena-hud">
      <div className="arena-top glass interactive">
        <span className="eyebrow" style={{ marginRight: 4 }}>Move dojo</span>
        <SpriteImg id={fielded} size={34} />
        <select
          value={fielded}
          onChange={(e) => { setSpecies(e.target.value); session.arenaSelect(e.target.value); }}
          aria-label="Test Pokémon"
        >
          <optgroup label="Reef">{reef.map((sp) => <option key={sp.id} value={sp.id}>{sp.name}</option>)}</optgroup>
          <optgroup label="Sky">{sky.map((sp) => <option key={sp.id} value={sp.id}>{sp.name}</option>)}</optgroup>
          <optgroup label="Bosses">{bosses.map((sp) => <option key={sp.id} value={sp.id}>{sp.name}</option>)}</optgroup>
        </select>
        <button className="btn ghost" style={{ minHeight: 32 }} onClick={() => session.arenaResetBoss()}><Ic icon={Target} size={14} /> Reset dummy</button>
        <button className="btn ghost" style={{ minHeight: 32 }} title="Knock the companion out to review its faint — it swims back in once the body is gone" onClick={() => session.arenaKnockOut()}><Ic icon={Skull} size={14} /> Knock out</button>
        <button className={`btn ${atMe ? 'primary' : 'ghost'}`} style={{ minHeight: 32 }} title="Who the companion shoots at: the dummy, or you (from 10 m, no damage) — dodge its bolts here"
          onClick={() => { const v = session.arenaTarget === 'me' ? 'dummy' : 'me'; session.arenaTarget = v; setAtMe(v === 'me'); }}>
          Target: {atMe ? 'me' : 'dummy'}
        </button>
        <button className="btn ghost" style={{ minHeight: 32 }} onClick={onExit}><Ic icon={LogOut} size={14} /> Exit</button>
      </div>

      <div className="arena-boss glass">
        <SpriteImg id="dondozo" size={30} />
        <HpBar className="bar" hp={bossFrac} maxHp={1} def={bossArmor.def} spDef={bossArmor.spDef} fill="boss" />
        <b className="mono">{Math.round(bossFrac * 100)}%</b>
      </div>

      <div className="arena-moves interactive">
        {kit.map((mid, i) => {
          const mv = getMove(mid);
          const cd = active?.cd[i] ?? 0;
          return (
            <button key={mid} className="glass arena-move typed" disabled={cd > 0}
              onClick={() => session.arenaCast(i as 0 | 1)}
              style={{ '--tc': TYPE_COLORS[mv.type] } as React.CSSProperties}>
              <TypeIcon type={mv.type} size={17} />
              <span>{mv.name}</span>
              {cd > 0 ? <b className="mono dim">{cd.toFixed(1)}s</b> : <b className="mono" style={{ color: mv.color }}>{i === 0 ? 'L-click' : 'R-click'}</b>}
            </button>
          );
        })}
      </div>

      <div className="crosshair" />
      <div className="arena-hint">{atMe
        ? <>Left click · move 1 &nbsp; Right click · move 2 — the companion shoots at YOU from 10 m; swim to dodge, your HP never drops</>
        : <>Left click · move 1 &nbsp; Right click · move 2 &nbsp; WASD swims — the dummy never dies, never fights back</>}</div>
    </div>
  );
}
