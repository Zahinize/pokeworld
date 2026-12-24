/**
 * Species personality — pass 1: cast flourishes.
 *
 * Each entry choreographs a species' move wind-up so casts read as THAT Pokémon, not a
 * generic rear-back. All flourishes are driven through existing per-instance sprite levers
 * (sheet front/back, mirror flip, in-plane tilt, scale) — no new art, no new shader work.
 *
 *  - dance:   the dragon dance — an accelerating rising orbit around its own anchor, banking
 *    into the turn with power visibly building as glow, landing home exactly at release.
 *    Continuous motion only (like twirl, the benchmark): no sheet swaps, nothing pops.
 *  - coil:    rolls the body into a C and compresses, then springs on release (seahorses, eels).
 *  - pump:    two sharp bell-pulses of scale, jellyfish charging a jet.
 *  - shiver:  a tense high-frequency tremble layered over the normal rear-back (the ice crew).
 *  - twirl:   continuous accelerating in-plane rotation — Starmie literally spins to attack.
 *  - quiver:  a tremble that grows through the wind-up over a crouch — the piranha tensing before the snap.
 *  - crouch:  sinks and compresses while power gathers as glow — the ninja frog setting its feet.
 *
 * Pass 2 (2026-12-17, USER FEEDBACK: the Showdown GIFs have no individual personality): STRIKE choreographs
 * the RELEASE after the wind-up and FAINT the knock-out, per species, with the same levers (tilt, scale,
 * offset, alpha, flash, a grey ramp) — never a sheet swap. Species without an entry keep the generic whip
 * and the plain sink-and-fade.
 */
export type CastFlourishKind = 'dance' | 'coil' | 'pump' | 'shiver' | 'twirl' | 'quiver' | 'crouch';

export interface CastFlourish {
  kind: CastFlourishKind;
  /** Only these moves get the flourish (ids); absent = every cast. */
  moves?: string[];
  /** Big casts (damage moves, power ≥ 100) stretch their wind-up to at least this, so the
   *  signature flourish has room to read — e.g. Gyarados revolves TWICE before Hydro Pump. */
  signatureWindup?: number;
}

/** Seconds per dance orbit: signature wind-ups fit whole loops so the orbit lands home at release. */
export const DANCE_PERIOD = 0.5;

export const CAST_FLOURISH: Record<string, CastFlourish> = {
  // the showpiece: two rising, quickening loops of the dragon dance before the big blast
  gyarados: { kind: 'dance', signatureWindup: 1.0 },
  basculegion: { kind: 'dance' },

  // serpents and seahorses wind into a coil and spring
  kingdra: { kind: 'coil' },
  seadra: { kind: 'coil' },
  horsea: { kind: 'coil' },
  huntail: { kind: 'coil' },
  gorebyss: { kind: 'coil' },

  // jellyfish pump their bells to pressurize the shot
  tentacruel: { kind: 'pump' },
  tentacool: { kind: 'pump' },
  jellicent: { kind: 'pump' },
  frillish: { kind: 'pump' },

  // the ice crew trembles with gathered cold
  walrein: { kind: 'shiver' },
  dewgong: { kind: 'shiver' },
  spheal: { kind: 'shiver' },
  lapras: { kind: 'shiver' },
  cloyster: { kind: 'shiver' },

  // the living gyroscope
  starmie: { kind: 'twirl' },
  // the little star spins for both of its moves; Poliwrath winds up its Hydro Pump with the same spin, stretched so
  // the turns read before the blast (USER RULING 2026-12-02)
  staryu: { kind: 'twirl' },
  poliwrath: { kind: 'twirl', moves: ['hydroPump'], signatureWindup: 0.8 },

  // pass 2: the piranha tenses, the ninja frog crouches
  carvanha: { kind: 'quiver' },
  greninja: { kind: 'crouch' },
};

/** The release, from castAt for STRIKE_SECONDS[kind] — replaces the generic forward whip.
 *  - spring: the coil lets go — the body whips forward past level, stretches, recoils, and settles in a damped sway.
 *  - snap:   two and a half quick jaw chomps (nose down / up) with a fang glint, riding the sim's melee lunge.
 *  - flip:   a full forward somersault on a hop, landing in a squash — the ninja's kick. */
export type StrikeKind = 'spring' | 'snap' | 'flip';
export const STRIKE: Record<string, StrikeKind> = {
  kingdra: 'spring', seadra: 'spring', horsea: 'spring',
  carvanha: 'snap', sharpedo: 'snap',
  // greninja: its cast is the drawn Shoot clip (CAST_CLIP 'strike', 2026-12-18) — the flip is retired
};
export const STRIKE_SECONDS: Record<StrikeKind, number> = { spring: 0.6, snap: 0.42, flip: 0.5 };
/** Drawn CLIPS (2026-12-17 trial after BR0DE0's parts-rig method; split in two 2026-12-18):
 *  - IDLE_CLIP: the species' BEHAVIOUR clip under /sprites/pokemon/idle/<dex>.gif, cut from one frame of its own idle
 *    GIF by scripts/partsRig.mjs (rig in art/rigs/) — Carvanha's and Sharpedo's bite, Kingdra's curious peek, Seadra's
 *    glare (a slow head-lower with blood-red eyes; USER REQUEST 2026-12-18/19), Seaking's horn toss (the nose dips
 *    then throws up with the dorsal fin flared, the pectoral beating and the tail fan sweeping against it, eyes
 *    closed proudly at the top; USER REQUEST 2026-12-19), and the four from behaviour + real-world species (USER
 *    REQUEST 2026-12-19; the first cuts — a roar, an uppercut, a moan — were rejected and redesigned the same day):
 *    Gyarados's serpent surge (REMOVED 2026-12-20 by user ruling — the re-timed loop's speed-up did not read smooth on
 *    the shiny; its untouched Showdown loop plays again, the 'collapse' KO stays), Barraskewda's bite (posed over the LIVE Showdown loop — the propeller tail keeps
 *    spinning, the body rocking — the jaw opens wide to -24°, SNAPS shut past rest with a two-pixel lunge, opens again
 *    and snaps a second time, then eases back; one whole loop long), Poliwrath's glove slam (the lids lower over both
 *    eyes for the whole taunt; the gloves draw apart and up, slam together in two frames with the body jolting, part,
 *    and again; then the chest swells on the legs; the gloves traced pixel by pixel, both backfilled with the belly and
 *    flank behind their inner edges), Basculegion's serpent surge (its Showdown loop re-timed like Gyarados's — a slow
 *    gather, then 2.5× through the water for three whole loops, the sim moving it at IDLE_SURGE pace; USER FEEDBACK
 *    2026-12-19: the body must keep swimming, so the still-bodied charge rig was dropped). Every clip starts and ends
 *    on the loop's rest pose, and the renderer books it for the loop's next pass through that pose and resumes the
 *    loop from it (no pop; SHINY_REST_FRAME for shinies). It plays on the idle beat (IDLE_BITE_PERIOD) and on the hunt
 *    clock (HUNT_BITE_PERIOD). The two SIMPLE idles (USER SPECS 2026-12-19, after a day of over-built drafts was
 *    dropped; Dewgong's smile-and-surge and Drednaw's lunge were built too and then REMOVED — USER RULINGS 2026-12-19:
 *    Dewgong's ruined the beautiful original gif, Drednaw's never read well): Blastoise's pose (a settle and hop, both
 *    forearms curl up 35° with the rim and plastron backfilled behind them, then two quick pumps: a muzzle flash, jets
 *    as thick as the bores flaring wider and running out of the canvas, a one-pixel recoil each) and Feraligatr's bite
 *    (the head jerks up twice, then the jaw drops 28° on a mouth full of wide fangs, holds, snaps shut past rest with
 *    a lunge).
 *  - CAST_CLIP: what plays from castAt. 'idle' reuses the behaviour clip (the bite IS the strike; the procedural STRIKE
 *    keeps its lunge and glint). 'strike' is a drawn cast of its own under /sprites/pokemon/strike/<dex>.gif that
 *    replaces the procedural strike and the release tilt entirely — Greninja's Shoot (art/rigs/greninja-shoot.json:
 *    a drawn-back ready crouch, then the lean-and-throw with the arm swung over and thrust forward, after the PMD
 *    Sprite Collab Shoot choreography; USER REQUEST 2026-12-18). Kingdra's rigged Shoot was tried and dropped
 *    (USER FEEDBACK 2026-12-18: it read like the procedural spring, which stays).
 *  Shinies play the same clips cut from their shiny sheet ('shinyidle' / 'shinystrike', USER REQUEST 2026-12-18).
 */
/** IDLE_SURGE (2026-12-19): species whose behaviour clip is a SURGE — the sim moves them too. While the idle-beat clip
 *  plays, the renderer gives the entity a boost (e.boostT = the clip's length; Ecosystem runs spdMul × this — no bubble
 *  wake and no nose tilt, USER FEEDBACK 2026-12-19). Basculegion's serpent surge (the Showdown body wave re-timed: a slow
 *  gather, then 2.5× through the water) (USER DECISION 2026-12-19); Gyarados's was removed 2026-12-20 (USER RULING). */
export const IDLE_SURGE: Record<string, number> = { basculegion: 2.2 }; // Gyarados's surge REMOVED (USER RULING 2026-12-20: the shiny's speed-up did not look smooth — 'remove it completely')
/** SHINY_REST_FRAME (2026-12-19): the frame of a shiny's Showdown loop that matches the NORMAL loop's frame 0 — the rest
 *  pose every drawn clip starts and ends on (the shiny GIFs are separate rips, offset in their cycle; found by alpha-mask
 *  match). The renderer books a shiny's idle clip for the loop's pass through this frame and resumes the loop from it. */
export const SHINY_REST_FRAME: Record<string, number> = { sharpedo: 38, kingdra: 14, seadra: 12, seaking: 18, poliwrath: 18, greninja: 34, blastoise: 71, feraligatr: 34,
  wailord: 111, kyogre: 43, 'kyogre:primal': 18 }; // 'kyogre:primal': the shiny PRIMAL sheet against the Primal loop's frame 0 (the form is its own sprite)
export const IDLE_CLIP: Record<string, true> = { carvanha: true, sharpedo: true, kingdra: true, seadra: true, seaking: true,
  barraskewda: true, poliwrath: true, basculegion: true, blastoise: true, feraligatr: true, // gyarados removed 2026-12-20
  wailord: true, kyogre: true }; // the two giants' jaw bites (USER BRIEF 2026-12-24: intimidating, a nasty jaw bite) — see CHARGE_BITE
/** THE GIANTS' JAW BITES (2026-12-24; USER BRIEF: "Make their idle animation intimidating. Give them a nasty jaw bite").
 *  - Wailord's Maw (art/rigs/wailord-maw.json, cut from frame 0 — its loop moves one pixel): a glare, then the whole mouth
 *    opens like a cave along its 110 px lip (the upper body tips back 11°, the pleated jaw falls 5°, the whale rears 6 px:
 *    the game anchors a sprite's bottom row, so a big gape is made upward on a top-padded canvas), a dark maw with a saw of
 *    cream fangs on both jaws; held trembling; SNAPS shut past rest with a 3 px lunge; recoils. 1.8 s.
 *  - Kyogre's bite (art/rigs/kyogre-bite.json, LOOP MODE over its live loop at 30 ms so the fins keep beating; one loop,
 *    2.25 s): the eye goes white-hot, the white chin swings 15° off the red lip about the mouth corner behind the eye while
 *    the body rears 9 px — a blood-red mouth with fangs above and below; a shuddering hold; snap; open again; snap harder.
 *    The loop PITCHES the head 7–8 px, so the jaw's top edge is snapped to the lip's own colour on every frame (partsRig's
 *    "lip" option) instead of trusting a rigid polygon.
 *  - Primal Kyogre's bite (art/rigs/kyogre-primal-bite.json; USER DECISION: Primal gets its own cut): the same on the Primal
 *    sheet — a dark mouth whose fangs and lips glow gold. Its own variants ('primalidle' / 'primalshinyidle') under
 *    /sprites/pokemon/idle/primal/, chosen while e.primal.state is 'primal'.
 *  CHARGE_BITE (USER DECISION 2026-12-24: the bite also plays when they charge): for these species the clip also cuts in at
 *  once on a charge — Wailord as it lands from a breach (so the jaws are open through its charge at the team and snap on the
 *  way through) and again as a gulp charge starts; a boss of the usual charge CHARGE_BITE_LEAD s before its lunge launches.
 *  Never while Wailord runs for the surface, is in the air, in a Bounce or sounding, nor while a boss is its lair silhouette
 *  or reverting (PokemonLayer.pickClip). Picture only. */
export const CHARGE_BITE: ReadonlySet<string> = new Set(['wailord', 'kyogre']);
export const CHARGE_BITE_LEAD = 0.5;
export const CAST_CLIP: Record<string, 'idle' | 'strike'> = { carvanha: 'idle', sharpedo: 'idle', greninja: 'strike' };
/** The IDLE BITE (USER FEEDBACK 2026-12-18: make the bite part of their idle loop, every 5–6 s, so the trainer sees
 *  the behaviour right away): a species with an IDLE_CLIP plays it once every IDLE_BITE_PERIOD seconds whatever it is
 *  doing — the period and the offset come from the entity's own phase, so no two fish keep the same beat. The hunt
 *  clock (HUNT_BITE_PERIOD) is faster and takes over during a chase; the cast (castAt) always wins. */
export const IDLE_BITE_PERIOD: [number, number] = [5, 6];
/** States in which no idle bite plays: down, in a ball, or being caught. */
export const NO_IDLE_BITE: ReadonlySet<string> = new Set(['ko', 'faint', 'caught', 'captureAttempt', 'removed']);

/** The shiny golden halo pulse — OFF for every shiny, wild, sky and boss alike (USER RULING 2026-12-18, after a look
 *  trial: the shiny colours carry the form on their own; "Keep, no halo"). Flip to true to bring the halo back. */
export const SHINY_HALO_PULSE = false;
/** Species the Move dojo fields AS shinies, so their shiny look and shiny clips can be reviewed (2026-12-18). */
export const DOJO_SHINY: ReadonlySet<string> = new Set(['kingdra', 'carvanha', 'sharpedo', 'seadra', 'seaking', 'barraskewda', 'poliwrath', 'basculegion', 'blastoise', 'feraligatr', 'wailord', 'kyogre']);
/** The HUNT BITE (USER FEEDBACK 2026-12-18: show the bite while it chases its prey or the trainer): a species with an
 *  IDLE_CLIP snaps its jaws on a clock while it hunts — every HUNT_BITE_PERIOD seconds of the chase state, the clip
 *  once through, the idle loop between. The clock is the entity's time in its state, so every chase phase OPENS with
 *  a snap (the rush begins with a bite) and a shoal never snaps in unison. Rendering only; the sim is untouched. */
export const HUNT_BITE_PERIOD: Partial<Record<string, number>> = { approach: 1.6, circle: 1.4, rush: 0.8, retaliate: 1.1 };

/** The knock-out, from the KO until the body is gone (FAINT_SECONDS[kind]; others keep the generic 1.6 s sink).
 *  - keel:      rolls over sideways with a slowing wobble, greys out and sinks — a seahorse keeling over.
 *  - thrash:    a violent jitter that dies out, then it turns belly-up and goes still.
 *  - crumple:   knocked back onto its back, then it dissolves away — the ninja's exit.
 *  Seven more (USER REQUEST 2026-12-19: a special KO for every species with a drawn clip), the same levers:
 *  - float:     the goldfish: rolls belly-up with a wobble, then drifts UP against the sink, bobbing, and fades at the top.
 *  - collapse:  the serpent giant: rears a beat, topples nose-down like a felled tree, THUDS with a shudder, greys, sinks.
 *  - spiral:    the torpedo loses power: the nose drops, it corkscrews a full turn more, slowing, and sinks out.
 *  - stagger:   the boxer's count: sways on its feet, slowing, the knees buckle, and it falls flat on its back.
 *  - depart:    the ghost fish: the body stills and greys at once, lists, then the spirit rises, swells and flickers out.
 *  - topple:    the turtle: knocked over onto its shell, bounces, rocks on the shell's curve until it settles, sinks.
 *  - deathroll: the crocodile: one and a half violent rolls, slowing, to end belly-up; a last lash; greys, sinks.
 *  The two giants (USER REQUEST 2026-12-24: "Add the special KO animations for Wailord and Kyogre"), sized by the body's real
 *  size (the others cap their travel at a 2.5 m body):
 *  - whalefall: the Float Whale: a shudder through the whole body, a slow heavy roll onto its back, one last swell like a
 *               breath, then the long fall — it sinks straight down, shrinking into the dark as it fades.
 *  - trench:    the Sea Basin Pokémon goes back to the trench it sleeps in: thrown back by the blow, it rears and its light
 *               blazes one last time, gutters out in three flickers, then it tips nose-down and glides into the deep. */
export type FaintKind = 'keel' | 'thrash' | 'crumple' | 'float' | 'collapse' | 'spiral' | 'stagger' | 'depart' | 'topple' | 'deathroll' | 'whalefall' | 'trench';
export const FAINT: Record<string, FaintKind> = {
  kingdra: 'keel', seadra: 'keel', horsea: 'keel',
  carvanha: 'thrash', sharpedo: 'thrash',
  greninja: 'crumple',
  seaking: 'float', gyarados: 'collapse', barraskewda: 'spiral', poliwrath: 'stagger', basculegion: 'depart', blastoise: 'topple', feraligatr: 'deathroll',
  wailord: 'whalefall', kyogre: 'trench',
};
export const FAINT_SECONDS: Record<FaintKind, number> = { keel: 2.6, thrash: 2.2, crumple: 2.1, float: 2.9, collapse: 3.0, spiral: 2.5, stagger: 2.7, depart: 2.8, topple: 2.8, deathroll: 2.6, whalefall: 3.6, trench: 3.4 };
export const FAINT_GENERIC_SECONDS = 1.6;
/** How long a knocked-out body of this species stays before the sim removes it. */
export function faintSeconds(speciesId: string): number {
  const k = FAINT[speciesId];
  return k ? FAINT_SECONDS[k] : FAINT_GENERIC_SECONDS;
}
