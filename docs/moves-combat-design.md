# PokeWorld — Moves, Fighting & KO Mechanics

**Design document · v1 · Sea World levels 1–4**
Status: **implemented** (roadmap steps 1–7 landed on `feature/game-mvp-0.1.0`, Sep 2026). This document remains the
reference for tuning; live dials are in `src/data/combatConfig.ts`, `src/data/moves.ts` and `src/data/gameConfig.ts`.

---

## 1. Overview & design goals

The MVP made the reef *alive*; this update makes it *interactive as an ecosystem of forces*. Every Pokémon
gets **two moves**. Predators hunt with moves instead of an abstract percentage table. Wild Pokémon defend
themselves — against predators *and* against a trainer throwing balls at them. Guardians fight for their
schools, and schools avenge lost guardians. In levels 3–4 the player finally *uses* their collection:
up to six companions per level, two swimming at their side, aimable moves, 1v1 duels, and boss fights that
close out the Sea World.

Design pillars (unchanged from the MVP):
- The player is an **explorer and catcher first**. Combat exists to serve catching (weaken → catch) and to
  make the ecosystem dangerous, not to turn PokeWorld into a battler.
- **Data-driven**: all moves, stats, multipliers and timings live in config, never in AI code.
- **Deterministic & testable**: damage from normalized PokeAPI stats; balance validated in the headless sim.
- **Readable & gentle**: anime-style telegraphs and effects; KOs stay non-violent.
- **60 FPS desktop / 30+ mobile** is a feature. Every system below specifies its performance budget.

---

## 2. Stats layer (PokeAPI v2 cache)

Extend `src/pokeapi/` to fetch and cache six base stats per species (today: hp/def/spDef only):

```
hp, attack, defense, special-attack, special-defense, speed
```

- Cache key bumps to `pokeworld:pokeapi:v2`; v1 cache is ignored (harmless, small).
- `src/data/species.ts` `fallbackStats` extends to all six stats so offline play keeps working.
- Normalization mirrors `normalizeHp` (`src/pokeapi/hp.ts`): every stat is clamped raw 20–140 and mapped to
  a gameplay range. Definitions:

```
norm(v)   = 30 + clamp(v − 20, 0, 120) / 120 × 170        // 30…200, same curve as HP today
AtkNorm   = norm(attack)        SpAtkNorm = norm(special-attack)
DefNorm   = norm(defense)       SpDefNorm = norm(special-defense)
SpeedNorm = norm(speed)                                    // reserved: flee chance & duel circling speed
MaxHP     = normalizeHp(hp, def, spDef)                    // unchanged from MVP
```

**New species: Tatsugiri** (dex **978**, L3 boss partner). Added to the roster as `stage 2`, primary
`curious` (unused in normal spawns — boss-only spawn flag), sprite vendored to
`public/sprites/pokemon/978.gif` (+ back sprite; see §8). Fallback stats: 68/50/60/120/95/82.

---

## 3. Move data model

New module `src/data/moves.ts`:

```ts
type MoveStyle = 'bubbles' | 'jet' | 'beam' | 'darts' | 'ink' | 'ring' | 'crescent'
               | 'dash' | 'melee' | 'burst' | 'motes' | 'geyser' | 'lightning'
               | 'swoop' | 'wind'    // sky: wing-first dive strike · travelling whirl of wind
               | 'plunge';          // Dive: vanish into a pool, burst out beneath the target

interface MoveEffect {
  type: 'slow' | 'blind' | 'stun' | 'defDrop' | 'atkDrop' | 'defUp' | 'speedUp' | 'heal' | 'push';  // push: blown back (m/s, s)
  magnitude: number;      // fraction (0.3 = 30%) or heal fraction of max HP
  duration: number;       // seconds (heal: applied over duration)
  chance?: number;        // secondary effects on damage moves (e.g. 0.2 stun)
}

interface MoveConfig {
  id: string;
  name: string;                       // real Pokémon move name
  kind: 'damage' | 'utility';
  category: 'physical' | 'special';   // physical: AtkNorm vs DefNorm · special: SpAtkNorm vs SpDefNorm
  power: number;                      // 40–110
  cooldown: number;                   // 3 | 5 | 7 seconds
  range: number;                      // metres; 'melee'/'dash' styles close distance first
  style: MoveStyle;
  airborneMult?: number;              // damage × vs a target above the waterline (Gust ×2)
  color: string;                      // projectile/FX tint
  chargeTime?: number;                // wind-up seconds for big moves (0.4–0.5)
  effect?: MoveEffect;
  selfTarget?: boolean;               // buffs/heals
}

const MOVES: Record<string, MoveConfig>;
const SPECIES_MOVES: Record<string, [string, string]>;      // every species → exactly 2 move ids
const COMPANION_MOVES: Partial<Record<string, [string, string]>>; // both-damage overrides
```

**Kit rules (validated by a unit check in the sim harness):**
- Exactly 2 moves per species; **at least one `damage`; never two `utility`** (two damage is fine).
- Companion kits are **always two damage moves**: species whose wild kit contains a utility use the
  replacement in the table (§4).

### Damage formula

```
raw     = power / 100 × (AtkEff / DefEff) × BASE_DAMAGE          // BASE_DAMAGE ≈ 55, tunable
AtkEff  = (category == physical ? AtkNorm : SpAtkNorm) × atkStage
DefEff  = (category == physical ? DefNorm : SpDefNorm) × defStage
damage  = round(raw × U(0.9, 1.1))                               // ±10% variance
damage  = clamp(damage, 4% × targetMaxHP, 55% × targetMaxHP)
```

`atkStage`/`defStage` are the live buff/debuff multipliers (§5 effects): `defDrop 30%` ⇒ defStage 0.7, etc.
Boss multipliers (§9) multiply MaxHP/AtkEff/DefEff *after* normalization.

**Worked examples** (with fallback stats):
- Sharpedo **Crunch** (Ph 80) vs Horsea (DefNorm ≈ 101): AtkNorm ≈ 172 → `0.8 × 1.70 × 55 ≈ 75` → clamped
  to 55 % of Horsea's 57 HP ⇒ **31 damage** — Horsea dies in 2 hits if nothing intervenes; regen + flee +
  guardian usually stretch that to 3+.
- Horsea **Bubble** (Sp 40) vs Carvanha (SpDefNorm ≈ 30→norm 44): SpAtkNorm ≈ 87 → `0.4 × 1.98 × 55 ≈ 44`
  → clamp 55 % of Carvanha's 66 HP ⇒ **36** — wild retaliation genuinely hurts glass-cannon predators.
- Companion Kingdra **Hydro Pump** (Sp 110) vs boss Kyogre (SpDefNorm ≈ 200 ×3 defStage): ≈ `1.1 × 0.31 ×
  55 ≈ 19` per 7 s — hence the multi-minute, party-wide Kyogre fight (§9 targets).

### Cooldowns
Per-entity per-move timers (two floats on the entity). AI casts whichever eligible move is off cooldown and
in range (damage preferred when both are ready, utility when the target already has <50 % HP or the caster
is defending). Companions cast **only on player command** (§8) outside duels; inside duels they auto-cast.

---

## 4. Full move table (the original 40 species; content drop 2 and the roster expansion follow)

Legend: **D** damage / **U** utility · **Ph** physical / **Sp** special · power · cooldown · range · style
· effect. *Comp.* = companion replacement (companions always run two damage moves).

| Pokémon | Move 1 | Move 2 | Comp. replacement |
|---|---|---|---|
| Tentacool | Poison Sting — D·Ph·40·3s·9m · violet dart | Supersonic — U·5s·8m · sound rings → stun 1.5s | Water Pulse — D·Sp·60·5s |
| Tentacruel | Poison Jab — D·Ph·80·5s·melee · violet slash | Wrap — U·5s·4m · coil → slow 40%/4s | Hydro Pump — D·Sp·110·7s |
| Dewgong | Aurora Beam — D·Sp·65·5s·12m · rainbow beam | Ice Shard — D·Ph·40·3s·10m · ice spark | — |
| Cloyster | Icicle Spear — D·Ph·55·3s·10m · 3 ice darts | Withdraw — U·7s·self · shell glow → defUp 50%/6s | Aurora Beam — D·Sp·65·5s |
| Horsea | Bubble — D·Sp·40·3s·10m · bubble stream | Smokescreen — U·5s·8m · ink cloud → blind 3s | Water Pulse — D·Sp·60·5s |
| Seadra | Water Pulse — D·Sp·60·5s·11m · pulsing ring | Twister — D·Sp·55·3s·9m · spiral gust | — |
| Goldeen | Horn Attack — D·Ph·65·5s·melee · lunge + flash | Supersonic — U·7s·8m · sound rings → stun 1.5s | Waterfall — D·Ph·80·5s |
| Seaking | Waterfall — D·Ph·80·5s·dash 8m · water trail | Aqua Ring — U·7s·self · rings → heal 20% over 5s | Horn Attack — D·Ph·65·3s |
| Gyarados | Dive — D·Ph·80·8s·plunge 11m · vanishes into a pool, bursts up from below (was Bite, 2026-12-02) | Hydro Pump — D·Sp·110·7s·14m · roaring beam (0.4s charge) | — |
| Lapras | Ice Beam — D·Sp·90·7s·13m · crystalline beam | Dive — D·Ph·80·8s·plunge 11m (was Sing, 2026-12-02) | — |
| Chinchou | Spark — D·Ph·65·5s·melee · electric burst | Flash — U·5s·8m · light flare → blind 3s | Bubble Beam — D·Sp·65·5s |
| Lanturn | Discharge — D·Sp·80·7s·8m radial · arcing bolts | Flash — U·5s·8m · light flare → blind 3s | Bubble Beam — D·Sp·65·5s |
| Qwilfish | Pin Missile — D·Ph·50·3s·10m · spine volley | Harden — U·7s·self · glint → defUp 50%/6s | Poison Sting — D·Ph·40·3s |
| Remoraid | Water Gun — D·Sp·40·3s·11m · water jet | Aurora Beam — D·Sp·65·5s·12m · rainbow beam | — |
| Octillery | Octazooka — D·Sp·65·5s·11m · ink ball (30% blind 2s) | Smokescreen — U·5s·8m · ink cloud → blind 3s | Water Gun — D·Sp·40·3s |
| Mantine | Bubble Beam — D·Sp·65·5s·11m · bubble barrage | Agility — U·7s·self · afterimages → speedUp 40%/5s | Air Slash — D·Sp·75·5s |
| Kingdra | Dragon Pulse — D·Sp·85·5s·12m · teal shockwave | Hydro Pump — D·Sp·110·7s·14m · roaring beam | — |
| Surskit | Bubble — D·Sp·40·3s·9m · bubble stream | Sweet Scent — U·5s·7m · pink motes → atkDrop 30%/5s | Signal Beam — D·Sp·60·5s |
| Carvanha | Bite — D·Ph·60·3s·melee · fang snap | Dive — D·Ph·80·8s·plunge 11m (was Screech, 2026-12-02) | — |
| Sharpedo | Crunch — D·Ph·80·5s·melee · heavy fang crush | Dive — D·Ph·80·8s·plunge 11m · vanishes into a pool, bursts up from below (was Aqua Jet, 2026-12-02) | — |
| Wailmer | Body Slam — D·Ph·85·7s·melee · mass drop (20% stun 1s) | Brine — D·Sp·65·5s·10m · salt surge | — |
| Wailord | Water Spout — D·Sp·150×HP·7s·12m · `spout` from the blowhole, rains on the target (0.5s charge, §Water Spout) | Hydro Pump — D·Sp·110·7s·14m · `jet` (0.4s charge). *Body Slam (melee, 3.5 m) until 2026-12-23 — replaced by USER RULING so both moves reach; see §9 "Wailord, the second wave"* | — |
| Feebas | Tackle — D·Ph·40·3s·melee · bump | Flail — D·Ph·55·5s·melee · thrash | — |
| Huntail | Crunch — D·Ph·80·5s·melee · fang crush | Dive — D·Ph·80·8s·plunge 11m (was Scary Face, 2026-12-02) | — |
| Gorebyss | Water Pulse — D·Sp·60·5s·11m · pulsing ring | Amnesia — U·7s·self · shimmer → defUp 50%/6s | Psychic — D·Sp·90·7s |
| Luvdisc | Water Pulse — D·Sp·60·5s·10m · heart-tinted ring | Charm — U·5s·8m · hearts → atkDrop 30%/5s | Draining Kiss — D·Sp·50·3s |
| Kyogre | Origin Pulse — D·Sp·110·5s·14m · `barrage` of seven water orbs (0.6s charge, §Origin Pulse) | Thunder — D·Sp·110·7s·13m · lightning column (20% stun 1.5s) | — |
| Finneon | Water Gun — D·Sp·40·3s·10m · water jet | Captivate — U·5s·8m · sparkles → atkDrop 30%/5s | Silver Wind — D·Sp·60·5s |
| Lumineon | Silver Wind — D·Sp·60·5s·11m · glitter gust | Aqua Ring — U·7s·self · rings → heal 20% over 5s | Water Pulse — D·Sp·60·5s |
| Mantyke | Bubble Beam — D·Sp·65·5s·10m · bubble barrage | Agility — U·7s·self · afterimages → speedUp 40%/5s | Wing Attack — D·Ph·60·3s |
| Phione | Bubble Beam — D·Sp·65·5s·10m · bubble barrage | Acid Armor — U·7s·self · liquify → defUp 50%/6s | Water Pulse — D·Sp·60·5s |
| Tympole | Round — D·Sp·60·5s·10m · sound ring | Supersonic — U·7s·8m · sound rings → stun 1.5s | Mud Shot — D·Sp·55·3s |
| Alomomola | Aqua Jet — D·Ph·40·3s·dash 8m · streak lunge | Heal Pulse — U·7s·10m · pink wave → heal ally 25% | Wake-Up Slap — D·Ph·70·5s |
| Arrokuda | Aqua Jet — D·Ph·40·3s·dash 9m · streak lunge | Fury Attack — D·Ph·45·3s·melee · rapid jabs | — |
| Barraskewda | Liquidation — D·Ph·85·5s·dash 10m · piercing torrent | Aqua Jet — D·Ph·40·3s·dash 9m · streak lunge | — |
| Arctovish | Fishious Rend — D·Ph·85·5s·melee · jaw snap torrent | Icy Wind — U·5s·9m · frost cone → slow 40%/4s | Freeze-Dry — D·Sp·70·5s |
| Finizen | Water Pulse — D·Sp·60·5s·10m · pulsing ring | Charm — U·5s·8m · hearts → atkDrop 30%/5s | Aqua Jet — D·Ph·40·3s |
| Veluza | Aqua Cutter — D·Ph·70·5s·11m · water crescent | Drill Run — D·Ph·80·7s·dash 10m · spiral lunge | — |
| Dondozo | Wave Crash — D·Ph·120·7s·crash 8m · whole-body breaking wave, ⅓ recoil, ×1.5 with Tatsugiri in its mouth (0.45s charge, §Wave Crash) | Heavy Slam — D·Ph·85·5s·melee · mass drop (20% stun 1.5s) | — |
| Tatsugiri *(new)* | Muddy Water — D·Sp·90·7s·11m · murky wave (20% blind 2s) | Dragon Pulse — D·Sp·85·5s·12m · teal shockwave | — |

Kit-rule audit: every row has ≥1 **D**; no row is U+U. 25 species carry a utility and therefore have a
companion replacement; the other 15 kits are used as-is by companions.


### Roster expansion (Nov 2026) — 37 reef residents + Cramorant

**Rule: every new kit is drawn from moves already in the database** (user ruling), chosen from each species'
canon learnset. No new move definitions were added. *Comp.* as above.

| Group | Pokémon — Move 1 / Move 2 (Comp.) |
|---|---|
| Schooling | Poliwag Bubble/Bubble Beam · Basculin Crunch/Aqua Jet · Squirtle Water Gun/Withdraw |
| Schooling guardians | Poliwrath Body Slam/Hydro Pump (predator, guards Poliwag) · Wartortle Water Pulse/Bite · Blastoise Hydro Pump/Withdraw (curious, guard Squirtle) |
| Passive | Seel Ice Shard/Icy Wind (Aurora Beam) · Lombre Bubble Beam/Flash (Hydro Pump) · Skrelp Water Gun/Smokescreen (Dragon Pulse) · Dewpider Bubble/Aqua Ring |
| Passive guardians | Ludicolo Surf/Ice Beam (guards Lotad & Lombre) · Dragalge Poison Jab/Dragon Pulse (guards Skrelp) · Araquanid Dive/Crunch (guards Dewpider; Dive in place of Liquidation, 2026-12-02) · Dewgong now guards Seel |
| Curious | Slowking Psychic/Amnesia · Psyduck Water Gun/Screech (Water Pulse) · Vaporeon Hydro Pump/Aurora Beam · Piplup Bubble Beam/Charm (Brine) · Manaphy Water Pulse/Aqua Ring |
| Predators | Clawitzer Water Pulse/Dragon Pulse · Feraligatr Crunch/Dive (was Waterfall, 2026-12-02) · Crawdaunt Crabhammer/Crunch · Greninja Water Pulse/Smokescreen (Hydro Pump) · Drednaw Liquidation/Dive (was Body Slam, 2026-12-02) · Dracovish Fishious Rend/Crunch |
| Bottom | Shellder Ice Shard/Withdraw · Staryu Bubble Beam/Harden · Omanyte Mud Shot/Withdraw · Omastar Hydro Pump/Brine · Kabuto Aqua Jet/Harden · Barboach Water Gun/Amnesia · Clamperl Water Gun/Brine · Relicanth Dive/Harden (was Hydro Pump, 2026-12-02) · Mareanie Poison Sting/Bite · Toxapex Poison Jab/Liquidation |
| Defensive | Wimpod Aqua Jet/Harden · Sobble Water Gun/Water Pulse |
| Giant | Milotic Surf/Aqua Ring |
| Sky | Cramorant Air Slash/Water Gun |

**Families spawn together** (user ruling: keep every stage 0/1 relationship so the reef looks full):
guarded groups — Poliwag+Poliwrath, Squirtle+Wartortle (Blastoise 20 %), Seel+Dewgong, Lotad+Ludicolo
(Lombre ride along as Ludicolo's entourage), Skrelp+Dragalge, Dewpider+Araquanid; entourages — Cloyster
with 2–3 Shellder, Omastar with 1–2 Omanyte, Huntail with 1–2 Clamperl, Whiscash with 2–3 Barboach (it no
longer guards Lotad), Toxapex with 1–2 Mareanie, Feraligatr with 1–2 Totodile, Manaphy with 1–2 Phione;
Kabuto, Staryu, Shellder and Barboach rest in clutches of 2–3 like Krabby. Relicanth lives only in Deep
Water at 45–62 m. Milotic joins Wailmer and Mantine in the ambient giant pool. Basculin is an ambient
school that bites back (aggression 0.5).

**Slot counts per level** (`spawn` in `src/data/levels/level*.ts`): L1 5 schools · 2 drifter groups · 5 curious ·
7 predators · 4 bottom · 1 defensive; L2 2 · 4 · 6 · 7 · 5 · 3; L3 3 · 4 · 5 · 7 · 4 · 4; L4 3 · 3 · 4 · 8 · 5 · 3. A level
now carries ~90 wild spawns (was ~60). **Missions match the slots** (user ruling): on L1 and L2 every spawned
school and drifter group is a mission group (3 members + guardian) and the curious/bottom/defensive targets equal
the slot counts — 38 catches on each (were 19 and 21). The L3 stage-1+ catch rose from 5–7 to 8–10 (16–26 such
wilds per seed now) and the L4 stage-2+ catch from 5 to 6 (stage-2 wilds are scarce: 3–9 per seed, median 6).

**Ambient extras** (user request): on top of the slots every level fields 20 more wild Pokémon
(`spawn.ambient.extras`), drawn from species the level is not already fielding (a repeat only when a pool runs
dry — there are four defensive fish) and never mission targets, never shiny, no packs: one guardian-less school,
one drifter group and curious / predator / bottom / defensive solos — L1 5·3·4·2·4·2, L2 4·4·4·2·3·3,
L3 4·3·3·3·4·3, L4 3·3·3·4·4·3 (school · drifters · curious · predators · bottom · defensive). Lapras is never
an extra (the ferry rule). Entourages ride along, so a level carries ~113–120 wild spawns (min ~100, max ~137);
predators per level are now 9 / 9 / 10 / 12. The L3 stage-1+ supply rose to 25–32 per seed and the L4 stage-2+
supply to 6–11 (median 8). Measured in-browser on L1: 131 wild + 42 birds, 0.25 ms of simulation per step.

**New lore behaviours**
- *Toxapex and Mareanie eat Corsola* (Pokédex). Bottom hunters with a named `prey` crawl toward the nearest
  cluster of it when they relocate (70 %), ambush it from 10 m, and on a named prey they do not fire a move:
  they close to the beak and **devour** it — the fish is gone at once (no body, no toast), the eater mends
  20 % (`Ecosystem.devour`, event `devour`). Mission fish are only ever bitten. The same rule now lets
  Bruxish, Crawdaunt and Drednaw hunt the bottom dwellers they name (`preyWeight`: the floor is safe unless a
  hunter names you).
- *Milotic calms anger* (Pokédex). Within `MILOTIC_CALM_R` 16 m of a Milotic no predator starts a hunt on
  reef prey and a chase in progress breaks off (a rush in flight completes). The trainer's posse is never
  calmed — the hunt for them is the game's pressure. Harness: 5 hunts started inside the radius with a
  Wailmer parked on a school vs 0 with a Milotic.
- *Cramorant fishes* (Pokédex: dives for Arrokuda, surfaces with one in its beak). `SKY.CRAMORANT`: 1–2
  float on the swell like Ducklett (`On the Waves`), and three times a minute one plunges — through the
  surface and down to 24 m at 9 m/s — after the nearest Arrokuda while any swim the reef, else the nearest
  small ambient fish (`SkyLife.updateCramorant`, hooks `fishSpots`/`fishAt`/`snatchFish`). On contact the
  reef gives the fish up (`Ecosystem.snatchFish`, the catch animation, no body) and the bird climbs back and
  floats in its **Gulping form** (sprite variant `gulping`, vendored from Showdown form 10182) for 4.5 s before
  swallowing. The dive clock runs through the dive, so three a minute means three a minute. Mission fish,
  companions and bosses are never taken; nothing is announced (splash fx and a plop only). Harness: 9 dives
  in 180 s, 5 fish taken (4 Arrokuda), deepest plunge 26 m.
### Sky Pokémon (redesign in progress)

Sky kits fire in companion duels, legendary rampages and retaliation against the trainer's balls. The
three shared Flying moves were rebuilt first from their canon descriptions and the anime/game references
(white-blazing wings on a diving bird · white wind strands off beating wings whirling round the foe ·
a volley of spinning blue-white air discs bursting into a cyan sphere):

| Move | Spec | Canon → design |
|---|---|---|
| Wing Attack | D·Ph·60·3s·`swoop` 9m | "struck with large, imposing wings spread wide" → the wings blaze pure white and the bird dives wing-first; the dive is the ram (full-speed surge, speed-line wake, white impact) |
| Gust | D·Sp·40·3s·`wind` 10m · push 9 m/s 0.35s · ×2 vs airborne | "a gust of wind whipped up by wings and launched at the foe" → wind streams off both wings into a travelling whirl of white strands that wraps the target and blows it back (heavier bodies budge less) |
| Air Slash | D·Sp·75·5s·`crescent` 11m · 30% stun 0.8s | "a blade of air that slices even the sky; may make the target flinch" → a volley of four spinning saw-edged discs (white hub, blue rim) in a staggered line, bursting into a glittering cyan sphere; the flinch is a short stun |

**Where sky kits fire** (`src/engine/sky/SkyCombat.ts`). Birds are not reef entities, so each attacker
gets a stand-in Entity the MoveSystem casts from (`CombatHost.externalCaster`), and birds can be targets
(`MoveTarget {kind:'sky'}` → `skyBody` / `damageSky`). Three triggers:
- **Ball retaliation** — a Poké Ball connecting with a sky Pokémon sends its whole group (flock, or every
  Ducklett) after the trainer for `RETALIATE_DURATION` 10 s: they come down to `RETALIATE_ALT` 3.5 m,
  circle at `RETALIATE_ORBIT_R` 7 m and fire whatever is ready, throttled group-wide to one cast per
  `RETALIATE_CAST_GAP` 1.2 s (~13 HP/s on a 100 HP trainer). Diving below `RETALIATE_MAX_DEPTH` −3.5 m
  puts the trainer out of reach — they circle and wait. The struck bird stays in the ball's grip.
- **Rampage defence** — a rampaging legendary's blast wounding a sky Pokémon sends its group at the
  legendary for the rest of the rampage. Their damage is scaled by `DEFEND_LEGENDARY_DMG_MULT` 0.5 with no
  floor: a big enough flock CAN bring the legend down (toast "The flock brought down X!", a death, not a
  catch). The legend fights back: its own stand-in casts its kit at the nearest attacker whenever ready,
  with cooldowns × `LEGENDARY_COUNTER_CD_MULT` 0.5, on top of its area blasts — birds it kills are
  replaced by `FLOCK_REFILL`.
- **Reef raid** — every dive-hunt splash becomes a raid. Dives are a headline behaviour, so they are
  frequent and aggressive: `DIVE.PER_MINUTE` gives each flock four dives a minute (Wingull, Pelipper,
  Swanna; three for anything else — six was a bloodbath, see the tuning note under §8), jittered ±30 %, first dive 4–10 s after the flock settles, and a flock
  with nobody free to dive retries a second later. A trainer within `DIVE.AT_TRAINER_R` 70 m of the diving
  bird is the dive's target 30 % of the time (`AT_TRAINER_CHANCE`; a shiny flock always); otherwise the nearest schooling guardian
  in range (`SkyLife.diveSpots`, fed by the session from the reef's guardians) — the splash lands
  `AT_TRAINER_OFFSET` 3–8 m beside the target, so raids start on the trainer or on a school. Flocks are
  doubled (`FLOCKS` counts: Wingull 8–12, Pelipper 4–6, Swanna 6–8), plus three **shiny flocks** (Wingull 5
  with 2 shiny, Pelipper 6 with 2, Swanna 3 with 1; `MAX_BIRDS` 64 in the renderer). A shiny (`SKY.SHINY`)
  has twice the HP and Attack, a third of the catch odds, dives half again as often, always goes for a
  trainer in range, raids half again as long and only breaks off under 30 % HP; it draws from its shiny
  sheet and is its own collection entry. The bird stays under for `RAID.DURATION` 3–5 s, goes down into
  the coral (`RAID.MAX_DEPTH` 28 m — twice the original 14; the reef lives 4–30 m down) after whatever is within `RAID.RADIUS` 18 m (reef Pokémon, the trainer — who counts
  `RAID.TRAINER_PULL` 6 m closer; a duel in progress pulls it in via `RAID.DUEL_PULL`), and
  casts every `RAID.CAST_GAP` 0.9 s. Its stand-in can be hit back (`CombatHost.damageExternal` → the bird):
  every hit it lands provokes its victim, no roll, and the victim fights it with FURY (§7 hostility rules),
  so nothing stands there like a dummy (companions draw fire without locking a duel). The moment its HP drops under
  `RAID.FLEE_HP` 60 % (one solid reef hit takes about half a sea bird) — or its breath runs out — it bolts
  for the sky through the dive's climb-out at its usual cruise. Once airborne it is out of the reef's reach
  (its stand-in reads `removed`). A raid can still end badly against a family or a school volley; a bird
  the reef kills is replaced from the horizon after `FLOCK_REFILL` 45–75 s, one the trainer catches is not.
  **A bird in the water is out of its element**: a ball that connects with any sky Pokémon below the
  waterline — the ball's bird hit test runs at every depth, so a raider 5–28 m down is as hittable as a
  Ducklett on the swell — rolls at `RAID.CATCH_MULT` 2× the odds (Wingull 46 → 91 % on a Poké Ball; a shiny raider
  still resists, 0.35 × 2 = 70 % of plain odds). On Levels 3 and 4 **companions duel raiders**: a raider
  that strikes a companion is dueled by it, one that strikes the trainer or a reef Pokémon is dueled by
  the nearest free companion within `COMBAT.RAID_DUEL_ASSIST_R` 16 m. The duel locks on the bird's
  stand-in (`duelWith` is the stand-in's id, below −1000 — every "in a duel" check is `duelWith !== -1`,
  never a sign test), the companion orbits and fires at the bird itself, the raider turns its casts on its
  duelist, and the duel ends `gone` the moment the bird climbs out, is caught or falls (a companion's KO
  is a catch, reef rules). Measured L3: Kingdra drops a 99-HP Swanna in two hits and is free for the next raider.
- **Speed** — nothing on the attack flies faster than cruise × `SORTIE_SPEED_MULT` 1.25 (`skyCruiseSpeed`:
  flock orbit speed, Ducklett paddle, species speed for legendaries). The Wing Attack dive of a sky
  Pokémon runs at that speed too, so its contact window stretches with the distance (≤ 2 s) instead of
  teleporting the bird; the climb-out after a dive or raid is plain cruise, and so is the flight back to
  the flock (the circling pursuit is clamped to cruise: a straggler cuts the corner, it never sprints).
  Attack stats are untouched. The KO banner says "Sky Legendary" only for an actual legendary.
- **Companions** — sky Pokémon can be picked for the party on Levels 3 and 4 (companion levels). A
  flyer **dives the reef with its trainer**: under the water it holds the same formation as a water
  companion (3.2 m ahead, flanking the crosshair), chases ordered targets at their depth and duels like
  anyone else; the sand is its floor and nothing is its ceiling. When the trainer surfaces it climbs to
  hover 5 m ahead over the swell. **Water companions breathe up there too** (2026-11-18: the open-air HP
  drain is gone): they ride the swell beside a surfaced trainer (their ceiling is `SURFACE_Y + 0.35·size`),
  auto-engage sky birds (`COMPANION_AIR_REACH_BONUS`) and take orders against raiders and reef Pokémon
  exactly as under water. **There is no Poké Ball mechanic on L3/L4 at all**: `catchingAllowed` is false
  for the whole dive, the ball chip never shows, clicks and taps are orders, and a knock-out is a catch —
  reef rules — for sky legendaries as much as for the reef. Raiders may pick a companion as a victim.
  **Ordering the team at a bird** (`GameSession.aimedSkyTarget`): when the crosshair holds no reef wild, the
  camera ray is tested against the sky birds (tolerance `b.r + 0.6 + 0.06·distance`, up to 110 m); the hit
  bird's stand-in (`SkyCombat.orderShim`, kept `wander` instead of `removed` for 8 s and refreshed while the
  team focuses it) becomes the order target like any reef wild — `orderCast`, the commanded chase in
  `partnerThink` and the focus loop resolve ids through `externalCaster`, and every reach check on a stand-in
  adds `COMPANION_AIR_REACH_BONUS` 14 m. Hits land through `skyHooks.damageExternal` (a companion's KO is a
  catch). A water companion fires from the swell; a flyer climbs after it.

Current sky kits: Wingull Gust/Wing Attack · Pelipper Air Slash/Gust · Ducklett Wing Attack/Bubble · Cramorant Air Slash/Water Gun ·
Swanna Air Slash/Wing Attack · Articuno Ice Beam/Gust · Lugia Aeroblast/Air Slash · Ho-Oh Sacred
Fire/Wing Attack · Yveltal Oblivion Wing/Wing Attack. The Move Dojo (`#arena`) fields sky Pokémon under a
"Sky" group: the stage rises to the waterline (dummy surfaced, trainer just under the swell, the bird
hovering 8 m ahead at flock render scale) so every sky move can be reviewed against Dondozo. A "Bosses"
group fields the five bosses (`bossOnly` species plus Basculegion) at companion scale with their true kits,
so a boss move can be rebuilt and reviewed there too.

---

## 5. Move animations — smooth & anime-inspired

Every cast reads as **anticipation → travel → impact**, like a TV-anime exchange:

1. **Anticipation (0.2–0.4 s)**: caster flashes with the move's tint, scales up 4 %, and turns to face the
   target. Big moves (`chargeTime`) add a growing glow orb at the "mouth" point.
2. **Travel**: a projectile billboard with a fading motion trail (3–5 ghost sprites). Styles:
   - `bubbles` — chain of 5 wobbling bubble sprites, slight sine spread
   - `jet` — stretched bright capsule with foam particles
   - `beam` — instant-travel bright core + soft outer glow capsule, 0.25 s linger
   - `darts` / `crescent` / `ring` — oriented rotating sprites
   - `ink` — lobbed glob (arc) that bursts into an expanding dark veil
   - `dash` — the caster itself lunges with afterimages and a wake line
   - `geyser` / `lightning` / `burst` — column/radial one-shots at the target with soft shockwave ring
   - `swoop` — the caster dives wing-first with blazing white wings and a wake of speed lines (Wing Attack)
   - `wind` — a whirl of white wind strands streaming off the wings, wrapping the target on landing (Gust)
   - `motes` — notes/hearts/sparkles that drift onto the target (utilities)
3. **Impact**: target squash-flash (reuses `flashT`), radial burst in the move tint, soft screen-space
   ripple when within 12 m of the camera, floating combat number (§6).

**Status telegraphs** (persist for the effect duration, attached to the entity): stun = orbiting rings ·
slow = frost-blue tint · blind = small ink veil · atk/def drops = falling red/amber chevrons · buffs/heals
= rising aura pulse. Soft, readable, never gory — same tone as the KO animation.

**Rendering budget**: one pooled instanced billboard system (`MoveFxLayer`, modeled on the FX rings in
`src/render/balls/Balls.tsx`): ≤96 live FX instances, per-instance attributes only, zero allocations per
frame, one draw call for projectiles + one for status motes. Damage numbers are a pooled canvas-texture
glyph atlas (§6), one draw call.

---

## 6. Floating combat numbers

Whenever **any Pokémon or the player** takes damage, is healed, or receives a stat change, the amount pops
beside them for ~1 s: `-50 HP` (red), `+21 HP` (green), `-30% DEF` / `-40% SPD` (amber), `STUN` (white).
Anime-style pop: scale-in 0.12 s → drift up 0.6 m with slight camera-facing jitter → fade. Implementation:
pooled instanced quads sampling a pre-rendered digit/glyph atlas (one CanvasTexture), cap 24 concurrent,
oldest evicted. Player damage additionally pulses the HP bar and vignette.

---

## 7. Wild combat (replaces the percentage table)

**Removed**: `DAMAGE_TABLE` and `predatorDamageFraction` (`src/data/damageRules.ts`), and their call sites
in `src/engine/ai/behaviors.ts` (predator rush, Huntail ambush). The file is replaced by
`src/data/combatConfig.ts` (BASE_DAMAGE, retaliation probabilities, boss multipliers, player-HP tunables).

### Predators attack with moves
Patrol → detect → approach → circle → **cast**: in `rush`, when the target is inside the chosen move's
range and the cooldown is ready, the predator casts (melee/dash styles close distance first, exactly like
today's rush contact). Damage via §3. Utility kits get used too (Carvanha opens with Screech, then Bite).
Cooperative hunting, packs, wounded-prey preference, KO alerts, reinforcement — all unchanged, now driven
by real HP numbers.

### Predators can be hurt and KO'd
Predators keep normalized MaxHP and take damage from wild retaliation, guardians, group revenge and
companions. Predator KO → standard KO animation + red alert ("Horsea KOed Sharpedo!") → **respawns after
2 minutes** via the existing `pendingRespawn` path in `src/engine/world/Ecosystem.ts`.

### Wild defense (retaliation)
```
Wild Pokémon is hit
  ├─ by a predator move  → P(retaliate) = 0.35 + aggression×0.5 − fear×0.25   (clamp 0.1–0.9)
  │     retaliate: face attacker → cast best ready move → resume scatter/flee
  ├─ by a player Poké Ball (capture fails / breakout)
  │     → P = 0.25 + aggression×0.5 : cast at the PLAYER before bolting
  └─ target of an active duel → §8 duel loop owns its casts
```
**Predators hunt the trainer (`COMBAT.PREDATOR_HUNT`).** On every level, after the trainer's own
`PLAYER_GRACE` 10 s (the reef's prey keep the 25 s grace), a roaming predator's hunt check weighs the
trainer like prey — `PLAYER_W` 0.8 inside `PLAYER_R` 40 m (a favourite fish is 1.0) — and then
approaches, circles and rushes them exactly as it would a fish, casting damage moves at `{kind:'player'}`;
packs and the Carvanha shoal pile on. It escalates from `ESCALATE_FLOOR` 0.5 the moment the grace ends:
over `ESCALATE_SECONDS` 120 the trainer's weight grows by `ESCALATE_W` (×2) and the sighting range by
`ESCALATE_R` (×1.5), and a predator that has bitten stays on the hunt with chance `PERSIST` 0.7 ×
escalation instead of retreating to rest — it means to kill. All of it is scaled by `LEVEL_NASTY`
(Level 1 ×1.0 … Level 4 ×1.3). **Elite predators** (companion levels, 2026-11-18): every wild predator on
L3/L4 spawns at `COMBAT.ELITE_PREDATORS` — 1.2× HP, 1.2× Attack and 1.2× swim speed (2× each in the first cut; a
playtest had them killing the trainer and team too often, so all three were dropped 40 %) (`Entity.spdMul`, applied to the
steering target and the cruise cap in `integrate`, stacking on a shiny lead's own doubling); bosses are tuned
separately and never get it. **Hunters** (`COMBAT.HUNTERS`, same levels): every wild predator AND every mission
Pokémon swims `SPEED` 1.2× faster (predators: on top of the elite 1.2×), its move cooldowns tick at 1/`COOLDOWN`
= 2× (`Entity.cdRate`), and the frame it turns on the trainer or a companion (`approach`/`circle`/`rush`/`duel`
with the trainer or a partner as target, or `retaliate` against them) it gets a `CHASE_SECONDS` 5 s surge at
`CHASE_SPEED` 1.5× (`Entity.boostT`, folded into `spdMul` every frame) with the ferry's bubble stream boiling off
it (`wakeT` held at 0.7 while the burst runs) and its sprite tipped ~17° nose-forward (`PokemonLayer` `surgeTilt`,
0.3 rad eased through the existing tilt lerp). They run the team down; the team must fight them. **The team is the prey** (companion levels): a companion is weighed, chased
and persisted on exactly like the trainer (`ctx.partners`, `huntingTeam` in `predatorThink`); the posse
grows by `TEAM_EXTRA_PER_COMPANION` 1 per living companion and each conscript goes to the least-hunted
member of the team; raid dives aimed at the trainer land on a random team member (`SkyLife.teamSpots`) and a
raider weighs a companion with the trainer's `TRAINER_PULL`. Measured L3/L4: 1.4–1.7 hunters on the trainer,
0.9–1.2 on each companion; dives per head equal. **The posse** (`HUNTERS_MIN` 2/3/3/4 by level): every frame the
Ecosystem counts the roaming predators on the trainer's trail (hunting them, or retaliating at them) and,
if short, conscripts the nearest idle roamers from anywhere on the reef — then pulls ones off fish. A
predator hunting the trainer never gives up for distance (it crosses the reef at full speed, exempt from
the far-LOD activity throttle), and when it cannot bite
yet (the reef-wide cast gap, moves on cooldown) it circles and comes again rather than retreating; it
is also exempt from the generic proximity retaliation, which would otherwise break its hunt. The trainer
kills them, catches them, or keeps moving. The trainer is prey only while
`PlayerSnapshot.huntable` (playing, not recovering, not in the dojo). Predator casts at the trainer share
one reef-wide `TRAINER_CAST_GAP` 4.0 s (raiders share their own 4.0 s gap). Toast "X is hunting you!" — the only hunt/raid/fury toast that remains (user ruling, Nov 2026): raids, shiny raids, fury and hunts on fish are shown in the water, never announced. Level spawn counts are doubled
(6/6/6/8), and `SHINY_PER_LEVEL` 2 packs get a **shiny lead**: `SHINY_MULT` 2× HP and Attack, no opening
grace, never ignores prey, rests `SHINY_COOLDOWN_MULT` ¼ as long between hunts, weighs the trainer
`SHINY_PLAYER_MULT` 1.5× more and eats anything outside its own pack (`SHINY_ANY_W`, other predators and
giants included). It draws from its shiny sheet with the shiny glow, is its own trophy, and respawns
shiny. The sim's hit band is 10–220/5 min for this reef. **Catching one** records the shiny token
(`GameSession.onCaught` → `makeToken(id, isShiny)`, the same key a shiny boss or shiny bird uses), so it
shows as its own "Shiny X" card in the Collection and as its own pick in the Mission Brief roster, where
it fields at 2× HP/Attack like every shiny companion (`Ecosystem.addPartner`). Catches made before this
fix were folded into the plain form and cannot be told apart in the save.

**Fullscreen.** Offered in the Worlds and Level pickers, in the HUD corner next to Pause, and in the pause
menu; `F` toggles it anywhere outside a text field. The start screen's "Play in fullscreen" button was removed
(USER RULING 2026-12-03): the title screen is just the logo, the tagline and Game Start. `ui/components/FullscreenButton.tsx` owns the hook and button; the option
hides itself where the browser has no element fullscreen (iPhone Safari).

**Hostility rules (the reef fights back).** Three overrides sit on top of the retaliation roll below:
- **The trainer is always answered.** Every reef Pokémon, whatever its behaviour group (giants included),
  retaliates with no roll and no window cap when a ball fails on it (`breakOut`) or when the trainer comes
  within `TRAINER_HOSTILITY.PROXIMITY_R` 7 m (+ half its size), repeating every `COOLDOWN` 6 s while they
  stay close. No stat boost vs the trainer. Pokémon busy with something that must not break are exempt:
  a ferry (Lapras and riders), a leap, a lure, a feed, the nurse's rounds, a capture, a duel, bosses.
- **Fury vs sky raiders.** A reef Pokémon hit by a sky raider's stand-in always answers, and gets
  `COMBAT.FURY`: +50 % Attack (`atkStage`) and +50 % HP (added to `hp`/`maxHp`, taken back when it ends)
  for `DURATION` 12 s, fighting for `FIGHT_DURATION` 6 s instead of one cast. No toast (user ruling: only "hunting you" alerts).
- **KO pressure.** Wild KOs in the last `KO_PRESSURE.WINDOW` 60 s over `REF` 4 give a pressure 0–1 that
  cuts every respawn and reinforcement delay by up to `MAX_CUT` 75 % (predators 120 → 30 s, schools
  40 → 10 s and refilling from the first loss, objectives 20 → 5 s). Solo wilds with no school or
  objective — which never came back before — respawn after `SOLO_RESPAWN` 90 s × the cut (never the ferry
  Lapras).

Retaliation is a one-shot state (`retaliate`, ~1.2 s) inserted before the existing flee/scatter states; it
never chains more than twice in 10 s per entity (anti-chaos guard).

### Guardians & group revenge
**The guardian leash** (`GAME.GUARDIAN_LEASH` 10 m): a school's guardian never strays farther than the school
radius + 10 m from its anchor. Beyond it, whatever it was doing — watching or answering the trainer, a
pass-through — it drops and swims home at burst speed, aimed at the anchor's column above the floor (a ridge
between them used to turn the swim into a stalled vertical push). A guardian's retaliation at the trainer
also ends at the leash and never raises its school's alarm against the trainer, so the school holds and the
guardian stays with it. **Ball a guarded Pokémon and its guardian always answers** (`GUARDIAN_DEFEND_CATCH_CHANCE`
1): it LUNGES — closes to a body length or two rather than move range, firing on the way — fights for
`GUARDIAN_DEFEND_DURATION` 5 s with several casts, follows a retreating trainer only as far as the leash
(~8–10 m past its orbit), then turns home. Measured: Gyarados/Walrein to 3.6–4.9 m of the trainer, 2–6 casts,
never past leash + 0.4 m, back on the school in 10–25 s. Playtest bug this fixes (Nov 2026): a guardian Gyarados stayed in its watch posture
beside the trainer while predators ran its Magikarp off 100 m, then crawled after them for minutes — from the
trainer's side it read as a guardian leaving its school to follow them. Guardians never join the posse:
only roaming (`role: 'solo'`) predators hunt the trainer.

- **Guardian aggression**: in `intercept`, the guardian now also casts its moves at the predator on
  cooldown while holding position between predator and school. Guardians prefer their utility (Wrap, Flash,
  Supersonic) to *disrupt* hunts, switching to damage when the predator targets them.
- **Group revenge**: if a group's guardian is **caught or KO'd**, the group enters `avenging` (flag on
  Group). While avenging, any member attacked by a predator triggers *all* members in 20 m to retaliate
  (staggered casts, 0.2 s apart, capped at 6 concurrent) — a school of Horsea driving off a Sharpedo is
  exactly the wildlife drama the game wants. Avenging clears when a replacement guardian migrates in.

---

## 8. Player HP & recovery

- `PLAYER_MAX_HP = 100`. Damage sources: wild retaliation (§7), **predator moves** — a predator that is hit
  by the player's ball or breaks out of a capture attempt may turn its moves on the player (P = 0.5; catch
  predators at your peril) — and boss charges (§9). Typical hit 10–25 (same formula; player DefNorm 100).
- Regen 2/s after 6 s without damage. HUD: slim HP bar (bottom-left) + red vignette pulse + stagger
  (brief look-shake) on hit; floating `-HP` number at the screen edge nearest the attacker.
- **At 0 HP**: input locks, screen dims to a soft blue with "Recovering… 5" countdown (5 s cooldown), then
  the player **respawns at a random safe reef position** — mid-depth point ≥30 m from every predator and
  inside the world radius — with 50 % HP and 3 s of predator-disinterest. No ball loss, no mission impact.
- **A clear start** (`GAME.PLAYER_START_CLEAR` 18 m): nobody spawns within 18 m of the trainer's start point.
  The reef answers a trainer within `PROXIMITY_R` 7 m + half a body, so a school on the start would attack at
  once. The generator's last pass pushes whole groups straight out until every member clears the ring (a
  school stays a school), solos out radially, entourages with their leader, and nudges any straggler. The
  first mission school is pulled toward the start as before but lands just beyond the ring (~26 m on
  L1/L2). Respawn spots (`randomSafePlayerSpot`) keep `PLAYER_RESPAWN_CLEAR` 14 m from every wild as well
  as 30 m from predators. Measured over 40 seeds × 4 levels: nearest spawn 18.0 m.
- **Hit cap on the trainer** (`COMBAT.PLAYER_HIT_CAP`): the generic clamp lets a hit take 55 % of max HP, and
  against the trainer's defence rating every predator move and most raider moves reach it — two hits killed.
  No single hit on the trainer now takes more than 30 % of max HP on Level 1, 33 % on 2, 36 % on 3, 40 % on
  4 (a shiny or legendary attacker keeps `SHINY_MULT` 1.25× more). Applied in `applyPlayerDamage`, so it
  covers moves, boss charges and raiders alike. **Tuning note (Nov 2026)**: a headless trainer swimming at
  3 m/s who never fights back measured a KO every ~20 s on every level before the nerf (raiders 175 dmg/min
  on L1, predators 187 dmg/min on L3); with the cap, the 4 s shared cast gaps, four dives a minute, 30 %
  dives at the trainer and the smaller posse it is a KO every 25–40 s for that passive trainer (scratchpad
  `bloodbath.ts`). A trainer who moves, fights and catches sees far fewer; retune from this baseline.
- **Lifelines** (`COMBAT.PLAYER_LIVES` 4): four red hearts under the mission label (top-left, their own
  row beneath the panel or its collapsed pill; smaller on touch). Every KO spends one — toast "Lifeline
  lost · N of 4 left", then "Last lifeline!" with the one remaining heart pulsing. Spent hearts stay
  spent across a resume (`CurrentRun.lives`). The fourth KO skips the recovery countdown and ends the
  run as a **lifelines defeat**: the saved run is cleared, the defeat screen reads "Out of lifelines — the
  reef claimed you four times" and the level restarts from scratch (every catch made there undone; the
  collection and other levels are safe). Hearts refill to four on every fresh start of a level.

---

## 8a. Berries — per-heart power-ups

Once the Poké Balls run out, a solo dive turns into hiding until the restock timer ends. The timer counts
**dive time**: it ticks only while the trainer is playing, so pausing, quitting to the menu or switching to
another tab freezes it (USER RULING 2026-12-12 — no waiting it out elsewhere). Berries are
the tools for that stretch: a few wash onto the sea floor during every lifeline, the trainer swims onto
one to pick it up (two-note chirp + toast naming its key), and eats it with **R T Y U I** (or a tap on
the berry bar on touch). Everything about a berry belongs to the **heart that found it**: held berries,
running effects and uncollected floor berries all clear when a lifeline is lost, and a fresh batch
follows the respawn. The heart's berries ARE persisted (`CurrentRun.berries`: bag, floor berries, drops still
owed, held berry, heart clock, trainer-wide effects): a resumed run carries on where it left off instead of
rolling a fresh batch, so quitting and resuming cannot farm berries. The run is written on every pickup / eat /
hold (and every 20 s); while a lifeline is being lost it writes `null`, since the next heart starts fresh anyway.
Companion buffs (a fired Liechi / Salac) do not survive the resume — the team is re-sent.

### Spawning
- Per heart **3–5 berries**, each at a random time between 6 s and 120 s after the dive (or respawn),
  rolled on a `Math.random`-seeded RNG — never the level seed, which is resumable and would make the
  timings guessable. A toast announces each drop ("A berry washed onto the reef").
- Placement: a ring 25–95 m from the trainer, inside 115 m of the reef centre, on the sand
  (`floorY + 0.55`), clear of rocks/coral/caves (40 tries, then best effort). Floor berries render as
  their 32×32 pixel icons with the shiny glow pulse and a tinted halo (`BerryLayer`).
- Navigation: a **second, smaller green pointer** (label above the crosshair; the gold mission label
  stays below) leads to the nearest berry within **50 m**. The mission arrow never disappears.

### Sets (fixed per level pair, slot i ↔ key i)
| Slot / key | L1–L2 (trainer & wild reef) | L3–L4 (BOTH active companions) |
|---|---|---|
| R | **Nanab** — the wild reef swims at 50% speed for 30 s | **Oran** — each companion gets 50% of its own max HP back now |
| T | **Razz** — catch rolls keep only half their miss chance for 45 s | **Sitrus** (held) — +25% HP under 50% |
| Y | **Oran** — +40 HP now | **Figy** (held) — +33% HP under 25% |
| U | **Sitrus** (held) — +25% HP under 50% | **Liechi** (held) — +100% of its own Attack and Sp. Atk for 60 s under 25% |
| I | **Figy** (held) — +33% HP under 25% | **Salac** (held) — +50% of its own speed for 60 s under 25% |

**The companion set works in the companion's own percentages (USER RULING 2026-12-24):** "In Level 3 and Level 4, all the
equipped berries should have their calculations based on the companion Pokemon percentage and not the trainer. For example, I
picked up Oran berry and when i applied it on companion Pokémon, it gave them `+40 HP`. Instead, it should give them 50% of
their HP back. This case should apply for all berries that we equip and apply in L3 and L4." Three berries carried flat numbers;
measured over the 94 fieldable species (max HP 30–172, Attack 30–186):

| berry | before | worth, on average | now |
|---|---|---|---|
| Oran | +40 HP | 45 % of a companion's max HP (23 % of the bulkiest, all of the frailest) | 50 % of its own max HP (`healNow.teamFrac`) |
| Liechi | +100 Attack and Sp. Atk | +101 % of its better offence (median +87 %; +54 % of the strongest, more than triple for the weakest) | +100 % of its own Attack and Sp. Atk (`atkHeld.frac`; `Entity.atkBonus` is now that share, folded in by `offenseOf`) |
| Salac | +50 Speed, capped ×1.8 | ×1.56 (median ×1.53) | +50 % of its own speed (`spdHeld.frac`) |

Sitrus and Figy already healed a share of the companion's own max HP at a share of its own HP. The trainer's Oran on L1/L2 is
unchanged (+40 of the trainer's 100 HP). The hotbar tooltip and the toasts say the percentage (`berryBlurb`, `teamBlurb`).
Checked: sim (Oran half of each companion's own max HP and capped; Liechi doubles both offences; Salac ×1.5), and in a Level 3
dive: Kingdra 37 → 98 of 122 and Gyarados 40 → 106 of 132 from one Oran.

- **Nanab** scales every non-partner reef entity's steering target and cruise cap (`Ecosystem.integrate`,
  `wildSpeedMul`) and the raiding birds' sortie cap (`SkyCombat.capOf`). Companions and the Lapras
  ferry are exempt; Aqua Jet / Wing Attack rams bypass the cruise clamp as before.
- **Razz**: `p' = min(cap, 1 − (1 − p) · 0.5)` applied in `rollCatch`/`rollCatchFor` only
  (`boostCatch`), so `catchProbability` and the sim's catch tables are untouched. A guaranteed Master
  Ball stays guaranteed; a sky legendary never rises past `SKY.LEGENDARY_CATCH_CAP`.
- **Held berries** work like main-series held items: the key *arms* them, they are eaten automatically
  the moment HP drops under the threshold. Arming while already under it eats it at once. A different
  held berry replaces the current one and **refunds** it; the same one is a dud. Benching a companion
  refunds its held berry; a KO loses it. In the companion set one berry arms on **both** actives and each
  fires independently.
- The trainer's Sitrus/Figy are checked inside `applyPlayerDamage` right after the hit lands, *before*
  the KO branch — a pinch berry can save the last sliver of a heart (an intentional nod to the fun, not
  the main series). Companion pinch berries are checked on the `BerrySystem` tick.
- **Liechi** adds 100 % of the companion's own Attack and Sp. Atk through `offenseOf()` (the entity's `cs` stays
  immutable); **Salac** multiplies the companion's formation/chase speed by 1.5. Both last
  `BERRY_RULES.PINCH_BUFF_SECONDS` (60 s). (Until 2026-12-24: a flat +100 and `(speed + 50) / speed` capped ×1.8.)

### HUD
- **Berry bar**: five slots with counts, key hints, a gold ring for a held berry and a conic timer for
  a running effect. It stacks just above the ball chip (L1/L2, and the surface in L3/L4) and above the
  companion cards (L3/L4 underwater). Desktop shows it throughout the dive; touch shows it only while
  there is something in it, to keep the phone HUD minimal. `--berry-h` lifts the swap prompt clear of it.
- **Info cards and the phone pill (USER FEEDBACK 2026-12-24)** — for the berry bar and the held-item bar alike:
  - **Hold for info.** Holding a slot's key (R T Y U I, G H J K), pressing and holding a slot with the mouse, or
    tap-and-hold with a finger for `SLOT_HOLD_MS` (350 ms) shows a small card over the slot: the item, what it
    does (the companion wording on Levels 3 and 4), how many there are and how to use it. A hold uses nothing;
    a tap still does. So the keys now act on **release**, not on press. A mouse resting on a slot shows the
    card too (it replaces the browser's own tooltip). After a finger lifts, the card stays 1.4 s. Empty slots
    answer as well ("None in the bag yet", "Not found yet · open the Treasure Chest").
  - **Phones and tablets** (every touch device; USER RULING 2026-12-24, "Tablets will also get the top-right
    pill" — the first build was phones only): the two bars covered the swimming third-person trainer, so they
    are gone from the bottom of the screen. One pill, **Berries and Held Items**, sits at the top right under
    the pause row, the mirror of the mission pill at the top left; it appears with the first berry or held item
    and shows the equipped weapon's icon with a gold rim. A tap opens both rows side by side without pausing; a
    tap on a slot uses it and closes the panel; holding a slot reads its info on the panel's last line; a tap
    anywhere else closes it. Desktop keeps the bars at the bottom.
  - **How to Play** (USER REQUEST 2026-12-24): the Berries card and the Chest loot card each close on a tip
    line that teaches it — desktop: hold the key or hover for the info, a quick press uses it; touch: where the
    pill is, tap and hold to read, a quick tap uses it.
  - **The ball chip on touch (USER FEEDBACK 2026-12-25):** it sat at the bottom centre, over the third-person
    trainer. On phones and tablets it now sits just left of the slingshot ball, on the same centre line
    (`.hud.touch .hud-bottom`: right = the slingshot's right + its width + a gap, per breakpoint). Desktop keeps
    it at the bottom centre. How to Play calls it "the Poké Ball button beside it". Measured in the pane at
    852×393, 667×375 and 1024×768: the chip ends 10–12 px left of the slingshot, centres within 1 px.
  - Code: `useSlotHold`, `SlotTipCard`, `ItemPouch`, `usePouch` in `HUD.tsx`; `slotTip` in the store; the key
    hold in `CameraRig.tsx`. Checked in the pane at desktop, 844×390 (phone) and 1024×768 (tablet) sizes with
    touch switched on by hand, on Level 1 and Level 3. Not checked: a real phone or tablet, a real finger.
- Code: `data/berries.ts` (sets, rules), `engine/sim/berries.ts` (`BerrySystem`, store-free; covered in
  `npm run sim`), `GameSession.useBerry/handleBerryEvents/syncBerryHud`, `render/env/BerryLayer.tsx`.

---

## 8b. The treasure chest — a guarded loot cache at the heart of the reef (L1/L2)

Berries buy time once the Poké Balls run out; the chest buys *catches*. One chest per solo dive rests at
the coral centre (the world origin: the "heart of the reef"), jittered a few metres, never within 24 m of
the trainer's start (L1 starts in that zone; L2 starts 80 m away in the open reef). Two of the level's
schools are re-anchored 12–16 m from it on the far side from the start (just past the 7 m proximity rule for
a trainer on the chest), so the chest is always in company.
No chest in L3/L4.

### Guardians
- A **shiny Blastoise and a shiny Feraligatr** (`CHEST.GUARDIANS`) patrol the chest, each in its own
  memberless `chestGuard` group anchored on it (so `guardianThink` gives them orbit, leash and watch for
  free). No entourage — Feraligatr's Totodile court would muddle "catch both". They never respawn
  (`Entity.chestGuard` skips the predator respawn queue in `knockOut`/`capture`), do not count toward
  the level's two shiny pack leads, and do not intercept passing predators (they guard the chest, not the
  reef — otherwise two shinies thinned the posse and blew the sim's predator-pressure budget).
- **Aggro**: while either guardian stands, a trainer within `AGGRO_R` (15 m) of the chest is attacked —
  `Ecosystem.chestAggro` re-arms both into `retaliate` every half second, so the fight lasts as long as
  the trainer stays; `retaliateThink` lunges, casts and leashes them back. The leash is
  `GUARD_RADIUS + GUARDIAN_LEASH = AGGRO_R` (a check enforces it) so they do not ping-pong at the edge.
- **Unlock**: both guardians caught (solo levels catch anywhere, so a Master Ball or a patient Ultra Ball
  does it; the laser is inside the chest, so it cannot help here). Then the reef takes over: while the trainer is within `SWARM_TRIGGER_R` (12 m), every non-boss wild within `SWARM_R`
  (25 m) of the chest turns on them in a staggered ripple every 2.5 s (`chestSwarm` event → "The reef
  defends the chest!"). The swarm stops recruiting once the chest is looted.
- **Pacing — the chest's own rules** (`CHEST.GUARD_CAST_GAP` 2.5 s, `SWARM_CAST_GAP` 1.5 s, `HIT_CAP`
  guard 15 % / swarm 12 %): whoever casts at a trainer within `SWARM_R` of the chest — guardians, schools,
  a hunter sniping from outside the ring — shares ONE gap and a lower per-hit cap, keyed off the *trainer's*
  distance to the chest, and it outlives the loot. Without it two shinies at 38 a hit killed in six seconds
  and the schools (which the predators' 4 s gap never covered) landed 17 hits in four. Measured: the guarded
  approach costs ~15 HP per 2.5 s; an 8 s dwell under the swarm costs ~60 HP from full — a fight, not a wall.
  The floating damage number now shows the post-cap amount.

### Opening (`ChestSystem`, store-free, covered in `npm run sim`)
`locked → unlocked → opening → open → looted`. Two ways to open an unlocked chest:
1. **Dwell**: stay inside a column 3 m wide and 4 m tall above the chest for **8 s** (a gold ring with a
   countdown sits on the crosshair). Drifting off drains progress at 0.5 s/s rather than resetting it.
2. **Five Master Balls**: the chest is an obstacle sphere, so balls bounce off it; `BallSystem` emits
   `chestHit` once per ball and only Master Balls on an unlocked chest count ("3 / 5" floats up). Other
   balls and a locked chest are rejected with a toast. Hits persist for the dive.
Opening plays the lid animation (`ChestLayer`, 0.8 s, hinged at the back) with a sparkle burst, a gold
pointer leads back to it within 60 m, and reaching it (2.6 m) **collects everything at once**.

### Loot (random **two to four of four** — USER RULING 2026-11-22, was always two — keys **G H J K**, loot bar above the berry bar)
| Key | Item | Effect |
|---|---|---|
| G | **Ball Launcher** | Its own magazine 10 Poké · 5 Great · 4 Ultra · 3 Master. Fires at **2× speed** (≈ 2× range under the exponential drag) with a **2× hit radius**. Never touches the bag, never starts the restock. Auto/pinned ball choice reads the magazine while equipped. |
| H | **Catch Laser** | 20 hitscan rounds (15 until 2026-12-02), 45 m. Each shot takes 1/N of max HP by evolution stage (N = 1/2/3, `laserFraction` rounds up so N shots always finish). The finishing shot **captures** (`Ecosystem.autoCapture`, `by: 'laser'`): collection, mission credit, "Lasered! Caught X". Bosses, companions and the ferry are immune. It is **electric**: a jagged yellow-white arc that re-shapes 48×/s with a pale-blue glow rod, a muzzle flash and impact sparks (`LaserFx`), an electric crack for a sound. |
| J | **Restock Timer** | **Two charges**, each taking **30 s** off a Poké Ball restock (60 → 30 s, 75 → 45 s, never under 10 s). Charges spend themselves on restock starts — nothing to arm — and **stack**: two timers are four shorter restocks. J during a restock spends a charge on it right now (30 s off what is left, once per restock); J otherwise just reports the charges. |
| K | **Blue Heart** | **+2 lifelines**, up to `PLAYER_LIVES_MAX` (6); refused (and kept) at the cap. The hearts row grows past four. |

- G/H **toggle** the weapon (`session.fire` dispatches hands / launcher / laser); pressing the equipped
  key puts it away, and an empty weapon drops back to hands on its own. Desktop: left click fires; a
  **weapon panel** to the right of the ball chip shows the magazine or rounds. Touch: the launcher takes
  the slingshot's place (same drag-to-aim, always full power); the laser fires at the crosshair the
  moment it is touched. The lock-on (`slingHot`) follows the launcher's speed/radius or the laser's ray.
- **The bag is the save's** (`SaveData.loot`, written whenever it changes): loot survives heart losses,
  resumes, level completion and later dives — everything found stacks (a second launcher tops up the
  magazine). `chestLooted` on the run keeps a resumed run from opening the same chest twice. Consequence:
  replaying a level re-rolls its chest, so loot can be farmed by replaying L1/L2 — accepted for now.
- **In hand**: an equipped launcher or laser is drawn in first person in the lower right of the view
  (`WeaponView`: procedural models riding the camera, swim bob, recoil on every shot, muzzle glow on the
  laser, drawn over the world). The laser's bolt leaves that muzzle.
- Code: `data/chest.ts` (rules, loot table, keys), `engine/ecosystem/generator.ts` (placement, near-chest
  schools, guardians, the obstacle clearing), `engine/world/Ecosystem.ts` (`chestAggro`, cast-gap bypass,
  laser capture), `engine/sim/chest.ts` (`ChestSystem`), `engine/sim/balls.ts` (`chestHit`, `hitMul`),
  `GameSession.fire/throwBall/fireLaser/useLoot/handleChestEvents/syncChestHud`, `render/env/ChestLayer.tsx`,
  `render/fx/LaserFx.tsx`, `scripts/lootIcons.mjs` (the 32×32 icons, `npm run icons:loot`).

---


### The stray reef drop (USER RULING 2026-11-22)
On one dive in five (`CHEST.REEF_DROP.CHANCE` 0.2, rolled once per dive, resumed as-is via `CurrentRun.lootDrop`) one
random chest item washes onto the sand 6–120 s into the dive exactly as a berry does: same placement (`placeOnSand`,
shared with the berries), same 2.2 m pickup radius and 50 m pointer range, drawn by `BerryLayer` with the shiny glow
pulse in the chest's gold, a gold HUD pointer (the open chest's own pointer wins while both show), a `chest`-channel
"X washed onto the reef" toast on landing and "X acquired" on pickup, and the item stacks into the persisted bag like
chest loot. L1/L2 only (the chest levels).

### Wild pace on the solo levels (USER RULING 2026-11-22)
L1 and L2 "felt slow": `COMBAT.WILD_PACE` multiplies a wild's speed per level — predators ×1.5, curious explorers
×1.3 on L1 and L2 (cruise and burst alike, via `Entity.spdBase`, on top of a shiny lead's own multipliers; nothing on
L3/L4, where the elite ×1.2 and hunter ×1.2 already apply). A Sharpedo now cruises at 5.3 m/s and rushes at 16 m/s
against the trainer's 5.5 / 9.5; a Starmie bursts at 9.6 m/s. Side effect, accepted: faster predators also catch
more fish — the sim's reef-wide predator move hits on L1 rose from under 220 to ~255 per 5 min, so its budget cap is
now 300 (schools are reinforced on KO pressure, so the reef stays populated).

**Phones and tablets: L1/L2 predators at half pace (USER RULING 2026-12-21).** On a small screen the trainer could not
tell which predator was closing in before it had reached and killed them. `COMBAT.WILD_PACE_TOUCH` (predator ×0.5 on
L1 and L2) multiplies on top of `WILD_PACE` at spawn when the dive runs on a touch device (the UI store's `isTouch`,
which App.tsx sets from `(pointer: coarse)` / touch points; the real dive passes it to the Ecosystem as the
constructor's `{ touch }` option, the menu demo and the dojo do not). So a phone's L1 Sharpedo cruises at ×0.75 of its
base instead of ×1.5 — half the desktop pace, cruise, burst and hunt alike. Curious explorers, bosses, companions and
L3/L4 are unchanged, and desktop keeps the 2026-11-22 pace. Sim check "touch pace" asserts the ×0.5 / ×1 ratios.

### Attract mode is peaceful · fewer bubbles on touch (USER RULINGS 2026-11-22)
The homepage reef (`startDemo`) sets `Ecosystem.peaceful` and `SkyLife.peaceful`: no proximity hostility, no
retaliation at the camera, no chest guard or swarm, no dives at the camera — predators still hunt fish and
guardians still stand off, so the reef stays alive without looking hostile (measured: 0 retaliations / hits /
dives at the camera in 120 s, against 36 / 46 / 27 with the flag off). Phones and tablets draw a third of the
bubble particles (`Scene.tsx`, 0.07 × the quality's particle budget vs 0.22 on desktop): the full cloud hid the
reef and the sky there.

### Bottom dwellers dig, ambush and lunge (USER RULING 2026-11-23)
The solo floor Pokémon (Krabby, Kingler, Shellder, Staryu, Omastar, Toxapex…; entourage members and the chest's
guardians keep their own routines) got three habits, all dialled in `COMBAT.BOTTOM`:
- **Burrow** — at rest, 35 % of rest cycles end in a dig instead of a crawl: the dweller opens a hole in the sand
  (small ×0.9 or big ×1.6 its size, 40 % big) and hides in it for 5–10 s. Under the sand it is **unseen** (sprite
  sunk and faded), **out of the spatial hash** (no ball, laser, lure, prey pick or move reaches it) and pinned below
  the floor. `BurrowLayer` draws the hole as a dark disc that fades back to sand 1.5 s after it climbs out; the
  `burrow` eco event carries `dig` / `emerge` for the sand puffs and the `Audio.dig` scrape.
- **Ambush** — a Poké Ball that FAILS on one no longer makes it flee: `Ecosystem.breakOut` calls `startAmbush`, it
  digs in on the spot and tunnels under the sand toward the trainer's footprint at **×1.5 speed with ×1.5 Attack**
  for 10 s (`spdMul` through `Entity.burrow.ambushT`, Attack through `atkStage`), a pale mound and a trail of sand
  puffs marking its path. Inside 2.5 m (+ half its size) it **erupts** and strikes — the retaliation lunge, boosted —
  with a `hunt`-channel warning ("Krabby dug in!") at the dig. Past 45 m or after 8 s it surfaces empty-handed and
  crawls home. Never on the peaceful homepage reef. **The ambush burrow stays open for ten minutes**
  (`AMBUSH.HOLE_SECONDS`) after the digger leaves — the reef visibly remembers the attack — and is saved with the
  run (`CurrentRun.holes`, restored by `Ecosystem.restoreHoles` on resume, counting on from where it was). Holes
  live on `Ecosystem.holes`, not the digger: a resting dweller's hole closes 1.5 s after it climbs out and is never
  saved while occupied (the digger would not be there on resume); at most 48 holes are kept.
- **Vicious lunges** — every 10–15 s (the ruling's "10-15ms" read as seconds) a dweller lunges at the nearest wild
  or the trainer within 20 m at burst ×1.25, casts once on reach, and gives up after 6 s. **Only the mission-target
  dwellers lunge at wilds; the ambient extras lunge at the trainer alone** (USER RULING 2026-11-23 — they are there to
  be dangerous to the player, not to thin the reef). Its own entourage,
  companions, bosses and anything under the sand are never targets; the trainer only when huntable and past the
  opening grace. Lunges and ambush strikes at the trainer share the predators' reef-wide 4 s cast gap, so a ring of
  Krabby cannot kill in two seconds.
- **8–12 extra dwellers on L1/L2** (`spawn.ambient.extras.bottom` is a range rolled per dive): ambient solos drawn
  from species the level is not already fielding, never mission targets — they exist to make the reef lively and
  dangerous to the trainer (they never lunge at wilds, see above). Sim (L1, 5 min, 24 dives): 8–12 extras from 18
  species; reef-wide predator move hits ~255 → ~305 per 5 min (the mission dwellers' lunges at neighbours are the only
  new source), so the sim's budget cap moved 300 → 340.

**Engine note (perf):** the seven new per-entity fields live in ONE nested object, `Entity.burrow`. The spawn literal
in `Ecosystem.spawn` must stay under 128 top-level fields — past that V8 drops the literal off its fast path and
every property read on every entity slows: the headless sim went from 0.13 to 0.27 ms/step with seven flat fields
and back to 0.13 with the packed object. Add future per-feature state the same way.

## 9. Companions, duels, and the L3/L4 boss arc

### Party
- Mission brief for L3/L4 shows a **party picker**: choose up to **6** species with `caught > 0` in the
  collection. **2 are active** in the reef; 4 reserves. KO'd companions are **out for the level**; the
  player swaps reserves in via a party bar / pause. The L3 party is pre-filled for L4 as a convenience, but
  the **L4 picker allows a completely fresh selection of 6** (important after L3 losses).
- Persistence: `save.party = { speciesIds: string[] }` (schema bump + migration in `src/persistence/`).

### Companions in the reef
- Active companions swim in formation beside/behind the camera (left & right offsets, spring-damped), using
  **back sprites** — vendor `showdown/back/<dex>.gif` for the full roster to
  `public/sprites/pokemon/back/` (front sprite mirrored as fallback if a back GIF is missing). During a
  duel they turn and use their **front** sprites.
- Companion stats: same normalized pipeline. Companion kits: **two damage moves** (§4 replacements).
- Companions auto-defend: a predator or retaliating wild that hits a companion gets dueled back.

### Aiming — exactly like a Poké Ball
The crosshair is the aim for everything. Pressing a companion move key/button fires that companion's move
**along the camera ray**: a projectile that hits the first Pokémon on its path (same collision routine as
`BallSystem`). No pre-selected targets, no lock-on UI — if you can hit it with a ball, you can hit it with
Bubble. Bindings: slot 1 `Q`/`F` (moves 1/2), slot 2 `Z`/`V`. Touch gets one **attack circle** instead
(joystick-sized, right thumb, where the slingshot sits when surfaced): each tap does what the desktop
click does — fires the best ready companion move at the crosshair's wild — so tapping again and again
walks through every available move while they go on cooldown. Wilds attack fast; four separate move
buttons were too slow to hit on a phone. The circle glows red when it has a target, shows the count of
ready moves, and forgives aim: once the team has a quarry, taps keep firing at it while it is alive and
within 45 m even if the crosshair has drifted off. The two companion cards stay as a compact readout
(move tiles with cooldown arcs, HP, who is dueling); tapping a tile still casts that one move. Desktop
is untouched.

### Duel (1v1 lock-in)
```
companion move HITS wild X          ──►  DUEL(companion, X)
DUEL loop (both entities in state 'duel'):
  · pair circles at 3–5 m (orbit steering, speed from SpeedNorm)
  · each casts automatically whenever its move cooldown is ready (async — 3s/5s/7s rhythms interleave)
  · player may still aim/cast manually (resets that move's cooldown rhythm) or recall (R / recall button)
DUEL ends when:
  · X faints  → sinks slowly for 8 s · catch probability ×3 while fainted · then recovers at 20 % HP
               and flees (never removed — mission targets are never lost to your own team)
  · companion KO'd → returns to ball animation · out for the level · swap prompt (reserve picker)
  · X flees (fear roll at <25 % HP) · player recalls · or separation > 40 m
```
Cap: ≤4 concurrent duels (2 companions + 2 auto-defenses); further hits queue as plain retaliation.

### Level 3 — The Night Reef (boss: Dondozo + Tatsugiri)
1. **Phase 1 — Catch**: mission "Catch 6 Stage 1–2 Pokémon" (pool guaranteed by spawn config: Seadra,
   Seaking, Lanturn, Octillery, Lumineon, Dewgong, Kingdra…; count randomized 5–7 per seed).
2. **Phase 2 — Boss**: objective arrow points to the dark-reef cave. **Dondozo + Tatsugiri** (commander
   duo — Tatsugiri buffs/casts from beside Dondozo's head) at **×2 MaxHP and ×2 AtkEff**. Defeat both
   (a successful capture also counts as "defeated"). Boss HP bars at top; level complete on both down.

#### The commander duo — Pokédex lore (`COMBAT.COMMANDER`)
- **Commander's Order.** Tatsugiri calls every Dondozo charge: an order cue (talk mark, flash, cry, toast
  "Tatsugiri gives the order!") fires as the wind-up starts, and while the commander lives the charge gap is
  `ORDER_CHARGE_MULT` 0.5 × `chargeEvery`. KO or catch Tatsugiri first and Dondozo is **lost without its
  commander**: charge gaps × `DUMB_CHARGE_MULT` 1.6, lunges aimed up to `DUMB_AIM_ERR` (26°) off, brawl speed
  × `DUMB_SPEED_MULT` 0.75, and every ~`DUMB_WANDER_EVERY` 9 s it swims off toward nothing for
  `DUMB_WANDER_FOR` 3 s. Measured: every charge called, 16.7 s between charges commanded (10 s gap + the 6.3 s charge) vs 35.9 s leaderless.
- **Feigned Weakness.** From `BAIT_FIRST` 14 s, then every `BAIT_EVERY` 35 s, Tatsugiri drifts
  `BAIT_DIST` 10 m out toward the nearest prey and floats limp for `BAIT_FOR` 9 s; its HP bar stays up and
  LIES (`HealthBars` shows `BAIT_FAKE_HP` 12 %). Dondozo lurks `LURK_BEHIND` 8 m on the far side and holds
  its charge. A trainer or companion within `BAIT_TRIGGER_R` 6 m springs the ambush: a charge at the biter
  with the telegraph cut by `AMBUSH_TELEGRAPH_MULT` 0.5 ("It was a trap!"). Nobody bites → it retries sooner.
- **Mouth Shelter.** Under `SHELTER_HP` 40 % Tatsugiri darts into Dondozo's mouth (`shelterT`): carried
  inside it every frame in `integrate`, invisible (`PokemonLayer` alpha 0), no HP bar, untargetable
  (`MoveSystem.targetPos` → null, `applyDamage` ignores it, companion orders and duels on it drop). Dondozo's
  charge **recovery** flushes it out (`bossShelter` events) for `EXPOSE_FOR` 6 s, then it hides again if
  still under 40 %. Punish the big fish to reach the small one.
- **Glutton's Gulp.** Under `GULP_HP` 50 %, every `GULP_EVERY` 25 s, Dondozo inhales for `GULP_FOR` 4 s:
  reef wilds within `GULP_PULL_R` 12 m are dragged toward its mouth (knockback outside the cruise clamp),
  anything smaller than 60 % of its size that reaches the mouth is swallowed whole (removed at once, no
  body) for `GULP_HEAL` 6 % of max HP each, up to `GULP_MAX` 4 per gulp — companions, bosses, mission
  targets, ferry riders and sky Pokémon are never food. Nothing edible within `GULP_RADIUS` 30 m → "Dondozo
  snaps at empty water", retry after `HUNGRY_RETRY` 12 s. Lure or scatter the schools and it starves.

### Level 4 — The Deep Trench (bosses: Wailord, then Kyogre)
#### Basculegion, the first wave — Pokédex lore (`LEGION` in combatConfig)
- **Souls of the Fallen.** `Ecosystem.fallen` counts every reef Pokémon KO'd on the dive (swallowed ones too).
  When the fight opens Basculegion takes `SOULS_PER_KO` 0.5 wisps per fallen, between `SOULS_MIN` 2 and
  `SOULS_MAX` 8: each is +`SOUL_HP` 4 % max HP at once, and is spent at the end of a charge for an extra Wave
  Crash — the move itself, thrown at once as it comes out of that charge's recovery (its cooldown is waived),
  with the next charge on its usual gap. The wisps orbit it (violet halos in `PokemonLayer`, one fewer per soul
  spent). The posse and the raids feed the boss: a quiet reef means 2 wisps, a slaughtered one 8 (+32 % HP,
  eight extra Wave Crashes). *Until 2026-12-23 a soul bought another CHARGE 0.8 s later (`SOUL_RECHARGE`,
  removed) — see "Bosses never stall" below.*
- **Last Respects.** A companion downed in the fight is absorbed (`knockOut`, partner): its next attack —
  move or charge — hits `RESPECT_ATK` +50 % harder per soul absorbed (up to `RESPECT_MAX` 3) within
  `RESPECT_WINDOW` 30 s; the bonus rides one attack and is spent. The first three companions absorbed in a
  fight also add a wisp each — capped, because uncapped every downed companion bought another Wave Crash that
  downed the next one and the souls never ran out (the sim's L4 fight stalemated at 11 wisps). Toast "Last Respects". Send the next
  companion fast or it snowballs.
- **Upstream Surge.** From `SURGE_FIRST` 10 s, every `SURGE_EVERY` 22 s, it drives a current down a lane
  toward its focus (`SURGE_LEN` 45 m long, `SURGE_WIDTH` 9 m to each side) for `SURGE_PUSH_FOR` 3 s. The
  trainer in the lane is accelerated back at `SURGE_PUSH` 16 m/s² (14.6 m in the 3 s, measured live) and
  companions are carried back at `SURGE_PARTNER_PUSH` 9 m/s per frame — unless **braced**: a reef rock within
  `BRACE_REACH` 4.5 m stands between them and the boss (a companion within 8 m of a braced trainer is braced
  with them). The reef-wide current spikes for the push, then Basculegion rushes down the same lane with no
  further telegraph — the current was the telegraph.
- **Bosses run only their own AI**: `maybeRetaliate` now ignores bosses. A predator-type boss used to be thrown
  into the generic retaliation by every companion hit, which broke its charge mid-lunge so the charge timer
  never reset — Basculegion charged every ~7 s instead of its tuned 18 s.

#### Wailord, the second wave — Pokédex lore (`FLOAT_WHALE` in combatConfig) (USER RULING 2026-12-23)
The rulings, in the user's words: Wailord "looks like a sitting duck waiting to be killed by the L4 companion team" — "make Wailord
agile so it attacks its moves every 3 s", "replace Body Slam with a Sp. Atk move so its range is farther", "quick and difficult
to kill". Why it was one (measured before the change, the party and timing of the table below): it died in 2–3 s of focused
fire with no companion lost. It was the second-slowest boss, held 12 m out and wobbled in place, only one of its two moves reached
from there (Body Slam: 3.5 m), it was the biggest target in the game, and a 4 s recovery followed its one charge.
- **The kit.** Water Spout (kept) + **Hydro Pump** in place of Body Slam: its own level-up move, special, 14 m (the longest
  Water reach in the game, level with Origin Pulse). A Wailord caught from now on carries both; one caught earlier keeps the kit it
  was caught with, so `bodySlamBoss` stays in the move table.
- **The Float Whale** ("Float Whale Pokémon", 14.5 m and only 398 kg; Wailmer "bounces like a ball"; it learns Bounce). In the
  fight it swims at `PACE` 1.7 × a boss's cruise (5.58 against Kyogre's 5.40) and closes at `BURST` 2.2 × its burst, turning
  with `AGILITY` 1.3 (a reef giant: 0.22). It never holds a range: it **circles** its prey at `ORBIT_R` 10 m and casts on the
  move (no wind-up brace). The whale thinks every frame, not at the 10 Hz think rate — its timings are real seconds.
  - **The 3-second rule** (`CAST_EVERY` 3): never longer without an attack — a move, a breach's crash, a ram, a Bounce, a gulp
    charge. `CAST_GAP` 2 s is the least time between two casts (so the two moves alternate); past `CAST_EVERY − CAST_SLACK`
    (2.1 s) a cooldown is waived; a prey out of reach hands the cast to whoever of the team is in reach; a big attack starts
    right after a cast. Measured: worst gap 2.33 s alone with the trainer, 2.72 s against a party.
  - **Chasing prey** (Sapphire: "when chasing prey…"): its prey is the most wounded companion within `CHASE_R` 25 m.
  - **Bounce**: with `CROWD_N` 2 companions within `CROWD_R` 9 m of its hide, or `CROWD_DMG` 8 % of its max HP lost inside
    `CROWD_WINDOW` 3 s, it springs `BOUNCE_DIST` 15 m up and away in `BOUNCE_FOR` 0.8 s; the launch throws everyone within
    `BOUNCE_REACH` 5 m of its hide back (`BOUNCE_DMG` 12 % of a companion's max HP). At most every `BOUNCE_EVERY` 8 s. A
    bolt in flight misses it.
  - **Too big to be held**: a Whirlpool cannot spin it and a stun or freeze on it is cut to `STUN_CAP` 0.4 s.
- **Breaching Shock** (Black 2 / White 2, X, Sword: "it can sometimes knock out opponents with the shock created by breaching and
  crashing its big body onto the water"). Its charge: the usual 1 s glow (still circling, still firing), a run for the surface
  at charge speed, a leap `BREACH_HEIGHT` 6–9 m clear over `AIR_FOR` 1.4 s (launched `BREACH_SPAN` 10 m short of the spot
  above its prey), the crash. The shock is a ring (`Ecosystem.shocks`) spreading at `SHOCK_SPEED` 22 m/s to `SHOCK_R` 30 m:
  full force within `SHOCK_FULL_DEPTH` 8 m of the surface, **nothing below `SHOCK_SAFE_DEPTH` 18 m**. At full force the
  trainer takes a charge hit, a companion `SHOCK_DMG` 25 % of its max HP and `SHOCK_STUN` 1.5 s of stun. Whoever is under the
  falling body takes the full charge hit at any depth. Under `DOUBLE_HP` 50 % it breaches twice, the second after 0.45 s.
  Counter: dive.
- **The beat: a breach every 6 s, and a charge at the team after each** (USER RULING 2026-12-23, after playing it: "I loved
  the sea surface breach animation… Keep it every 6 seconds so it does it constantly. Also, increase its charge towards the
  companion team more."). A breach's wind-up starts every `BREACH_EVERY` 6 s, start to start (until then breach and sounding
  took turns on a 5–8 s gap: one breach about every 20 s). What follows each crash:
  - **the charge at the team** (new): `RUSH_AFTER` 0.7 s after the crash (defences softened for that moment) it drives straight
    at its prey at its charge speed (`RUSH_SPEED` ×1) and through, `RUSH_PAST` 6 m past it or `RUSH_MAX` 1.3 s. It follows a
    companion until its body reaches it; at the trainer (no companion left) it is a straight line, so they can swim out of it.
    Every companion in its lane takes `RUSH_DMG` 30 % of its max HP and is thrown aside; the trainer in the lane a third of a
    charge hit. The same charge is how it comes back when a gulp or a charge has carried it out of its moves' reach
    (over 20 m from its prey with a breach or an attack due) — it no longer just swims back;
  - every `SOUND_NTH` third crash, **the sounding** instead (below): it goes down on the breath it just took;
  - hungry, with a herd in front of it: `BREACH_RECOVERY` 2 s softened (the window to break the ball), then **the gulp**. If
    the ball is broken in that window it charges the team at once.
  A breach that is due goes before a Bounce. Measured alone with the trainer: 20 breaches in 120 s, one every 6.0 s
  (5.9–6.1 s), the pattern `BRBRBS` repeating. In a real fight (Browser pane, six dives, 22 crashes): one every 5.9 s on
  average — 5.2–6.8 s apart as a rule, two at once under half HP, and 7.6–8.4 s when a gulp or a Bounce-and-charge-back
  falls in between. The first crash comes about 5 s into the fight.
- **One Breath** (Emerald: "it breathes through nostrils that it raises above the sea"; Diamond / Pearl: "it can dive to a depth
  of almost 10,000 feet on only one breath"). The breach is its breath, so breathing never stops it; every third breach it goes
  straight down on that breath, a **sounding**: `SOUND_FOR` 2 s as a black silhouette sliding over the sand beneath its prey (the lair
  shadow; untargetable through `shelterT`, the path Tatsugiri's shelter takes), the spot locked `RISE_WARN` 1 s ahead, then
  straight up at `RISE_SPEED` 30 m/s — its own Dive — for a charge hit on whoever is still in the column (about 6 m across).
  (Until the 6-second beat the two alternated on the boss's usual charge gap.) Counter: swim out of the column.
- **The Herd and the One Gulp** (Sapphire: "it herds them by leaping out of the water and making a humongous splash";
  FireRed / LeafGreen: "it herds prey in a pack then swallows the massive school in one gulp"). A breach — one every `HERD_EVERY` 18 s at most, so the meal is as
  rare as it was when breaches were ~20 s apart, and never the one before a sounding — drives up to
  `HERD_MAX` 10 edible reef wilds within `HERD_R` 30 m into a ball `HERD_AHEAD` 10 m ahead of it, held `HERD_HOLD` 5 s.
  Under `GULP_HP` 60 % its recovery ends in a charge through the ball: up to `GULP_MAX` 5 swallowed for `GULP_HEAL` 6 % of
  max HP each — Dondozo's figure; 4 % until the 2026-12-23 "make it harder" pass (Dondozo's food rule; never a Wailmer), and a companion in the lane takes `GULP_BODY_DMG` 30 % and is thrown
  aside. A fed Wailord's Water Spout is stronger (its power follows its HP share). Counter: break the ball — a companion's
  move on a herded Pokémon, or the trainer swimming within `HERD_BREAK_R` 4 m of it — and it gets no meal and loses no time.
- **The Pod Answers** (Sapphire: "with others in its pod"; Ultra Moon: "when a small Wailmer is attacked by Sharpedo or Dhelmise,
  its whole pod protects it"). Once, under `POD_HP` 50 %: a **Noble Roar** (companions within `ROAR_R` 25 m hit at
  `ROAR_ATK` ×0.8 for `ROAR_FOR` 10 s) and `POD_SIZE` 2 Wailmer from the open water, plus one reef Wailmer if any is within
  80 m. They hold between the whale and the team, bobbing, and slam a companion that comes within `POD_SLAM_R` 7 m. A
  companion that hurts one buys Wailord's next move at once: cooldown waived, aimed at the culprit, `PROTECT_ATK` ×1.3
  (`PROTECT_KO` ×1.5 if the Wailmer was taken) — one move, no stacking. The pod never locks a duel. When Wailord falls they
  calm down and swim off.
- **Hard to kill** ("the biggest of all Pokémon"; base HP 170). `BOSS_TUNING.wailord.hp` 2 → 3.5 → 3.75 (see "Harder" below), its defences as soft as
  ever. **Amnesia** (level-up learnset): the first time it drops under `AMNESIA_HP` 40 % its Sp. Def armour band refills and
  its Sp. Def is × `AMNESIA_SPDEF` 2 (the games' +2 stages; 1.5 at first) for `AMNESIA_FOR` 20 s — physical attackers are the answer for those 20 s.

Drawn by `WhaleFx` (the foam ring on the swell with a pressure curtain hanging under it that is gone by 18 m, the bubble
column and the mark on the sand, the herd's rings, the Amnesia shell) and `PokemonLayer` (the body follows its path through the
leap, Bounce, gulp charge and ram; the sounding silhouette). Sound: the charge alarm on the wind-up and the warning, splashes
and the breach on the crash and the ram, `Audio.nobleRoar` and `Audio.sounding`. The toasts are written but ride no channel
(2026-11-18 notification ruling), as Basculegion's and Dondozo's are.

**Measured** (2026-12-23; the real game session in the Browser pane, six dives each; party Kingdra, Gyarados, Lanturn, Starmie,
Blastoise, Feraligatr fielded two at a time with the game's own focus fire and reserve timing; the trainer kept out of harm):

| Boss | Beaten | Fight length | Companions lost |
|---|---|---|---|
| Basculegion | 6 of 6 | 13 s | 0.8 |
| Wailord before (headless, same party) | 5 of 5 | 2–3 s | 0 |
| Wailord, first tuning (hp ×3.5, gulp 4 %, Amnesia ×1.5) | 5 of 6 | 19 s | 4.5 |
| Wailord, "Harder" (below) | 2 of 6 | 23 s | 5.3 |
| **Wailord now (the 6-second beat and the charge)** | **3 of 6** | **22 s** | **5.3** |
| Kyogre | 0 of 6 | 27 s (the party is wiped) | 6 |

**Harder (USER RULING 2026-12-23, after reading the first numbers: "Make it harder").** Three dials moved, two of them ones a
player can answer:
- `GULP_HEAL` 4 % → 6 % per swallowed Pokémon (a full gulp is now 30 % of its HP back). Answer: break the ball.
- `AMNESIA_SPDEF` ×1.5 → ×2. Answer: physical attackers for those 20 s.
- `BOSS_TUNING.wailord.hp` ×3.5 → ×3.75. No answer; it is simply bigger.
Headless, ten seeds, the same automated party (which answers neither): down in 6 of 10 → 2 of 10, 21 s → 23 s, 4.6 → 5.7
lost, 21 % of its HP left on average when the party runs out. Each dial alone: hp ×3.75 → 4 of 10; gulp 7 % → 4 of 10;
Amnesia ×2 → 3 of 10; hp ×4 → 3 of 10; hp ×4.5 → 0 of 10; Bounce every 6 s instead of 8 → no change (left at 8). In the
real session (table above) the four lost fights left it at 17–56 % HP; Kyogre's six left it at 30–69 %, so Kyogre is
still the harder fight. A player who breaks the ball and brings physical attackers through the Amnesia faces roughly the
hp ×3.75 fight alone.

**The 6-second beat did not change the difficulty on purpose, and barely did** (same party, same six dives: 2 of 6 → 3 of 6,
23 s → 22 s, 5.3 lost both times; headless ten seeds 2 of 10 → 1 of 10 with 28 % of its HP left instead of 21 %, inside the
noise of ten fights). The charge's own damage is not what moves it: `RUSH_DMG` 0.3 / 0.2 / 0.12 all gave 1 of 10. Found on the
way: Amnesia ran out late when its 20 s ended during a leap or a sounding (the timer was only read between them) — it is read
every frame now; and the sprite layer kept a batch on a freed texture when a dive was prepared twice with the scene mounted
(the test recipe does that, the game's own flow remounts the scene) — a batch is rebuilt when its sheet changes.

The headless version of the first tuning (`npm run sim`, ten seeds): Wailord down in 6 of 10 at 21 s with 4.6 lost,
Kyogre in 3 of 10. Honest notes:
- **The plan's "2–3 minute fight" was not reachable** and was dropped: no boss fight in the game lasts that long. Any boss move
  lands on the 55 % per-hit clamp, so a party of six is spent in about 25 s whoever it faces — Wailord's toughness is
  therefore tuned by how much of it is left when the party runs out (`hp` is the dial; ×4 made it as hard as Kyogre).
- **"Catch the Wailmer instead of hitting them" does not exist on Level 4**: companion levels have no Poké Balls, and a wild
  knocked out by the team IS the catch. The pod is a screen and a trade — hitting through it costs one answered move — not a
  prohibition. A ball landing in the herd breaks it only where balls exist (not on Level 4); a companion's move does it here.
- **The protect bonus is mostly a retarget**: a boss move already sits on the per-hit clamp, so ×1.3 rarely changes the number;
  what the player feels is the waived cooldown and the whale turning on the culprit.
- A caught Wailord fighting as a companion has none of this; it only gains Hydro Pump (new catches).
- Checks: `npm run sim`, block "Wailord — the Float Whale" (eleven checks: kit and pace, the 3-second rule alone and against a
  party, wounded-first prey, Bounce, the shock by depth, herd and gulp fed / broken, sounding hit / dodged, pod and protect,
  Amnesia, unholdable). `npm run sim:hash` is unchanged on all four levels (its Level 4 run fights Basculegion).
- Not checked: a real phone; the fight by a human hand (the numbers above are an automated party).

1. **Phase 1 — Catch**: "Catch 5 Stage 2 Pokémon" (Kingdra/Gyarados-class spawns, duplicates allowed).
2. **Phase 2 — Wailord**: a marked site far across the open water. On approach: **strong currents** (a
   radial current field pushes player, companions and fish; particle streams), wilds scatter reef-wide.
   Defeat Wailord (×3.75 MaxHP, ×2 AtkEff since 2026-12-23; it fights by the Float Whale lore above).
3. **Phase 3 — Kyogre**: trench marker in the deep zone. On arrival: currents + **5-second camera shake**,
   water darkens, legendary audio. **Kyogre at ×3 MaxHP, ×3 AtkEff, ×3 DefEff/SpDefEff** — a genuine
   multi-minute, full-party fight. Defeat it.
4. **Sea World complete**: special completion screen replaces the normal one — *"Sea World complete! A new
   world is coming soon…"* (celebration + roll-up stats).

**Shiny bosses on demand**: a wave spawns shiny when the level forces it, when the party fields a boss of its own,
when the party sits at the shiny cap (three shinies — water, sky or mixed), or on the 20 % roll.

### Boss behavior — stay agile
**Swagger** (`BOSS_FIGHT_SPEED_MULT` 1.5): while the encounter is on (`bossesActive`), every boss moves
half again as fast — brawl hold speed (species speed × 1.5 × 1.5), the commander's saddle ride, and the
charge lunge (`chargeSpeed` × 1.9 × 1.5). The charge telegraph and recovery windows are unchanged, so the
warning stays fair; a dormant boss in its lair keeps its slow hover. **Attack rate** (`BOSS_ATTACK_RATE_MULT`
2.25 — 1.5 swagger × 1.5 rage, 2026-11-18): bosses attack at 2.25× — their move cooldowns tick at that rate in
`Ecosystem.update`, and every charge gap (the 3–5 s opener, `chargeEvery`, the commander's ordered / dumb gaps
and Basculegion's soul recharge) is divided by it. Telegraph and recovery stay as they were. **Rage**
(`BOSS_ATK_MULT` 1.5): a wild boss's Attack and Sp. Atk are multiplied again on top of `BOSS_TUNING` (2 × 1.5 =
3×; a shiny boss 4.5×), and its charge damage too (trainer 45–60 before the level cap, companions 90 % of max
Hp). Companion boss trophies never get it. Honest note: every boss move already sat on the 55 % per-hit damage
clamp (`MAX_DAMAGE_FRAC`) before the rage — Dondozo's Wave Crash computes to 236 on the trainer and 173 on a
Kingdra by the formula, clamped to the 36/40 level cap and 67 respectively — so the extra Attack changes no
per-hit number today; the 2.25× cadence (a damage move every ~1.3 s with both cycling, charges every 5–14 s) is
what makes the fights harder. Raising the clamp for bosses is the lever if they are still too soft. The commander now rides Dondozo's
charge: while Dondozo is in `charging` (and Tatsugiri is neither baiting nor sheltered) it is carried on its
back every frame in `integrate`, so a faster charge cadence can no longer pull the duo apart. **Shadow in the lair**: until the
trainer reaches the bosses (the 30 m greeting trigger), each one renders as a black silhouette — sprite
status 4 in `PokemonLayer`: no light, depth tint or caustics, a faint violet sheen on its brightest markings
pulsing with `aGlow`, and a deep-violet halo instead of the cyan one. The greeting reveals the true colours.

**Boss armour (USER RULING 2026-11-28).** `BOSS_TUNING` scales the two defences separately: `def` is what physical
moves run into, `spDef` what special moves do (`computeDamage` picks the side from the move's category). Kyogre is
armoured on both sides (×1.5) — a long fight that rewards the hardest hitters instead of another HP doubling —
and Dondozo is a physical wall (Defense ×1.3, Sp. Def ×1), so special attackers (Kingdra's Dragon Pulse, Lanturn's
Thunder, Starmie's Psychic) are the answer to it. Companion boss trophies keep the same armour. The party picker
(`MissionBrief`) prints `Def · SpD` under every roster cell and sorts by either, and the Collection's stat bars show
a boss's tuned defences in gold, so a tank-and-striker pair can be built on purpose. The other dials (`PLAYER_DEF_NORM`
100 as a difficulty knob; shiny Defense instead of HP) are noted but untouched.

All bosses periodically **charge violently** at the player or a companion: telegraph (1 s glow + water
draw-in) → fast lunge along a straight line with wake FX → heavy damage on contact (player 30–40, companion
formula damage ×1.5) → drift recovery (4 s, the punish window). Charge cadence/speed per boss in config
(Dondozo 20 s · Wailord 25 s · Kyogre 15 s). The pre-boss toast advises: *"Stay agile — keep swimming!"*

### Defeat state
If a boss KOs **all** party companions: **defeat animation** — screen desaturates and dims, the player
drifts backward, somber audio sting — then a defeat screen: **"Your team is exhausted."** with
**[Restart this level] [Choose another level]**. No collection, progression or ball loss.
The same screen carries the **lifelines defeat** (§8) on every level, with a heart in place of the moon,
"Out of lifelines" and **[Start Level N over]** — the run's progress is gone, nothing else is.

---

### Notifications (USER RULING 2026-11-18)
Only four toast channels reach the player, on desktop, tablet and phone alike: `ko` (lifeline lost / last
lifeline, team knock-outs incl. laser finishes, bosses defeated), `berry` (every berry toast), `chest` (every
treasure-chest toast, the swarm warning included) and `hunt` ("X is hunting you!"). `Toast.channel` carries
it; `store.pushToast` drops any toast without one, so lore events (ferry, Wishiwashi, Mantine, flocks, boss
flavour, legendaries, restocks, ball catches — the catch card still shows) are silent.

### Boss pacing — the lunge ends where it lands, bosses close in for contact moves (USER RULING 2026-12-04)
The fights felt slow, and the numbers said why: the move cooldowns were never the long pole (5–7 s in data, ticking at
2.25× in a fight, so 2.2–3.1 s). Measured headless over two minutes against a stationary trainer, Dondozo cast 11
times and Basculegion 8 — because (1) a charge's lunge ran its full 1.3 s whether or not it had landed, carrying the
boss 30+ m past the trainer, after which it crawled back at its cruise speed (Dondozo: 1.4 m/s), and (2) the brawl hold
(7 m + 0.6 × size) left Heavy Slam, Crunch and Body Slam out of reach, so three bosses had one usable move. Three
changes in `bossThink` (`COMBAT.CHARGE_LANDED_PAST` 3 m, `CHARGE_OVERSHOOT` 8 m):
- **The lunge ends where it lands** — 3 m beyond whoever it hit, or 8 m past its mark on a miss — and the recovery
  (still 4 s, still the punish window) opens right there. Telegraph and recovery are untouched.
- **Closing in**: when no READY move reaches from the hold, the boss comes in to the nearest ready move's reach and
  drifts back out once it has used it — so the contact move alternates with the ranged one.
- **Back at its burst**: a boss more than 5 m out of position closes at its burst speed rather than its cruise.
- Wailord's `chargeEvery` 25 → 20 (it charged the least). The other gaps and `BOSS_ATTACK_RATE_MULT` are unchanged.
Measured (casts + charges per 120 s, 3 seeds): Dondozo 11 + 9 → 29 + 10, Basculegion 8 + 11 → 35 + 11, Wailord 53 + 7
→ 61 + 8, Kyogre 57 + 10 → 57 + 10 (already fine); every boss now attacks at least every 3 s on average, and
`npm run sim` asserts ≥ 30 attacks in two minutes for each. Hits on the trainer rose with it (the duo's from 112 to 131
per two stationary minutes) — the per-level hit cap (36 / 40) is the lever if that is too much.

### Bosses never stall — the recovery moves, and Basculegion's souls buy moves, not charges (USER REPORT 2026-12-23)
The report: on L4 "Boss Basculegion hangs within 2 s of starting a fight" and "makes a nagging sound repeatedly".
Nothing was frozen in the code; the fight was built to look that way, and the two causes stacked:
1. **The recovery was a statue.** After every charge a boss spent `CHARGE_RECOVERY` 4 s with its heading set to a
   fifth of its own velocity, which decays to nothing in under a second: four seconds dead still, for every boss.
2. **Basculegion's souls chained charges.** Each soul bought another charge 0.8 s after the recovery, and it wears
   two to eight of them, so the fight OPENED on charge (1 s in), statue, charge, statue… Measured live before the
   fix: in the first 22 s it moved only during three half-second lunges, cast no move until 36.5 s, and the charge
   alarm and crash (`Audio.alarm` + `Audio.breach`) sounded every ~7 s — the nagging sound.

Fixes (`bossThink`):
- **The recovery moves** (all bosses): still 4 s, still no attack, still softened defences — the punish window is
  unchanged — but the boss coasts a moment, comes about and circles its mark at `CHARGE_RECOVERY_PACE` 0.5 of its
  fighting pace, settling back to its hold range.
- **A soul buys a Wave Crash, the move**: as the recovery ends the soul is spent, Wave Crash's cooldown is waived
  so it is thrown at once, and the next charge keeps its usual gap. The toast always said "one extra Wave Crash".
- **A charge keeps its tuned speed**: Basculegion's behaviour clip (`IDLE_SURGE` ×2.2) no longer multiplies a boss's
  lunge — it had been doubling it to 57 m/s behind a 1 s telegraph whenever the clip's beat fell on a charge.

Measured after (sim, 120 s, stationary trainer; `npm run sim` now asserts "never stalls" for all five fights):

| Boss | Longest still outside a wind-up | Moves cast by 30 s (first at) | Charges by 30 s | Attacks in 120 s |
|---|---|---|---|---|
| Dondozo | 0.1 s | 4 (8.0 s) | 3 | 44 |
| Basculegion | 0.3 s | 7 (7.6 s) | 3 | 52 (was 35 + 11 at the 12-04 measure) |
| Wailord | 0.3 s | 11 (0.3 s) | 3 | 69 |
| Kyogre | 0.3 s | 15 (0.3 s) | 3 | 68 |
| Primal Kyogre | 0.0 s | 15 (5.0 s) | 2 | 74 |

Live (rendered, with a party): Wave Crash at 7.3 s and 9.7 s, charges at 2, 13 and 24 s (the alarm every ~11 s),
never still for more than 0.9 s. Honest note: Basculegion now attacks more in total, because the seconds it used to
spend standing or re-charging are spent casting — the fight is livelier and somewhat harder on companions.

### No predator tension drone (USER RULING 2026-11-19)
The soundscape's "predator tension" layer — a 41 Hz pulsing sub tone that swelled while a predator hunted the
trainer within 50 m — is gone. It surfaced as "a weird sound that starts playing" against the SHINY Basculegion
boss on L4: Basculegion is the only boss with `predator` behaviour, so it was the only boss that kept the drone
running for a whole fight. Hunts still announce themselves through the `hunt` toast and the one-shot alarm.

### Boss battle music (USER RULING 2026-11-19)
"Gym Leader Rush" (`src/audio/bossThemes.ts`, an original 16-bar chiptune loop in E minor at 172 BPM, written in the
style of the Kanto/Johto Gym Leader battle cue) plays for EVERY L3/L4 boss fight: `Audio.startBossMusic()` on the
accepted challenge (`startBossBattle`), the reef ambience ducks to 0.3 under it, the pause menu mutes it in place,
and it fades out when the wave is down, on defeat, on level complete and on leaving the reef. The engine
(`src/audio/BossMusic.ts`) is a bar-looped WebAudio sequencer with synth instruments and drums — no audio assets.
The other three candidates (Abyssal Legend, Champion's Tide, Showdown) stay on the dev listening page
`/dev/music-preview.html` for later picks.

## 10. HUD additions

- **Party bar** (bottom-left, above the hint area): 2 active portraits with circular HP + two move buttons
  each showing cooldown arcs and keybinds; reserve chips (tap/click to open swap panel when one is down).
- **Player HP bar** beside the party bar; boss fights add a **large boss HP bar** top-center (name + HP).
- **Duel frame**: while dueling, a small enemy plate (sprite, name, HP) docks near the crosshair.
- Touch layout: the attack circle mirrors the joystick (same size and baseline at every breakpoint) and the
  compact companion cards sit between them; everything obeys the existing `.hud.touch` layout rules and
  safe areas.
- **Berry bar + berry pointer** (§8a): the five-slot bar sits in the same bottom-centre column as the ball
  chip / companion cards; the smaller green pointer to a berry lives above the crosshair.
- **Loot bar, weapon panel, chest pointer** (§8b): the four-slot loot bar stacks above the berry bar;
  the equipped weapon's panel hangs off the right of the ball chip (desktop); a gold chest pointer lives
  above the berry label and the 8 s dwell ring counts down on the crosshair. On touch the launcher/laser
  replace the slingshot button. The lifelines row grows to six for blue hearts.

---

## 11. Performance (standing requirement — every step ships at 60/30 FPS)

- Pooled + instanced everything: projectiles, status motes, damage numbers, boss FX (≤3 extra draw calls).
- Combat AI runs inside the existing LOD think scheduler; duels force LOD 0 only for participants.
- Caps: ≤96 FX instances, ≤24 damage numbers, ≤4 duels, ≤6 concurrent group-revenge casters, ≤12 live
  projectiles (excess queue).
- No allocations in the per-frame path (scratch vectors, ring buffers). Headless harness asserts
  `ms/step ≤ 0.25` with combat at full load; profile after **every** roadmap step on desktop + mobile
  emulation before commit.

---

## 12. Balancing targets & verification

Headless sim harness (esbuild bundle, as used for predator tuning) extends with:
- **Kit audit**: every species has 2 moves, ≥1 damage, no double-utility; companion kits all-damage.
- **Duel matrix**: all 39×39 matchups; assert median time-to-faint 10–25 s, no infinite stalemates
  (utility-vs-defUp loops), fainted-not-removed invariant.
- **Ecosystem with moves**: predator hits/KOs per 5 min within ±25 % of current feel numbers (L1 ≈ 38
  hits); wild retaliation KOs a Carvanha-class predator occasionally (>0.5/5 min when harassed); predator
  respawns verified at 2 min; guardian disruption measurably lowers hunt success; group revenge fires when
  guardian removed.
- **Boss TTK** with a 6-party: Dondozo+Tatsugiri 60–120 s; Wailord 45–90 s; Kyogre 2–4 min with ≥1 swap
  expected; defeat path triggers when the party wipes.
- **Player safety**: forced-respawn lands ≥30 m from predators; mission completability unaffected.

---

## 13. Implementation roadmap (one commit per step on `feature/game-mvp-0.1.0`, perf pass after each)

| # | Step | Key files |
|---|---|---|
| 1 | Stats v2 (6 stats, cache v2, fallbacks) + `moves.ts` full table + Tatsugiri + `combatConfig.ts` + kit-audit tests | `src/pokeapi/*`, `src/data/*` |
| 2 | Combat core: move execution, cooldowns, projectiles + anime FX + damage numbers; predators use moves; wild retaliation; predator HP/KO/respawn; delete % table | `src/engine/sim/combat.ts` (new), `behaviors.ts`, `Ecosystem.ts`, `render/fx/*` |
| 3 | Guardian aggression + group revenge | `behaviors.ts`, `Ecosystem.ts` |
| 4 | Player HP, hit feedback, 5 s recovery + random respawn | `GameSession.ts`, HUD |
| 5 | Companions: party picker (≤6, 2 active, L4 re-pick), back sprites vendored, follow AI, ball-style aiming, duels, party HUD, save v2 | `engine/companions/*` (new), `ui/*`, `persistence/*` |
| 6 | Levels 3–4: phased missions, boss events (duo, currents, camera shake), defeat screen, Sea World completion screen | `data/levels/*`, `engine/world/*`, `ui/screens/*` |
| 7 | Final balancing sweep + README/docs | sim harness, docs |


## The night hunter (REMOVED 2026-12-02)

Built 2026-11-28 and removed by USER RULING 2026-12-02: with Whirlpool on the reef the wild Pokémon are dangerous
enough, and an uncatchable hunter on top was "adding insult to misery". Everything went — `NIGHT_HUNTER`, the five
hunter-only species (Dragonite, Dragonair, Golisopod, Eelektross, Beartic) and their vendored sheets, `Entity.nightHunter`,
`nightHunterThink`, the violet fog, the toasts, the sim and checks sections. The design lives in git history (e7ca82b and
neighbours) if the idea ever comes back in a catchable form.

## Whirlpool (USER RULING 2026-12-02)

The first of the five "common reef moves" (PokeAPI learnsets: 82 of the 94 reef species learn it). A `burst`-style
water sweep (power 30, special, 9 m, 12 s cooldown) whose hit **traps** the target (`effect.type 'trap'`,
`WHIRLPOOL`): for `TURNS` 2–4 spins of `TURN_SECONDS` 0.9 s the victim is held in a spinning funnel — whirled one lap
per spin round the funnel's centre (`ORBIT_R_MULT` × size), rolled over on itself once per spin (`PokemonLayer`
adds the spin to the sprite's in-plane tilt), lifted `LIFT` × size by the end, stunned throughout — and **drained
once per spin for `SPIN_DRAIN_MULT` 0.5 of the move's damage** (`Ecosystem.tickTrap` pushes a `moveHit` each spin: a
4-spin trap lands the hit three times over). The trainer is whirled too (`CombatHost.trapPlayer` →
`GameSession.trapPlayer`): the camera turns through the same number of spins, the swim is lost for the spell, each
spin drains `PLAYER_DRAIN_MULT` 0.25 of the hit (the full hit five times over killed from full HP on its own) through
the level hit cap, and a "Caught in a whirlpool!" toast says how many turns. **Toned down (USER RULING 2026-12-03,
"way too strong")**: it shipped at 3–5 spins, the full hit on every spin, 0.4 of the hit per spin on the trainer and
a 9 s cooldown — with six carriers on the reef a single funnel could take a wild from full HP and hold the trainer
helpless for 4.5 s; now the worst case is 3.6 s held and three hits' worth of drain, twelve seconds apart. **Look** (`WhirlpoolFx`, designed from the games' frames): a
sleeve of six thin white-cyan helical ribbons spiralling up and outward — narrow at the foot, wide at the mouth —
turning with the spins, light streaks racing up each ribbon, spray thrown on every spin; eases in over 0.25 s and
unwinds over the last 0.4 s. Carriers: Kingdra (Pokédex: its yawns stir whirlpools; in place of Hydro Pump, Dragon Pulse
stays for the bosses), Seadra, Starmie (the spinning star), Lumineon (a school's guardian that traps what comes
for its fish), Tentacruel, Gorebyss — all canon learners. Octillery keeps Smokescreen (USER RULING 2026-12-02:
vanishing from predators is its identity). The Move Dojo shows it: pick Starmie or Seadra and cast at the dummy.

## Dive (USER RULING 2026-12-02)

The second common reef move (79 of the 94 reef species learn it). Designed from the Unite reference — two round pools of
churning blue, one the user vanishes into and one it bursts out of in a crown of spray. A `plunge`-style physical move
(power 80, 11 m, 8 s cooldown, `DIVE`): at the end of the wind-up the caster **plunges** on the spot — an entry pool opens
under it and it sinks through over `DOWN` 0.3 s, fading as it goes — then crosses **under** the water's skin toward a
point beneath its target's *live* position at `SPEED` 22 m/s (never longer than `UNDER_MAX` 0.9 s). Under, it is gone:
out of the spatial hash (predators lose it, balls and the laser pass through where it was), unreachable by any move
(`targetPos`/`applyHit` treat `isDiving` like `underSand`), unable to cast, its shadow lifted off the sand. Then the exit
pool opens `DEPTH` × size beneath the target, the strike lands as the caster **bursts** up through it over `UP` 0.35 s
(sprite pitched nose-up, levelling as it clears), and it comes out just above the target with a little of the climb
left and its own mind back. A target gone or unreachable when the dive arrives makes the caster surface where it is,
empty-handed. The trainer can be dived (`CombatHost.divePlayer` → `GameSession.divePlayer`): the hit lands through the
level hit cap, the surge from below lifts them `PLAYER_LIFT` 5 m/s, rocks the view and shows "Hit from below!".
`MoveSystem.updatePlunges` owns the caster's position for the whole dive; the Ecosystem skips a diver's think and
integrate. **Look** (`DiveFx`): each pool is a flat disc — a dark body with three paler swirl-arms winding inward, a
bright white-blue rim — turning slowly; the entry pool holds until the dive is over and fades over 0.5 s, the exit pool
blooms open a touch wide and twelve jagged white spray shards leap up off its rim, lean outward and fall back over
0.55 s. Carriers (USER RULING 2026-12-02, the eleven best fits — all canon learners, physical attackers whose identity is lurking or striking from below): **Sharpedo** (Crunch + Dive, in place of Aqua Jet, which lives on with the barracuda line), **Feraligatr** (for Waterfall), **Huntail** (for Scary Face), **Carvanha** (for Screech), **Kabutops** (for Liquidation), **Drednaw** (for Body Slam), **Araquanid** (for Liquidation), **Walrein** (for Body Slam), **Lapras** (for Sing — the ferry now fights with two damage moves), **Relicanth** (for Hydro Pump) and **Gyarados** (for Bite; Hydro Pump stays for the bosses). Huntail, Carvanha and Lapras lost their utility, so their companion replacements are gone.
Sim: `scripts/sim.ts` "Dive". The Move Dojo shows it: pick Sharpedo and cast at the dummy.

### The twirl, shared (USER RULING 2026-12-02)

`CAST_FLOURISH` entries may name `moves`: the flourish then plays for those casts only (the renderer asks
`MoveSystem.castingMove` which move is winding up). Staryu spins like Starmie for both of its moves; Poliwrath spins
for Hydro Pump alone, its wind-up stretched to 0.8 s (`signatureWindup`, now also gated on `moves`) so the turns read
before the blast.

## Origin Pulse (USER RULING 2026-12-03)

Kyogre's signature, the first of the four boss signatures to get a look of its own (Dondozo's and Basculegion's Wave
Crash are still drawn by the generic styles). **Canon**: ORAS introduced it as Kyogre's move — "countless beams of
light that glow a deep and brilliant blue" — and its battle animation is a volley of glowing blue spheres loosed from
before Kyogre's mouth; that volley is what this is. It shipped as the Ice Beam shader widened and tinted blue; now it
is **a barrage of huge glowing water orbs.** Mechanics
are unchanged — water, special, power 110, 14 m, 5 s cooldown, one hit — but the style is the new `barrage` (a
projectile style at 30 m/s; `ORIGIN_PULSE` holds the dials) and the wind-up grew from 0.5 to 0.6 s so the crescent
has time to read. **Charge** (`MoveFx`, the charge loop; `MoveSystem.charges()` now reports where a wind-up is
aimed): `ORBS` 7 spheres of `ORB_MULT` 0.19 × size radius wink into being one after another in a crescent of
`CRESCENT_R_MULT` 0.5 × size before the mouth, `ARC` 137° wide and bowed toward the target, each swelling from
nothing as a flash of water is drawn into it, with streaks spiralling into the crescent. **Flight**: the lead orb
is the shot (the projectile); every orb behind it waits in its slot until the lead has pulled `GAP` 3.2 m ahead of
it, then fires down the same line, drifting `SPREAD` 1 m to alternate sides. **Strike**: the lead lands the hit and
its splash; `MoveFx` remembers where (`OrbTrack`) and flies the rest in from wherever they were — crescent or line —
to burst on the same point in turn (`OrbBurst`: a starburst, a flash and a spray hoop over `BURST` 0.42 s each).
**The orb** (`originOrb`, shader style 34, normal blending): a solid sphere of water with a white-hot heart, a deep
glassy limb, a hard bright rim, one specular glint and pulses rolling outward from the core — it stays Origin
Pulse's light blue (`#60a5fa`) with a near-white heart. Seven additive orbs stacked into a white blowout, which is
why they are drawn as matter. **Sound**: a deep hum gathers over the charge, then seven soft thumps leave one after
another. The Move Dojo shows it: pick Kyogre and cast Origin Pulse at the dummy.

## Water Spout (USER RULING 2026-12-03)

Wailord's signature, built from canon (USER RULING 2026-12-03: signature moves are built from Pokémon lore and anime
references). **Sources**: the games' animation (Gen III onward) and the Hoenn-era anime both show Water Spout as a
towering geyser erupting from Wailord's back and crashing down on the foe; Wailord's Pokédex entries have it breathing
through nostrils it raises above the sea (Ruby) — the blowhole is where the spout comes from; and the move's own rule
in every game is that **its power follows the user's HP — 150 at full HP, fading as it is worn down.** It shipped as
the generic `geyser` style (a column under the target, instant hit, flat power 110). Now: **mechanics** — style
`spout` (`WATER_SPOUT` holds the dials), power 150 × the caster's HP share (`MoveConfig.hpScaled`, applied in
`applyHit`; every boss move already sits on the per-hit clamp, so the trainer's numbers barely move — the scaling is
felt on companions and as the fight wears on), and the hit is no longer instant: on release a `Spout` record is born
(`MoveSystem.startSpout`), the column climbs from the back (`BACK_MULT` 0.32 × size above the body) to the surface at
`RISE_SPEED` 40 m/s (`RISE` 0.25–0.5 s), the rain comes down at `FALL_SPEED` 30 m/s (`FALL` 0.3–0.6 s), and
`updateSpouts` lands the strike when the rain arrives — on the target's **live** position, so a swimming target is
still met, as the instant geyser always was. The record lingers `LINGER` 0.45 s for the collapse. **Look** (`MoveFx`,
the spout section, reading `eco.moves.spouts`): the sprite dips nose-down through the wind-up so the back rises
(`PokemonLayer`); a flash and spray at the blowhole as a tapered plume (its own `spoutCol` shader: soft frothing edges, rush bands,
flaring toward the surface, revealed bottom-up) climbs to the surface — the foot sits on the back of the sprite the
player *sees* (`drawnScale`/`drawnCenterY` from `PokemonLayer`: a companion Wailord draws at 2.4 m, not its 9 m sim
size, so the sim's own `y0` would float metres above it); three rings spread on the swell over the target from the moment the column breaks it; a cone of
droplets (the `droplet` shader, 8–24 of them) falls from the surface onto the target, narrowing as it comes down,
`RAIN_R_MULT` 0.9 × the target's size (+1 m) wide at the top. The column's width and the rain's density follow the same
HP share as the damage, so a worn Wailord visibly spouts thinner. **Sound**: a breath drawn through the charge, the
eruption, then nine patters of rain. The Move Dojo shows it: pick Wailord and cast Water Spout at the dummy.

## Wave Crash — Dondozo (USER RULING 2026-12-03)

Dondozo's signature (Basculegion carries the move too — its own look is §Wave Crash — Basculegion), built from canon (USER RULING
2026-12-03: signature moves are built from Pokémon lore and anime references). **Sources**: Scarlet/Violet's move
text — *the user shrouds itself in water and slams into the target with its whole body… this also damages the user
quite a lot* — and the move's numbers there: power 120, a third of the damage dealt back as recoil (Dondozo learns it
by level-up in those games). Dondozo's Pokédex (Scarlet/Violet): a glutton that is bad at getting food on its own and
teams up with a Tatsugiri; it treats Tatsugiri like a boss and follows it loyally; powerful but not very smart — and
its Commander ability raises all its stats while Tatsugiri sits in its mouth, the duo the Horizons anime also brings
to Paldea's shores. It shipped as a generic `dash` (power 100, no recoil). Now: **mechanics** — style `crash`
(`WAVE_CRASH` holds the dials): a contact ram like `dash`, but the whole-body surge is stronger (`SURGE` 18 m/s cap),
and the strike is not instant — the body is committed from the release while a `Crash` record (`MoveSystem.updateCrashes`)
lands the hit `HIT_AT` 0.7 of the way through the wave's `CREST_FOR` 0.5 s, when the wave reaches the target's live
position, so the impact flashes where and when the wave breaks; power 120, and canon recoil — `MoveConfig.recoil` ⅓: the caster takes a third of the damage it dealt
(`MoveSystem.recoil`, event `moveRecoil`), never below `RECOIL_FLOOR_HP` 1, so no move can KO its own user. The
recoil lands on every carrier, bosses included — a fight-long Wave Crash habit costs a boss real HP, as in the games;
if the L3/L4 fights shorten too much, `recoil` on the move is the dial. Canon Commander: while a Tatsugiri paired to
the Dondozo is sheltering in its mouth (`shelterT`), Wave Crash's Attack is × `COMMANDED_MULT` 1.5
(`MoveSystem.commanded`). **Look** (`MoveFx`): through the wind-up the WHOLE body shrouds itself in water — a shell
swelling shut round its full length with spray spiralling in — and, when it sits near the floor (`SAND_REACH` 3 m),
sand lifts off the bottom under the heave; at release a breaking wave (the `wave` wall shader, light blue with a foam
lip) `CREST_W_MULT` 1.8× the drawn body wide and `CREST_H_MULT` 0.9× tall is driven ahead of the ram for `CREST_FOR`
0.5 s, two lesser crests echo in the wake, globs of churned sand tumble along the run, white water spreads where the
wave breaks on the target, and the body lands wrapped in its water sheath (the `jetT` comet). The wave's width follows
the caster the player sees (`drawnScale`): a companion Dondozo drives a smaller wave than the 5 m boss. **Sound**: the
bulk heaves and the water gathers through the wind-up, a heavy slam, then the long wash of the wave. The Move Dojo
shows it: pick Dondozo and cast Wave Crash at the dummy.

## Wave Crash — Basculegion (USER RULING 2026-12-03)

The same move, Basculegion's own look — the **Upstream Surge** — built from canon (USER RULING 2026-12-03: signature
moves are built from Pokémon lore and anime references). **Sources**: Wave Crash debuted in Legends: Arceus as
Basculegion's own move (Basculin and Basculegion learn it there before anything else did); in that game Basculegion is
the ride that carries the player across Hisui's rivers in a surge, bow wave and wake streaming; its Pokédex (Legends:
Arceus, Scarlet/Violet) has it clad itself in the souls of comrades that perished before finishing the journey
upstream — "no other species throughout all Hisui's history is as dangerous"; and a white-striped Basculin only
becomes a Basculegion after surviving a great deal of recoil damage, so the recoil Wave Crash costs IS the journey
upstream (the souls, the recharge and Last Respects are `LEGION` in combatConfig; the anime has not given this move a
scene we could cite, so the look leans on the games). **Mechanics**: shared with Dondozo's — style `crash`, power
120, ⅓ recoil with the 1 HP floor, the hit landing when the wave arrives (§Wave Crash — Dondozo); nothing
Basculegion-specific beyond what `LEGION` already does. **Look** (`MoveFx`, keyed on the caster's species;
`WAVE_CRASH.LEGION` holds the dials): through the wind-up the violet soul wisps it wears (`SOUL_COLOR`, the halos'
colour) draw in tight round the body while three thin white streamlines gather ahead of its head along the aim; at
release a NARROW, TALL bow wave (`W_MULT` 0.9 × / `H_MULT` 1.6 × the drawn body — Dondozo's is 2.2 × wide and
1.1 × tall) rides a thin lance of light-blue current from the release point, a V-wake of two wave slivers peels off
behind it at ± `WAKE_ANGLE` 0.6 rad, white speed lines stream along the run, `AFTERIMAGES` 4 violet soul after-images
trail the body, and as the wave breaks the souls converge on the strike point with the white water. The water stays
light blue throughout; violet is only ever the souls. **Sound** (`Audio.moveCast` now takes the caster's species): a
ghostly rising whistle as the souls gather, a sharp rush, the wake hissing away. The Move Dojo shows it: pick
Basculegion (Bosses group) and cast Wave Crash at the dummy.

## Primal Reversion — Kyogre's true form (USER DECISIONS 2026-12-04)

**Lore.** Primal Reversion returns Kyogre to its ancient true form by drawing in nature's energy — the Omega Ruby dex
entry: through Primal Reversion, with nature's full power, it takes back its true form and summons storms that raise the
sea. Unlike Mega Evolution it needs no trainer, bond or Key Stone: in Omega Ruby/Alpha Sapphire a Kyogre holding the Blue
Orb reverts on entering battle and stays primal for the fight; Team Aqua's Archie wakes it with the Orb in the Cave of
Origin under Sootopolis, it reverts and torrential rain floods Hoenn until the player subdues it. Its ability
**Primordial Sea** sets heavy rain that nothing ordinary can override: Fire moves fail, Water moves carry the rain's
boost. PokeAPI `kyogre-primal` (10077): 100/150/90/180/160/90 to the base 100/100/90/150/140/90 (+50 Atk, +30 Sp. Atk,
+20 Sp. Def), 9.8 m / 430 kg to 4.5 m / 352 kg, the red lines glowing cyan α-markings. Sources: PokeAPI (pokemon 10077 and
382, species 382, ability primordial-sea), pokemondb, pokemon.com; Bulbapedia and Serebii refuse automated fetches.

**In the game (`PRIMAL`, `combatConfig.ts`).** Half of all L4 dives (CHANCE 0.5, rolled when the Kyogre wave rises beside
the shiny roll, re-rolled on a resume like shiny; `pw.forcePrimal` for E2E). On a fated dive, the first time the boss
Kyogre drops under half HP (HP_TRIGGER) it stops where it is for REVERT_T 3.5 s — a punish window: hit it all you like —
**shuddering in place** (render-only tilt and jitter at three incommensurate frequencies, growing toward the end) and lit
with **Chinchou's bioluminescent pulse** climbing as it gathers (PokemonLayer). It **drains the reef**: every DRAIN_EVERY
0.35 s the nearest wild Pokémon within DRAIN_R 28 m faints (`damageAbs` from Kyogre — the ordinary KO path, respawn
pressure and all; never a companion, a boss, the dojo dummy, a caught or fainted one) and its life streams into Kyogre as
light (MoveFx `primalFx` streams), each drain healing one DRAIN_MAX-th of the surge. Over the last GROW_T 1.2 s it grows to
SCALE 1.46× (6.5 → 9.5 m, Wailord-class; the canon 2.2× would swamp the trench; AI radii keep `species.size` — the 4.7 m
contact radius already matches the 9.5 m sprite's half-height). Then the **true form**: the primal sheet
(`public/sprites/pokemon/primal/{,shiny/}382.gif`, PokeAPI showdown 10077, loaded only on a fated dive — a sprite
*variant* like Cramorant's Gulping form, so the species, its collection token, dex entry and Origin Pulse carrier are
unchanged), primal stats through the same boss tuning — from Kyogre's own combat stats by the raw ratios (Atk ×1.5, Sp. Atk
×1.2, Sp. Def ×1.14), because the 20–140 stat curve already clips Kyogre's 150 Sp. Atk and 140 Sp. Def and would swallow the
gains; max HP is the curve's bulk of the primal stats (308 → 322 at 2× tuning) — HP surged to HEAL_TO 65 % of the new pool
(from 49 %: the drains deliver it), the **Primordial Sea** for the rest of the fight (`eco.primordialSea`: every Water move
×RAIN_WATER_MULT 1.25 on both sides, trainer hits still under PLAYER_HIT_CAP; Fire moves — Ho-Oh's Sacred Fire — ×0, a 0
shows the fizzle; `MoveSystem` host hook `weatherMult`), the current up to CURRENT 2.8, SHAKE 3 s, and **VORTEX_N 3–5 free
whirlpools** opened around the trainer: on a ring VORTEX_NEAR 6 – VORTEX_FAR 14 m out about the trainer→Kyogre axis, never
within VORTEX_MIN_D 3 m, at the trainer's depth, VORTEX_R 3.5 m, VORTEX_DUR 12 s (`eco.vortices`, `tickVortices`). Anyone
inside one — trainer, companion or wild — is whirled exactly as a cast Whirlpool whirls (the trainer through
`onPlayerTrap`, Kyogre's offense and the rain behind the drain), with VORTEX_GRACE 2 s after release before any vortex may
take them again. The HUD and the defeat toast say "Primal Kyogre" (`bossLabel`); the token stays `kyogre` / `kyogre__shiny`.

**Storm.** `session.storm` (a rampaging sky legendary or the Primordial Sea) drives `SceneLighting`'s gloom, lightning
(every 4–9 s the sun spikes for 0.15 s and `Audio.thunderRumble` rolls), the `Surface`'s `uStorm` (swells ×3 with a chop,
slate-dark top with whitecaps, rain speckles seen from both sides), the clouds' darkening and a fixed-pool `Rain` of streaks
above the swell (PRIMAL.RAIN high 600 / medium 300 / low 0; nothing allocated after mount). Cues: `Audio.primalReversion`
(a sub-bass rising under a wash of water), the deeper cries at begin and done, `PRIMAL` / `REVERSION` and `PRIMORDIAL` /
`SEA` floating over it (the glyph atlas has no space). Water throughout stays light blue.

**Measured (sim, seed 11).** Primal Kyogre keeps the pacing bar: 65 attacks / 120 s against a stationary trainer (Origin
Pulse 31, Thunder 25, charges 9) to the base form's 67. In the reversion test 8 of the 10 wilds in reach were drained, HP
49 % → ~71 % of the primal pool (65 % surge plus the reef's passive regen over the telegraph), Sp. Atk 600 → 720, 5
whirlpools 9.5–12.7 m from the trainer.

## Bolts: straight, fast, dodgeable ranged moves (2026-12-11)

**USER RULING.** Playtest feedback: a Water Gun, Aurora Beam or Hyper Beam aimed at the trainer could not be dodged — the
projectile steered after launch (light homing, 2.6 rad/s), it flew slowly enough to be out-swum, and ray styles were drawn
as a span held back to the caster's mouth, so a beam read as a hose that kept pouring from the Pokémon while it turned.

Now every ranged projectile is a **bolt** (`BOLT` in combatConfig; `MoveSystem.launch` / the flight loop):
- **Aimed once, at the mouth, with lead.** The shot is aimed where the target will be — its live position led by its
  velocity over the flight time (two passes) — then flies dead straight at full speed. Nothing steers after the mouth: a
  steady swimmer is hit, a change of direction during the wind-up or the flight is a miss. `CombatHost.player` now carries
  the trainer's velocity for the lead (the Ecosystem's `PlayerSnapshot` always had it).
- **Faster.** `STYLE_SPEED` beam 34 → 56 m/s, jet 24 → 40, darts 26 → 40, bubbles 14 → 22, ring 16 → 26, crescent 21 → 32,
  ink 13 → 20, motes 14 → 20, wind 16 → 26; Water Gun's own 34 → 50, Hydro Pump's 44 → 60. Origin Pulse keeps its 30
  (its crescent's rhythm is tuned to it).
- **Bounded.** A bolt lives for the aimed distance plus `BOLT.OVERSHOOT` 5 m at its speed (≤ 2.5 s) — a miss flies just past
  the mark and dies. The hit test runs along the whole step (closest point on the segment), so a 56 m/s bolt cannot
  tunnel through a body between frames. The beam "linger" (a full-span wave redrawn mouth → impact on a hit) is gone.
- **Drawn as a bolt.** Ray styles (`SPAN` in MoveFx) draw a shaft of `BOLT.LEN` metres behind the head — beam 5, jet 3.5,
  bubbles 3, darts 2.5 — growing out of the mouth to that length, then flying as it; the muzzle flash still blooms at the
  mouth for the first 0.22 s. Head styles (volleys, orbs, darts) were already finite.
- **Dojo.** `Target: me` (`session.arenaTarget`) parks the companion 10 m up the stage, a step to the side of the dummy's
  line, holds it there through the wind-up and the flight (`arenaHoldT`), and casts at the trainer — whose HP never drops in
  the dojo — so a bolt's speed, line and dodge window can be felt on every ranged move before a live playtest.

## Bolts, long and lean (2026-12-13)

USER FEEDBACK: the jet and beam bolts (Water Gun, Aurora Beam, Dragon Pulse…) read thick and short. `BOLT.LEN` is doubled
(beam 10 m, jet 7, bubbles 6, darts 5, default 6) and the shaft and head glow draw at `BOLT.WIDTH` = 0.7 of the style's
width — a 6:1 capsule where it was 2:1. Flight speed, aim and the hit test are untouched; the longer shaft trails the
same head. Every SPAN-drawn style is covered, Dragon Pulse (aurora visual on a 'ring' projectile) included.

## Defeat screen: the party's battle report (2026-12-13)

A lost L3/L4 dive (team wiped or lifelines gone) shows the same battle report as a clear — damage dealt and taken, KOs,
assists, the MVP starred — so the loss can be read and the lineup fixed. `session.defeatRoster` is captured in
`triggerDefeat`; `RosterReport` is shared with the complete screen.

## Mission brief: lineup bars, team strength, drag to reorder (2026-12-13)

The L3/L4 brief's lineup shows **HP · Atk · Def** mini bars on every row, each as a share of the strongest Pokémon the
trainer owns, and the rows **drag to reorder** (pointer events — mouse, pen, touch): slots 1–2 are the actives, so the
order is the opening pair. Under the lineup a **Team strength** bar (red weak / yellow average / green strong) rates the
party against the level's bosses (`src/ui/screens/teamStrength.ts`): offence = Σ best of Atk/boss Def and Sp. Atk/boss
Sp. Def over the lineup ÷ boss HP; bulk = Σ HP × mean defence ÷ boss attack (tuned, raged, shiny-wave ×1.5). Actives
count in full, the bench at 0.35; each axis is held to the hardest boss and expressed against the Kingdra + Gyarados pair
the sim clears L3/L4 with (1.0 = average; weak < 0.85, strong ≥ 1.5, full at 2). The note under the bar names what each
boss demands (Dondozo a physical wall, Tatsugiri a special one, Kyogre armoured both sides, a shiny wave hitting ×3),
flags when two bench members would score clearly better as the actives (`REORDER_GAIN` 1.15), and names up to two
caught Pokémon that would lift the weaker axis (respecting the shiny cap and the one-boss rule). The level eyebrow reads
"SEA WORLD — LEVEL N" (USER RULING 2026-12-13).

## Leaderboard: the catching party as PMD Sprite Collab portraits (2026-12-13)

The Kyogre and Wailord Catchers boards show, on every row, the six Pokémon that were fielded when that trainer last
caught the boss (USER FEEDBACK 2026-12-13; rulings: the team that caught it, not the last-used party; mood by rank;
vendored assets). Data path: `bossDefeated` → `store.setBossParty` (`SaveData.bossParties.kyogre|wailord`, ≤ 6 tokens) →
`buildSnapshot.bossParties` → `POST /api/stats` (sanitised to `/^[a-z0-9-]{1,32}(__shiny)?$/`, latest non-empty wins, an
empty one never erases) → `UserStats.bossParties` → `rank({ party })` puts `party` on the row → `<Portrait>`. Portraits are
PMD Sprite Collab faces (40×40, CC BY-NC 4.0) vendored by `npm run portraits` into `public/portraits/<dex>/[shiny/]<Emotion>.png`
(Normal, Happy, Joyous, Determined; `src/data/portraitManifest.ts` says which exist), credited in the landing footer and
per artist in `public/portraits/CREDITS.md`. Mood by rank: gold Joyous, silver Happy, bronze Determined, the rest Normal;
a species without that emotion shows Normal, a shiny without a shiny set shows the plain face, no portrait at all shows
the walking sprite. Rows recorded before this feature have no party and draw as before until the trainer catches that
boss again.

## Trainer profile, framed avatars and the full-board page (2026-12-13)

**Trainer card** (`src/ui/screens/ProfileScreen.tsx`, screen `profile`): a framed avatar, the display name, the title, when the
trainer joined, lifetime tiles, L1–L4 records, the boss-catching teams and the partner career. Your own card reads the local
save; another trainer's comes from `GET /api/profile?u=` (opened from any leaderboard row, the header chip on the menu /
worlds screens, or a `#trainer/<username>` link — the card's "Copy card link"). USER FEEDBACK 2026-12-13; references:
PokéBonk's trainer card and PokéSurvivor's profile (picture + frame + title), without their shops, seasons or clans.
- **Avatar**: any Pokémon the trainer has caught (the shiny face needs the shiny caught) in one of the four vendored PMD
  Collab moods, or the Ash / Misty picture. **Frames** (`src/data/frames.ts`, shared by client and API — keep it free of
  `@/` imports) are CSS rings unlocked by milestones: Driftwood (start), Coral / Kelp / Moonlit / Abyss (clear L1–L4),
  Flawless (5 flawless clears), Gilded (10 shinies), Tide (Kyogre), Leviathan (Wailord), Dex Master (every species), Primal
  (shiny Kyogre). The **title** is the highest tier reached, derived, never stored. The server re-checks the frame's unlock
  and the avatar's catch against the MERGED stats on every `/api/stats` post; a post without a profile keeps the stored one.
- **Boss teams** (`save.bossCatches`, USER FEEDBACK 2026-12-13 evening): every Kyogre / Wailord catch records the party and the
  time; the save, the sync and the server keep the latest `BOSS_CATCHES_KEPT` (3) per boss, newest first (the server unions
  by time + party across devices). The card lists them with spaced portraits and a "13 Dec 2026, 7:34 PM" date; a pre-timestamp
  save keeps its last party as an undated catch (`at: 0`, shown as "earlier" — `migrate.ts` `withLegacyCatch`, so the
  next catch starts a history instead of overwriting it) (USER FEEDBACK 2026-12-13 night: earlier catches never stored a team, only counts; the
  "N earlier catches · team not recorded" note was tried and removed on the user's ruling).
  `save.bossParties` (the latest party) stays for the Catchers boards. The partner career table lists the top 10
  partners (`PARTNERS_SHOWN`; the sync carries 12).
- **Companion tags in the dive** (`src/render/pokemon/PartnerTags.tsx`, USER FEEDBACK 2026-12-13 night): the floating pill
  under each companion shows the trainer card's framed avatar (`ownAvatar` + `save.profile.frame`) and the account username
  (a guest: the trainer's first name), not the fixed Ash / Misty picture.
- **Partner career** (`save.career`, `src/persistence/career.ts`): at dive end (clear or wipe, `recordsStats` only) the battle
  report folds into lifetime dealt / taken / KOs / dives per fielded token, totals, and casts per move id (counted in
  `handleEcoEvents` `case 'cast'` for partners and the surface strike). Synced as totals + top 12 partners + top 6 moves;
  the server max-merges per field. `caught` (every token) is synced too — the avatar pool and the Primal proof.
- **Landing card** (`AuthCard`): the chip carries the framed avatar and opens the card; `TopBoards` cycles the top 3 of
  every global board every 6 s (held while hovered / focused; dots jump). Board definitions moved to `src/ui/screens/boards.ts`.
- **Leaderboard**: every row is `RankBadge` (a solid `TrophyCup` in gold / silver / bronze plus the number for 1–3, a dim
  number after) · framed `Avatar` · name (opens the card) · party portraits · value. The bundle carries 15 rows per board;
  "Show more…" opens `BoardScreen` (`?board=<key>[&level=N]`, top 100, the viewer's own rank pinned when off the page).

## World cards as paintings (2026-12-13)

The world picker's three buttons are full-bleed posters (`src/ui/art/WorldArt.tsx`, `.world-card` / `.wpaint` / `.wcap`):
hand-drawn layered SVG scenery in the palette plus three iconic Pokémon as PokeAPI's Dream World vector art
(`public/sprites/dream`, `npm run art:worlds`, guarded by `npm run check`). USER FEEDBACK 2026-12-13.
- **Sea World** at noon — blue-white sky, clouds, the far island, the wave line; Kyogre breaching, Gyarados rearing on the
  left edge, Lapras in the foreground. **Forest World** at golden hour — sunbeams, a river, Celebi glowing mid-air,
  Sceptile on the bank, Leafeon in the ferns. **Volcanic Island** at dusk — ember sky, the plume, Groudon rising from the
  caldera, Charizard overhead, Typhlosion on the basalt.
- Layers carry `data-depth` 0–3; the painting is still until hovered, when the card sets `--px` / `--py` from the pointer
  and CSS translates each layer by its depth (3 / 6 / 10 px), the glow brightens in the world's tint, and the card lifts.
  `prefers-reduced-motion` pins the layers. Locked worlds keep the full painting, desaturated under a light mist with the
  "Coming soon" pill. Each Pokémon faces into its scene (`mirror` flips the few that don't).
- The header row is the trainer chip, **Home** (back to the landing page), **Leaderboard** and the account button. Home
  replaced the Fullscreen button there (USER FEEDBACK 2026-12-16); fullscreen stays on the landing's icon row, the level
  picker and the F hotkey.
- The landing card's leaderboard carousel (`TopBoards` in `src/ui/components/AuthCard.tsx`) answers the finger on touch:
  the board follows a sideways drag, a swipe of 40 px or more turns to the next / previous board (the slide-in comes from
  the swiped side), a tap on the board advances, and a vertical drag still scrolls the page (`touch-action: pan-y`).
  Mouse users keep the hover-hold, the dots and the six-second auto-slide; every manual change restarts that clock.
  USER FEEDBACK 2026-12-16.

### Cloud save (2026-12-16)

USER FEEDBACK: logging in as `dev_testing_1` from an incognito window asked for a trainer again and started at Level 1 —
the server only ever held derived leaderboard stats, the save itself lived in that browser's localStorage. Now every
`POST /api/stats` also carries the whole save (`save` + `saveAt`, the device's last local write), stored per account
under its own HMAC key (`api/_lib/cloudSave.ts`, `saves/…`, ≤ 200 KB, never inside the user doc the leaderboard
aggregates, never on a public profile). Login and `/api/auth/me` return it; `adoptCloudSave` (`src/net/sync.ts`) takes
it over when this device has never played as that trainer, or when it supersedes the local copy. Superseding is a
progress rank first (`saveProgress`: levels cleared × 100 000 + catches — neither ever drops in play), the later write
only between level copies, on the server and the client alike: a fresh device's empty save written today can never
displace a four-level journey, in either direction. Never adopted under a dive (brief / play / complete / defeat /
arena); a device that already had a save keeps its own settings. The post-login hand-offs (landing dive, auth screen
→ worlds, resume) read the store as it is after adoption, not the render's closure.

USER RULING (same day): progress lives in the DB; localStorage is only a cache. So EVERY save change now reaches the
cloud: `startSync` watches the save object itself (not a handful of counters) — a level clear, a dive result or a
trainer pick pushes at once, everything else (catches, inventory, loot, party, run progress, settings, the card) rides
the 15 s throttle — and the page-hide flush pushes immediately with `keepalive` so a dive abandoned by closing the tab
is still where another device resumes it. Verified in the pane: trainer pick and page-hide pushes landed in ~1.2 s, a
party change in ~14 s. A never-written save (saveAt 0) is not stored — there is nothing to keep yet.

### How to Play replaces the Controls card (USER FEEDBACK 2026-12-16)

The pre-dive card was a key legend — two rows of chips and a "Veteran shortcuts" fold — and read as nerdy and
unintuitive to a first-timer. It is now **How to Play** (`HowToPlay` in HUD.tsx): a one-line welcome, then seven short
cards in plain words — Swim, Throw, Pause, Berries, Treasure chest (full width), Chest loot, Mission & collection — each
with the actual hotkeys drawn as the same `.kbd` chips the HUD uses (arrows / WASD, Left click, 1–4, Esc / P, R T Y U I,
G H J K, Tab / M, C). Touch devices get the same cards with their gestures (left joystick, the Poké Ball circle, the
centre Poké Ball button, tap a berry / a loot item, ⏸ at the top right, the pause menu for the collection). Copy is the
user's draft, each line kept brief; the chest dwell reads `CHEST.DWELL_SECONDS` so the text can never drift from the
rule. The panel widened to 920 px so desktop (1440×800) and tablet (1024×768 landscape, 768×1024 portrait with two
columns) read it without a scrollbar; landscape phones scroll the overlay as before. The full key legend
(`ControlsLegend`, with the veteran fold) still lives in the pause menu for whoever wants the cheat sheet.

### The brief shows the rolled cast (USER FEEDBACK 2026-12-16)

Every mission entry in the brief (all four levels) now carries the actual Pokémon in front of its count: the group's
species sprite × members, a dot, then the guardian's sprite with its □/✓ — "<sprite> × 3 · <guardian>" as asked — so the
trainer sees exactly who to catch before diving. Pool objectives (Curious Explorer, Bottom Dweller, Defensive Fish, the
Stage N+ catch on L3/L4) show every species that can satisfy them, up to five then "+n more". The sprites come from the
mission the session prepares while the brief loads (`session.prepare` → `store.setMission`, the same objectives the HUD
panel reads), so they are the dive's real roll, not the level's pool; for the first second before the reef is ready the
rows show only their words. Verified in the pane at 1024×768: L1's ten rows (455 px) and L2's nine still fit the brief
without scrolling; the L3/L4 stage row wraps its cast under the label in the two-column brief.

Follow-up (USER FEEDBACK, same day): the brief's cast sits on the label's centre line (the row flexed on `baseline`,
which floated the sprites above the words). The How to Play card shows the real art beside its words — the four Poké
Ball icons before their names in Throw, the whole berry set beside the Berries title, the chest art beside the Treasure chest
title (USER RULING: art goes either beside a card's title or inline in its text, never on a line of its own), each loot item's icon before its name (the guide keeps the user's "Laser Gun" where the HUD says "Catch Laser") —
and "PokeWorld" in the welcome line is the landing wordmark at text size (`Wordmark` with `logo-inline`: no tilt, no
letter hop, the ball and the seasonal hat kept). Spacing tightened so the card still clears 1024×768 (711 px).

### Strike and faint choreography — Kingdra, Carvanha, Greninja (USER FEEDBACK 2026-12-17)

The Showdown GIFs give every Pokémon the same single idle loop and no individual personality (the user liked the PMD
Sprite Collab's behaviour sets but ruled on 2026-12-09 that the Showdown art looks better in our game). Nobody has made
walk/sleep/KO/hop/attack GIFs in the Showdown format for our roster, so personality is built as a procedural layer on the
existing GIFs, in the same levers the cast flourishes already use (continuous roll, scale, offset, alpha, flash, glow;
no sheet swaps — the twirl remains the quality bar). Two new tables in `src/data/personality.ts`:

- `STRIKE` (the attack): plays from `castAt` for `STRIKE_SECONDS` and replaces the generic "whip forward" release.
  `spring` (Kingdra, Seadra, Horsea, 0.6 s) — a damped sway (`exp(-3.4p)·cos(2π·1.7p)`) with a stretch pulse, a 0.32·size
  recoil against the facing and a glow. `snap` (Carvanha, Sharpedo, 0.42 s) — 2.5 chomps of head roll, a scale pop, a
  0.3·size lunge and a white flash that fades by p = 0.14. `flip` (Greninja, 0.5 s) — a full in-plane somersault with a
  0.55·size hop, a 0.25·size forward hop and a landing squash after p = 0.78. Wind-ups: Carvanha got the `quiver` flourish
  (tremble that tightens into the bite), Greninja the `crouch` (shrinks 14 %, leans back, sinks, glows).
- `FAINT` (the KO): replaces the flat 1.4 s fade for the three families, and lengthens the body's stay (`faintSeconds`,
  which `Ecosystem` now uses for removal; the generic 1.6 s is unchanged for everyone else). `keel` (Kingdra line, 2.6 s)
  — rolls onto its side with a wobble, slips, greys over the first second, fades in the last. `thrash` (Carvanha line,
  2.2 s) — a decaying jitter for 0.9 s, then belly-up, grey from 0.5 s, fades in the last 0.8 s. `crumple` (Greninja,
  2.1 s) — knocked back half a body, folds over, greys over 0.9 s and dissolves (scale ×0.85) in the last 0.9 s. The grey
  is a shader ramp: `aStatus` 5..6 carries the fraction (4 stays the dormant-boss shadow).

Move dojo: a **Knock out** button (`session.arenaKnockOut()`) KOs the fielded companion on the spot so the faint can be
reviewed; it swims back in once the body is gone (`arenaRefield`), and the dojo is excluded from the party-wipe defeat
(all three were tested with one companion fielded, which previously ended the dojo in a defeat screen). Reviewed frame
by frame in the pane for all three species: strike and faint, and the re-field.

BR0DE0's "Pokemon Black and White Style Animation Tutorial" (DeviantArt, 2014) was read in full: sprite one base frame,
cut it into body parts on layers (drawing the hidden pixels under each joint), rotate/offset the parts a little per
frame for 10–15 frames back to the start pose, add a "special" loop (jump, flex, blink) with extra parts, assemble at
100 ms a frame. The method can be followed in code on our Showdown GIFs (decode a frame, per-species part masks,
per-frame affine transforms, re-encode) but not in Aseprite; the parts cut and the joint fills are the hand-work, so one
species at a time, simplest first (Carvanha). Its parts and templates may not be reused (the artist's terms); only the
method is. Not started — the procedural layer above is the shipped answer for now.

### Trial: a drawn bite for Carvanha, the BR0DE0 parts-rig way (2026-12-17)

The user asked for a trial of the tutorial's method on Carvanha's bite. `scripts/partsRig.mjs` is that method in code:
it takes ONE frame of the species' Showdown idle GIF (frame 0, tail edge-on), cuts it into parts by rectangles or
polygons from a rig JSON (`art/rigs/carvanha-bite.json`: tail · lower jaw · head, each with a pivot; the rest stays
static), poses the parts per frame (a rotation about the pivot, a nudge, a whole-body shift) with inverse nearest
mapping (no holes), paints the mouth — the transparent run between the lifted head and the dropped jaw, column by
column, in the sprite's own dark maroon with a lip line and a fang every third column — and writes the frames as a
one-shot GIF (11 frames × 40 ms, 15 colours, 7 KB) to `public/sprites/pokemon/strike/318.gif`. Reading tools for
cutting a rig: `scripts/gifAscii.mjs` (a frame as a colour-class map with coordinates), `scripts/gifFrames.mjs`
(magnified frames and a contact sheet). The artist's own parts and templates are not used, only the method.

In the game the clip is a sprite VARIANT (`strike`, `/sprites/pokemon/strike/`), loaded by `ensureSheets` for every
alive species in `STRIKE_CLIP` (personality.ts; shinies keep the procedural strike). `PokemonLayer.keyOf` draws the
clip sheet from `castAt` until its last frame has shown, with the instance phase set so the shader's frame clock reads
the time since the cast (held on the last frame), then the idle loop again; the procedural `snap` keeps only its
lunge and glint while the clip plays. Reviewed in the dojo: the mouth gapes dark at 0.13 s, snaps, chomps again, and
the idle sheet is back by 0.47 s. At Carvanha's 1 m the gape is a small dark notch from the trainer's usual distance;
it reads up close. Verdict for the roster: feasible, roughly an hour of rig work per simple body; bodies with limbs
(Greninja) need polygon cuts and redrawn joints, and a clip per behaviour per species adds a sheet each.

### The hunt bite, and Sharpedo's drawn bite (USER FEEDBACK 2026-12-18)

The user kept the drawn Carvanha bite ("exactly what I wanted") and asked for two things: the bite while it chases
its prey or the trainer, for personality, and the same clip for Sharpedo — then, on seeing the first Sharpedo cut (a
jaw that merely closed, since the Showdown pose is drawn agape), "a huge bite like Carvanha's".

**The hunt bite** is rendering only. `HUNT_BITE_PERIOD` (personality.ts) gives a snap period per chase state —
approach 1.6 s, circle 1.4 s, rush 0.8 s, retaliate 1.1 s — and `PokemonLayer.clipTime` plays the species' clip once
every period of the entity's time in that state (`stateT`), the idle loop between; the cast from `castAt` still wins.
Clocking by `stateT` means every chase phase OPENS with a snap (the rush begins with a bite) and a shoal never snaps in
unison. Wild and partner alike; the sim is untouched. Reviewed in the pane with a Carvanha and a Sharpedo set
circling the trainer: both gape at 0.13 s into the phase, are shut at 0.25 s, and idle at 0.9 s.

**Sharpedo's rig** (`art/rigs/sharpedo-bite.json`, 78×102, frame 0) is the whole body rearing rather than a head
lifting: the BODY (everything but the tail, the lower jaw and the near pectoral fin) rotates up to 10° about the tail
root while the JAW drops 11° about the mouth corner and is nudged to follow the hinge the body carries (dx/dy per
frame, worked from the rotation), the fin turns with the body, the tail swings against it; then the body dips 3° as
the jaw clenches 15° (a 2 px lunge, 1 px down), reopens, and chomps once more. The opened mouth is painted dark grey
with an outline edge and a white fang every fourth column; a light-grey fill closes the seam between the chin and the
fin. Two script changes carried it: a part may be marked `"under"` (drawn BENEATH the static pixels — a jaw that
closes behind the upper lip), and fills now paint when both their parts are rendered, in draw order, so an under-drawn
jaw works with a body part. Carvanha's clip re-renders byte-identical. 11 frames × 40 ms, 15 colours, 9.7 KB, at
`public/sprites/pokemon/strike/319.gif`; `STRIKE_CLIP` gains sharpedo (its shiny keeps the procedural snap).

### The idle bite, and Kingdra's drawn spring (USER FEEDBACK 2026-12-18)

The user asked for the bite to be part of the idle loop — "they bite after 5–6 s so the trainer can see their
behaviour right away" — kept it on the cast, and picked Kingdra next.

**The idle bite.** `IDLE_BITE_PERIOD` ([5, 6] s, personality.ts): a species with a STRIKE_CLIP plays its clip once
every period whatever it is doing, the period and the offset taken from the entity's own phase so no two fish keep the
same beat. `PokemonLayer.clipTime` orders the clocks: the cast from `castAt` wins, then the hunt clock during a chase,
then the idle clock; `NO_IDLE_BITE` holds it while down, in a ball or being caught. Never while a companion's BACK
shows (`keyOf` checks `back` before the clip): the first cut turned a companion to face the trainer for its bite and
back again (USER FEEDBACK 2026-12-18); from behind the procedural strike still plays on the cast.

**Kingdra's rig** (`art/rigs/kingdra-spring.json`, 46×97, frame 0): HEAD (the rect above the neck's narrowest row,
crown and both fins included) about the neck's centre, TAIL (the curl) about its root, the BODY between; the head
rears back 14° while the tail curls tighter and the body eases back a pixel, then whips forward past level (7° down;
no forward shift — the snout already touches the canvas edge, the lunge is the procedural recoil) as the tail uncurls,
and settles through a small overshoot. The neck and tail seams are painted with `"color": "below"` / `"above"` — a
fill colour sampled per column from the adjoining part, so the outline columns and shading continue — under a
`maxGap` of 4 px, after a first cut whose seam fills bridged the chin-to-body and fin-to-tail concavities as long dark
streaks. On the clip the procedural `spring` keeps its recoil, a softer pulse and the glow; the sway is the pixels'.
11 frames × 40 ms, 15 colours, 9.6 KB at `public/sprites/pokemon/strike/230.gif`. Reviewed in the pane with all three
on the idle clock: Kingdra reared at 0.13 s and forward at 0.25 s, Carvanha and Sharpedo gaping then shut.

## Kingdra's curious idle and drawn Shoot; the idle/strike split (2026-12-18)

**Variants.** Drawn clips now live in two folders: `/sprites/pokemon/idle/<dex>.gif` is the behaviour clip (IDLE_CLIP: the bite, Kingdra's curious look) and `/sprites/pokemon/strike/<dex>.gif` is a drawn cast of its own (CAST_CLIP 'strike'). Carvanha and Sharpedo cast with their idle bite (CAST_CLIP 'idle'); Kingdra casts with its Shoot clip and has no procedural STRIKE entry any more. The renderer swaps the sheet from castAt and zeroes the release tilt on a drawn cast.

**Kingdra curious (art/rigs/kingdra-curious.json, replaces kingdra-spring).** Head lifts to 14° over the neck, tail counter-curls, a smile painted onto the base frame before the cut (eye squinted into an arc, mouth corner curled) on frames 3–11, so it rides on the head part. 15 frames × 50 ms. USER FEEDBACK: "a bit more curious", "make Kingdra smile in the idle animation".

**Kingdra Shoot (art/rigs/kingdra-shoot.json).** The PMD Sprite Collab "Shoot" row was studied for choreography only; the user's ruling: the PMD sprite itself does NOT go in the game, every clip is cut from the Showdown sprite. The rig: rear back with the whole body (25°) and the face thrown up (head 40°, held three frames), a one-frame pass through neutral, then the lunge low and forward (body −18°, head −30°, eyes painted shut) with a ±1 px shake over five frames, and a three-frame settle. 16 frames × 40 ms = 0.64 s. partsRig gained `pad: [l,t,r,b]`, a wider canvas (30 px each side here) so the lunge clears the sprite's own edge; rig coordinates stay in the source frame's pixels. The billboard takes the padded aspect (106×97) at the same height, so the figure keeps its idle size.

**One GIF vs separate sheets (user question).** Measured in the dojo with a wrapped drawElementsInstanced: 14 instanced draws per frame with every Kingdra on its idle beat, 14 with the clip playing — a clip batch replaces the species batch it empties, so the extra cost is at most one draw call per species-clip in view and zero textures when no clip plays. A combined sheet would need the clip cells padded to the idle cell, a per-instance frame-range path in the shader, a multi-source baker, and would upload the clip pixels for every instance of the species whether or not it ever casts. Decision: keep separate sheets.

## Kingdra's drawn Shoot dropped; the procedural spring stays (2026-12-18, later)

USER FEEDBACK: the rigged Shoot read almost the same as the procedural spring cast Kingdra already had, so it is removed (rig, GIF and the CAST_CLIP entry; Kingdra is back in STRIKE as 'spring') and the curious smile idle stays. The CAST_CLIP 'strike' path remains in the renderer and the sheet loader for a future species, with no entries; partsRig keeps `pad`.

## Sharpedo's one huge bite; the shiny no-pulse trial (2026-12-18, later)

**Sharpedo (art/rigs/sharpedo-bite.json).** USER FEEDBACK: the bite was identical to Carvanha's (two snaps) and the jaw too small. Now ONE bite: the head lifts to 18° about the tail root while the jaw drops 32° (hinge drift compensated: dx −3, dy −7 at full gape), held three frames with a tail swing, then the snap in one frame to a +14/+16° clench with the body dipping, and a three-frame settle. 12 frames × 40 ms. Fangs are 3 px every 3 columns across the dark mouth fill. Carvanha's bite is unchanged.

**Shiny no-pulse trial.** USER REQUEST: see the shinies without the golden halo pulse. `SHINY_NO_PULSE` (personality.ts) lists kingdra, carvanha, sharpedo: their shinies render with no halo glow, and the Move dojo fields those three AS shinies (GameSession.arenaSelect makes the shiny token). Kingdra's shiny front and back Showdown sheets were vendored from the PokeAPI mirror for it (the game had only the two sharks' shiny sheets). Note the drawn clips still skip shinies (no shiny bite / curious clip), so the dojo's shiny Sharpedo and Carvanha show the plain idle loop.

## Shiny clips, and the halo off for every shiny (2026-12-18, later)

USER REQUEST: see the bite and curious clips in shiny form, and the no-pulse look on every wild, sky and boss shiny.

**Shiny clips.** The Showdown shiny GIFs are separate rips, not palette swaps: the frame counts differ and the rig's source pose sits at another frame (Kingdra shiny frame 14, Sharpedo shiny frame 38 match the normal frame 0 exactly; Carvanha's frame 0 within 3 % of silhouette). partsRig gained `variants.shiny` (src / frame / out, own fills and paints) rendered with `node scripts/partsRig.mjs <rig> shiny`, and paint colours may be `"@x,y"` (copy the base pixel there, so Kingdra's eye-clear takes the shiny skin). Clips land under `/sprites/pokemon/idle/shiny/<dex>.gif` ('shinyidle'; a future drawn cast under `strike/shiny/`, 'shinystrike'), a missing one falls back to the shiny sheet, and the renderer picks the shiny clip for a shiny entity everywhere the normal one plays (idle beat, hunt clock, cast).

**Halo.** `SHINY_HALO_PULSE = false` in personality.ts turns the golden halo pulse off for every shiny (the `shinyGlow` term); the boss aura, bioluminescence and flourish glows are untouched. `DOJO_SHINY` keeps the Move dojo fielding kingdra / carvanha / sharpedo as shinies for the review. Checked on the dojo dummy (Dondozo) flipped to shiny: no halo. **USER RULING 2026-12-18: keep, no halo** — the shiny palette alone marks the form; the toast and card copy still call them out.

## Sharpedo's mouth fill, and Kingdra's happy fin (2026-12-18, later)

**Sharpedo.** USER FEEDBACK: the open gape showed "black transparent dots". Two causes in partsRig's fill: the Showdown Sharpedo is drawn agape with see-through specks between its teeth, which travel with the jaw part; and a column the rotated jaw's thin left sliver skips, or where a lip pixel swings below the jaw's top, got no fill at all (a transparent stripe). Fixes: the fill takes the upper part's lowest pixel ABOVE the lower part's top; a column with no lower-part pixel borrows its nearest neighbour's bounds; and a `plug` option fills any bounded transparent pixel within ±n rows of the mouth zone. Both the normal and the shiny clip are re-cut.

**Kingdra.** USER REQUEST: "make its wing flap rapidly so it looks happy". The back fin (rows 34–38, cols 28–38) is now its own part, rooted at the neck and carried with the head's rotation (its root displacement under the head's tilt is added as dx/dy), and it beats every frame from frame 2 (−18…−24° up, +12…+16° down, alternating) through the whole curious lift, settling over the last three frames. Shared by the shiny cut.

## Sharpedo back on the Carvanha-style bite (2026-12-18, later)

USER FEEDBACK: the single huge bite did not read smoothly. Sharpedo's rig frames are the earlier Carvanha-style two-snap again (head lift 3→10°, jaw −4→−11° then the +10/+15° clench, a second smaller snap, 11 frames × 40 ms), on top of the fixed fill (lip-above-jaw bounds, neighbour-borrowed columns, `plug`), with 2-px fangs every 4 columns. Normal and shiny clips re-cut.

## Clip sheets revalidate (2026-12-18, later)

USER REPORT: Sharpedo kept showing the dropped huge bite after the revert. Cause: `decode()` in sprites.ts fetched every sheet with `cache: 'force-cache'`, which trusts a stale HTTP copy even when the server says revalidate (the dev server sends `no-cache`; production caches /sprites/ for a week), so a re-cut clip never reached a browser that already held the old file. The drawn clips (idle / strike and their shiny cuts) now fetch with `no-cache`: a conditional GET, a 304 and ~300 bytes when unchanged. The Showdown sheets never change and keep `force-cache`.

## Greninja's drawn Shoot cast (2026-12-18, later)

USER REQUEST: build Greninja's shoot animation on the Showdown sprite, with the PMD Sprite Collab Shoot row as reference (read with scripts/pmdRow.mjs + scripts/lib/png.mjs; reference only, nothing of it ships). The PMD row: four frames of a drawn-back ready stance, then a snap into a leaning throw held with the arm thrust forward. The Showdown frame already stands in a wide lunge with one arm stretched back, so the rig (art/rigs/greninja-shoot.json) cuts legs / upper body (an L-shaped region that keeps the crest) / arm / hand, and plays: a crouching wind-up with the arm drawn further back (4 frames), the swing over the head with the body leaning forward (2), the thrust held with the arm pointing forward-up and a one-pixel hop (3), and the recovery (4) — 14 frames × 40 ms. The hand rides the wrist and the arm the shoulder: their dx/dy per frame are the joint displacements under the parent's rotation, computed when the rig is generated. The canvas is padded 10 px on the left for the thrust. CAST_CLIP greninja = 'strike', so the drawn cast replaces the procedural flip and the release tilt; the crouch flourish before the release stays. Shiny cut from shiny frame 34 (an exact silhouette match). Checked in the dojo on Water Pulse.

## Seadra's glare idle (2026-12-18, later)

USER REQUEST: Kingdra's curious idle on Seadra, angry instead of smiling, plus Kingdra's KO. art/rigs/seadra-curious.json: body / head / tail / pectoral fin (the body claims the flank under the fin, the fin region reaches the tip pixels), the same head lift (to 14°), tail counter-curl and shift as Kingdra, and the big pectoral fin beats a few degrees (±8–10°, half Kingdra's small fin's swing, carried by the head). The paint "angry" (frames 3–11) draws a heavier brow slanting down toward the snout and narrows the eye to a slit. 15 frames × 50 ms, IDLE_CLIP seadra. No shiny cut: the game has no shiny Seadra sheet. KO: Seadra already shares Kingdra's 'keel' FAINT (2.6 s); checked in the dojo with Knock out — the grey body rolls over and sinks.

**Angrier (2026-12-18, later).** USER FEEDBACK: more angry, more head shake, a rapid fin flap. The brow is now a solid black wedge over three rows with the eye cut to a single bright pixel, and a snarl lifts the lip line at the snout; through the raised hold the head jerks 10°→17°→10° frame to frame with a 1 px side snap; the pectoral fin beats every frame of the clip (±12–16°). The paint runs frames 2–12.

**Blood-red brow (2026-12-18, later).** USER FEEDBACK: the solid black brow read flat — the wedge is now blood red (#b3101c) with a deeper lower row (#7a0a12) over the dark eye slit, so the glare reads as rage at game scale.

**The watching glare (2026-12-19).** USER FEEDBACK: no rapid head shake, no red brow — blood-red eyes and the head lowering slowly, as if watching you. The head now sinks to −12° over seven frames, holds the stare for four with a 1 px settle, and comes back up; the tail eases up to +3° against it; the fin keeps beating every frame. The brow paint is gone: the eye is painted blood red (#b3101c / #7a0a12 with a near-black pupil) frames 2–13, and the snarl at the snout stays.

**Deeper (2026-12-19).** USER FEEDBACK: lower the head a bit more. The stare now sinks to −18° (was −12°) with the tail easing to +4°; eyes, snarl and fin unchanged.

## Seaking's horn toss (2026-12-19)

USER REQUEST: Seaking's idle. Its Showdown loop is already a full twirl, so the behaviour clip is a gesture of its own: a horn toss. art/rigs/seaking-toss.json cuts frame 0 (85×69, faces left) into body (head, horn, flank; pivot at the tail root 44,30), dorsal fin and pectoral fin (children carried by the body's rotation), and the tail fan (a polygon from the root at col 41–48). The nose dips to −7° over three frames, then throws up to +14° and holds for four with the dorsal fin flared forward (+16° on top of the body), the pectoral beating (to +20°) and the tail fan sweeping against the pitch (to −7°, lagging a frame); a 1 px rise at the top; then the settle. Frames 7–11 paint the eye closed in a proud arc. 15 frames × 50 ms, pad 6 above for the horn, IDLE_CLIP seaking. No shiny cut (no shiny Seaking sheet). The fill under the dorsal fin keeps its base closed as it flares.

**Bigger, mouth open (2026-12-19, later).** USER FEEDBACK: a bigger toss with the mouth open at the top. The nose now dips to −10° and throws to +22° (was −7/+14), the dorsal flare to +20°, the pectoral beat to +24°, the tail sweep to −10°, with a 2 px rise at the hold (pad 8 above). The "shout" paint (frames 7–11) keeps the proud closed eye and opens the mouth: rows 25–28 under the upper lip go dark with a deeper throat, the lower lip stays on row 29.

**Smoother (2026-12-19, later).** USER FEEDBACK: smoother toss. The clip is now 24 frames × 40 ms (0.96 s) on smoothstep curves — rest, a 5-frame dip to −10°, a 6-frame throw to +22°, a 5-frame hold, a 7-frame settle — so no step is more than 8° and most are 2–4°; the fins ease on the same curves (the pectoral settles through −6° during the hold), the lift is 1 px above 8° and 2 px above 17°, and the shout paint runs while the body is at 17° or more (8 frames). The renderer takes a clip's length from the sheet (frames × frameTime), so the longer clip needed no code change.

## Shiny Seadra and Seaking clips (2026-12-19)

USER REQUEST: the glare and the horn toss for the shinies too. Showdown's shiny rips are separate recordings, so public/sprites/pokemon/shiny/117.gif and 119.gif (+ back/shiny) were vendored from PokeAPI like Kingdra's, and the frame whose silhouette matches normal frame 0 exactly was found by alpha-mask comparison: Seadra shiny frame 12, Seaking shiny frame 18. Each rig got a `variants.shiny` with the same choreography and recoloured paints — Seadra's snarl in the shiny's near-black outline (#28282a) with the blood-red eye unchanged; Seaking's shout in the shiny's gold skin (#d58a32), outline (#343029) and lip (#dfc1bb), and the dorsal-base fill in gold. Rendered with `node scripts/partsRig.mjs <rig> shiny` to idle/shiny/117.gif and 119.gif. DOJO_SHINY now fields Seadra and Seaking as shinies too, so the dojo shows the shiny clips.

Roster check (2026-12-19): 22 predators and 19 guardians in species.ts, 37 distinct species (Gyarados, Jellicent, Poliwrath and Walrein are both). Five have a drawn idle clip (Carvanha, Sharpedo, Kingdra, Seadra, Seaking); 32 are left — 20 predators and 16 guardians, four of them counted in both lists. Greninja has only its Shoot cast.

## Four more behaviour idles: Gyarados, Barraskewda, Poliwrath, Basculegion (2026-12-19)

USER REQUEST: idles from their behaviours and real-world species. All 40 ms frames on smoothstep curves, each with a shiny cut (shiny frames match normal frame 0 for all but Poliwrath, whose shiny frame 18 matches); IDLE_CLIP + DOJO_SHINY for all four.
- **Gyarados — the roar** (art/rigs/gyarados-roar.json, 24 f): the thunderhead of the open water. Head (poly to the neck, pivot 50,40) rears back +9° over six frames with the jaw closing and the crest laid back, holds, then snaps to −3° as the jaw (rows 62–66, hinge 27,62) drops to −23° into a wider gape, the crest flares +12°, both whiskers and the long barbel are flung, and a 1 px tremor runs through the roar; fills close the mouth (#523c3d) and the neck seam over the belly plates.
- **Barraskewda — the gape** (art/rigs/barraskewda-gape.json, 20 f): a real barracuda hangs dead still, mouth ajar on its teeth, then is gone. The body never moves; the jaw (rows 34–40, hinge 36,35) opens slowly to −18° over seven frames on a dark mouth with white teeth every third column, holds four, snaps shut in two frames with a +2° overshoot, a tail-fan flick (+4/−8) and a pelvic twitch, and a 1 px lunge.
- **Poliwrath — the shadow-box** (art/rigs/poliwrath-uppercut.json, 24 f): the ocean-crossing boxer standing over its Poliwag. Two quick 12° pumps of the near glove (a bigger swing opened a notch, since that glove is the body's own left edge in the source), then the far glove, which sits in front of the body, throws a clean −32° uppercut with a 2 px bounce; guard up, settle.
- **Basculegion — the silent moan** (art/rigs/basculegion-moan.json, 24 f): the ghost of the salmon run. The spirit plume (poly above the crest, with the soul orbs) billows ±6° the whole clip; the body rises +7° about the belly over nine frames with a 1 px lift, the jaw (rows 79–82) opens to −14° on a dark mouth for the hold, then it sinks back.


### 2026-12-19 — the four behaviour idles redesigned, and every drawn clip made seamless

USER FEEDBACK on the four idles: Gyarados's roar "looks pathetic, it barely opens its mouth and the loop transition from idle to curious state isn't smooth" (remove, think again — "perhaps close its mouth and make it swim faster like a serpent"); Poliwrath's gloves "feel cut from the middle"; Barraskewda's gape is okay but the loop transition must be smooth; Basculegion's moan is "barely doing anything, weakest of them all" (remove, think again). "I will reject these bad animations a 1000 times if they are not well thought and executed."

**Two renderer defects were behind the pops, in every clip, not just these four.**
1. *Loop-boundary pop.* The Showdown loop frame was `floor((time + phase·10) / frameTime) mod frames` with a fixed per-fish phase, and a clip cut in at whatever loop frame was showing and cut out mid-loop. Gyarados's loop is a full body wave (its tail swings from beside the head to behind it over 1.77 s), so the cut was violent. Fix (`PokemonLayer.tsx`, per-entity `ClipMemo`): the idle-beat clip is *booked* for the loop's next pass through its rest frame (frame 0 of the normal sheet; `SHINY_REST_FRAME` for a shiny, whose rip is offset — Sharpedo 38, Kingdra 14, Seadra 12, Seaking 18, Poliwrath 18, Greninja 34, found by alpha-mask match) and starts exactly there; when any clip ends, the loop's phase is shifted so it resumes from that same frame. Loops are 1.5–2.4 s, so the booking waits at most one loop. Hunt-clock bites and casts still cut in at once (violent actions). Measured in the dojo: booked at loop frame 57 → clip frame 0 at loop frame 0 → clip frame 64 → loop frame 0 (it would have been frame 6 without the shift).
2. *Pad pop.* The quad is bottom-anchored with a fixed height, so a clip cut on a padded canvas shrank the figure by the row ratio (Seaking was 10 % smaller during its toss) and a bottom pad lifted it. Fix: a clip quad is scaled by its frame height over the loop's, and `partsRig.mjs` now takes `pad: [sides, top]` only — equal columns both sides, rows above, never below — so the figure keeps its size and place. Greninja's one-sided lunge pad became `[10, 0]`; Barraskewda dropped its bottom pad (the jaw tip fits within the 61 rows).

**Designs** (USER DECISIONS 2026-12-19: serpent surge with the mouth as drawn; touch gloves + chest puff; the surge clips also move the fish in the sim):
- **Gyarados — the serpent surge** (`art/clips/gyarados-surge.json` → `scripts/loopRemap.mjs`, 65 f × 30 ms): no rig. The Showdown loop *is* a serpentine body wave, so the clip is that wave re-timed — 0.45 s at 0.5× (the coil tightens), 1.05 s at 2.6×, 0.45 s easing to 1× — normalised to two whole loops so it starts and ends on frame 0 at loop speed. A painted-shut mouth was offered and declined (≈200 invented pixels a frame). While it plays the sim runs the fish at `IDLE_SURGE` 2.0× with the bubble wake (the renderer sets `boostT` to the clip's length; Ecosystem treats it like the hunter chase burst for non-hunters). The hunter nose-tilt is now hunters-only so the surge keeps the drawn posture. Shiny: same remap of shiny/130.gif.
- **Basculegion — the charge** (`art/rigs/basculegion-charge.json`, 36 f × 40 ms, pad [0, 4]): parts body / tail fin (poly cols 53–72 rows 66–83, pivot 54,74) / plume (poly above the crest with the soul orbs, pivot 50,34) / **jaw as exact row spans** (the tongue rows 73–77 and the lower jaw rows 78–86 with its pink stripe and barbel, hinge 43,78 — 17 px long, so −16° drops the tip 5 px). A breath in (10 f: the whole fish eases back 3 px, the plume billows forward to −14°, the tail cocks +8°, the gape narrows +6°), the charge (4 f: lunge −9 px, plume to +20°, jaw −16°, tail −10°), the hold (8 f: 1-px shudder, plume fluttering 18–21°, tail beating ±10°), recover (13 f). Fills: body/jaw cols 26–42 `above` (the cavity colour per column), plume/body cols 44–62 `below` (the plume base only — wider columns painted the open water under the plume's underside black). `IDLE_SURGE` 2.2×.
- **Poliwrath — the glove touch** (`art/rigs/poliwrath-taunt.json`, 36 f × 40 ms, pad [0, 2]): the gloves traced pixel by pixel from a colour-run dump (`scripts/gifRuns.mjs`) as **spans**, so no glove is cut. Finding: the near glove *is* the body's left edge (no flank exists behind it) so it can only slide inward; the far glove sits in front of the shoulder, so it carries a `backfill` ("@69,24" — the flank colour sampled per variant) and crossing it uncovers shoulder, not a hole. Near glove +4/−1, far glove −7/+1 over four frames, they meet knuckle to knuckle for three with the whole body dipping a pixel on the thump, back over four; twice; then the **torso** (rect rows 0–44) rises 2 px on the static **legs** (rows 45–62) for a seven-frame chest puff with the far glove holding in front, a `below` fill (cols 28–66) bridging the hip; settle. Shiny frame 18.
- **Barraskewda — the gape, re-timed** (36 f × 40 ms, pad none): open to −18° over 0.6 s, a trembling 0.4 s hold, snap shut in two frames with a +2° overshoot, tail flick, pelvic twitch and a 1-px lunge, 0.3 s settle.

**Checks:** `scripts/clipCheck.mjs` — every clip's first and last frame against its loop's rest frame (normal and shiny): 0 px for the four, Seaking and Greninja (Gyarados's last frame is the loop frame before 0 by construction; the older Seadra/Kingdra/Sharpedo cuts differ by 2–8 px at rest, pre-existing). Dojo: all five play front-on at 4.8 m; Seaking and Poliwrath keep their size during the clip; the sim surge measured spdMul 2.0 and a 0.67 s wake for the clip's length (speed 2.3 → 4.9 m/s).

Tools added: `scripts/loopRemap.mjs` (speed-profile remap of a Showdown loop), `scripts/gifRuns.mjs` (one char per exact colour, runs with column indices), `scripts/gifCrop.mjs` (a zoomed crop with a pixel grid and red ticks every five pixels), `scripts/clipCheck.mjs`; `partsRig.mjs` gained `spans`, `backfill` and the `[sides, top]` pad rule.

### 2026-12-19 (later) — the slam, the bite over the live loop, Basculegion's surge, no bubbles

USER FEEDBACK on the redesigns: Poliwrath's glove touch needed more power and its eyes dimmed as it readies; Basculegion's body must keep swimming like a serpent during its idle (the still-bodied charge was "incorrect animation" — do it like Gyarados); no bubbles on the Gyarados/Basculegion speed burst; Barraskewda must take a big bite like Carvanha's, and its propeller tail must keep spinning through it.

**Poliwrath — the glove slam** (`art/rigs/poliwrath-taunt.json`, 36 f × 40 ms, pad [0,2]). The lids lower over both eyes for the whole taunt (a "dim" paint: the top rows of each eye white in the body blue, the row under them in the outline black). The gloves draw apart and up for three frames, then slam together in two — the near glove 5 px in, the far glove 8 px across — overshooting a pixel as they hit while the whole body jolts (shift up, right, left), hold, and part again; twice; then the chest swells on the legs with the far glove in front; the eyes open on the last two frames. Both gloves now carry a backfill LIST: the near glove's inner edge is backed by belly grey above and body blue below (`partsRig` backfill as `[{color, rect}…]`, first rect wins, no rect = removed), the far glove by flank blue over the shoulder and belly grey over the belly — so the draw-back shows body, never a hole.

**Barraskewda — the bite over the live loop** (`art/rigs/barraskewda-gape.json`, 45 f × 40 ms = exactly one Showdown loop). Measurement: the Showdown loop moves the WHOLE fish (the head translates ±3 px and rocks ±5°; the tail spins; silhouettes at the tail root vary by up to 13 rows per frame), so a still base with a live tail would mismatch at the root, and a fixed jaw polygon would miss on live frames. New **loop mode** in `scripts/partsRig.mjs`: `"loop": { track, range, rot, parts }` poses output frame i over composited source frame (frame + i) mod n; the track region (the head without its fins, cols 0–38 rows 6–30) is registered against the rig frame per source frame by the best alpha-mask translation (±5 px) and rotation (±5°), and the listed parts' poly + pivot are mapped through that transform before the cut — registration residuals 6–107 px of ~1000 (the fins). The jaw opens wide to −24° over nine frames, holds three, SNAPS shut past rest to +6° with a two-pixel lunge, clenches, opens again to −20° and snaps a second time, then eases to its resting gape over the last twelve frames. The tail, pelvic and fin motion is the loop's own. First frame = rest 0 px; last frame = loop frame 44 (hands over to frame 0).

**Basculegion — the serpent surge** (`art/clips/basculegion-surge.json`, loopRemap: 0.4 s at 0.5×, 1.2 s at 2.5×, 0.5 s easing 2.5→1×, scaled to three whole loops = 70 f × 30 ms, normal + shiny). `art/rigs/basculegion-charge.json` deleted. IDLE_SURGE basculegion 2.2 stays — the sim moves it while the clip plays.

**No bubbles.** The IDLE_SURGE branch in Ecosystem no longer raises `wakeT`; the surge is the body wave and the pace alone (the nose tilt was already hunters-only). Dojo: spdMul 2.2 for the boost's length, wakeT 0 throughout.

Checks: `npm run typecheck`, `npm run check`, `npm run sim` pass; `clipCheck` — 62 first/last 0 px (normal + shiny), 847 first 0 / last = loop frame 44, 902 first 0 / last = loop frame 49; dojo zooms of all three as shinies at 4.8 m.

## Armour wear — Def and Sp. Def deplete with HP, inside the health bar (2026-12-21)

USER REQUEST 2026-12-21: "For every Pokémon (wild, boss, companions), show how Def / Sp. Def gets depleted with HP in their
health bar." There was no such mechanic — a defence only moved through stages (Withdraw, Def ↓ tags) — so one was built
(`COMBAT.ARMOR`, `sim/combat.ts` `wearArmor` / `defenseOf` / `armorShown`, `Entity.armor {def, spDef}` — one nested object,
not two fields, per the V8 literal rule):

- **Wear.** Every hit of `d` on a Pokémon of max HP `M` wears the defence the hit ran into by `d / M × PER_HP` (0.6) of its
  full value, never below `FLOOR` (0.6): a physical move wears Defense, a special one Sp. Def, damage that is neither
  (a boss's body check is physical, a ball's impact physical, a legendary's storm special, a Whirlpool turn special,
  anything else `'both'`) wears both by half. `Ecosystem.applyDamage` does it, so every damage path counts.
- **Bite.** `defenseOf(t)` folds the wear into the stats the formula sees, so a pounded side cracks and the fight
  accelerates: a cracked side takes 1 / 0.6 ≈ 1.67× (dojo, Sharpedo's Crunch on the dummy: 66 → 80 → 95). The Whirlpool
  spin drain is half of a FRESH hit (`target.cs`), so the trap repeats half the opening hit and not more (the opening hit
  has already worn the Sp. Def when the drain is rolled — the sim's Whirlpool check caught it).
- **Re-hardening.** Left alone (no hit for `GAME.HEALTH_BAR_TTL` s, i.e. the bar has faded) both sides regrow at
  `REGEN_PER_SEC` (0.02) of the full value per second — ~20 s from the floor to intact.
- **The bar.** USER RULING 2026-12-21: no separate strips — ONE health bar with the armour inside it. The Defense band runs
  along the top edge (steel `#8fc5ff`), the Sp. Def band along the bottom (violet `#c4a6ff`), the HP fill between them;
  each band's width is `armorShown` = (armor − FLOOR) / (1 − FLOOR), so it empties exactly at the floor. `HUD.tsx` `HpBar`
  (`.hpbar`, a 3-row grid) draws the party cards (64 × 9 px), the boss bar (14 px, red fill, with "Def 22% · Sp. Def 88%"
  under it) and the dojo readout; `HealthBars.tsx` draws the in-world tag the same way in the shader (one frame, 0.15 tall,
  bands at 0.72–0.92 and 0.08–0.28). The HUD snapshots (`party.active[].def/spDef`, `bossBar.def/spDef`) carry the shown
  fractions.

## Third person: the trainer swims AT the surface, never above it (USER FEEDBACK 2026-12-24)

The report: at the surface the third-person trainer could be lifted "a couple feet" above the sea and kept swimming
there. Cause: the player point may rise `SKY.SURFACE_MAX_Y` 1.1 m over the waterline — a first-person allowance, so
the EYES can come up over the swell — and in third person that point is the visible trainer's chest, so a held
swim-up (or swimming forward while looking up) carried the whole body into the air.
- **The cap** (`PlayerController.surfaceMaxY`, set by the session each tick): third person, not riding →
  `SKY.SURFACE_MAX_THIRD_Y` 0.1 m; first person keeps 1.1 m. Measured: a held swim-up tops out at 0.10 m in third
  person (was 1.10), the float rests at −0.01 m; first person unchanged. No rule depends on the point being above
  the waterline (every surface test is "shallower than N metres").
- **Flat on the water** (`TrainerAvatar`): within a metre of the surface an UPWARD look no longer tips the body up
  out of the water; a downward look still does (that is the dive). Swimming: head +0.2 m, feet at the waterline.
- **The camera stays above the water with them** (`CameraRig`, `GAME.THIRD.SURFACE_CAM_Y` 0.45 m): looking up used
  to swing the chase camera down under the swell, where the sky shows through the surface and the swimmer seemed
  to hang in the air even when they were in the water.

## The arrival plays on every fresh Level 1 dive, and only there (USER RULINGS 2026-12-23)

The trainer comes to the reef by boat at the start of the journey. Two rulings the same day:
1. **Level 1 only.** `wantsArrival` requires `level.id === ARRIVAL_LEVEL` (1): a fresh dive on Level 2, 3 or 4 never
   opens with the scene. (Before, it played on the first fresh dive of ANY level for a trainer who had not seen it —
   on an account already past Level 1 that was a later level.)
2. **Every fresh Level 1 dive**, not once per trainer ("Every fresh Level 1"). The save's `arrivalSeenFor`, the
   store's `setArrivalSeen` and the Settings row "Arrival scene / Replay arrival" are gone: starting Level 1 afresh
   is the replay. Skip (button, Esc, Enter, Space) still ends it at once.

Never on a resumed dive (`GameSession.resumedDive`, set by `prepare`), never with reduced motion. The two friends'
models are fetched only while `session.arrivalDue` holds (a fresh Level 1 dive is ready or its arrival is playing)
and released when the dive begins.

## The finale, the boat's three riders, the grab and the see-through faint (2026-12-22)

User requests, 2026-12-22.

**The finale** (`src/engine/cinematic/finale.ts`, drawn by `src/render/cinematic/ArrivalScene.tsx`). The Sea World
Complete panel's main button is now **Continue**: it plays a 41.1 s closing scene over the reef Level 4 was won in and
then goes to the landing page (`start`). Six shots, each given time to be read, as in the arrival:

| From (s) | Shot | What happens |
|---|---|---|
| 0 | Reef | The trainer hangs in the water facing the camera and gives a thumbs-up, then kicks for the surface |
| 4.8 | Ascent | Up through the blue, shot from beside and a little above (from below, the sky shows through the surface and the trainer seems to fly) |
| 7.6 | Surface | The head breaks the surface; regulator out, mask up, a wave; the friends' boat races in and berths alongside |
| 13.4 | Climb | A few strokes to the hull, hands on the gunwale, the haul over the side (`climbPose`), the boat heeling toward them |
| 16.8 | Deck | Each friend steps in and shakes the trainer's hand (17.5, 18.9), then six lines per trainer (`FINALE_LINES`, from 19.9): both friends congratulate them on the Sea World, then the banter — a friend asks, the trainer claims the Sea World, the other friend asks what is next, the trainer names the Forest World |
| 36.1 | Departure | The throttle goes down at 36.5 and the boat runs for the forested plateau island (`SKY.ISLANDS[1]`): the trainer points ahead, one friend steers, the other faces the camera astern and waves goodbye to the end; title card "Next stop: Forest World" at 37.9, fade from 39.8 |

- The same machinery as the arrival: a pure timeline returning an `ArrivalFrame`, session phase `finale`
  (`session.finale`, `startFinale`, `finishFinale`, `skipCine`), and `session.cine` = whichever boat scene is playing,
  which the renderer, the camera and the swimmer all read. Skip (button, Esc, Enter, Space) ends it at once.
- It plays every time Level 4 is cleared and Continue is pressed; with reduced motion on, Continue goes straight to
  the landing page. "Replay Level 4" is unchanged. Nothing is saved by the scene; a finished run is never written
  back while it plays.
- The thumbs-up spot is the trainer's own position, brought under the surface (they may have won from a bird's
  back) and kept off the sand; the camera takes the first of eight directions whose spot is in open water.
- Dev: `#finale` prepares Level 4 and plays the scene on its own, saving nothing.

**Three Pokémon ride the boat** in both scenes (`RIDERS` in `arrival.ts`): a shiny Totodile and a shiny Starmie (a
shiny Staryu at first; swapped the same day at the user's request) on the stern bench, a Psyduck on the foredeck. They are the game's own sprite sheets on camera-facing quads, and they hop
when a line is spoken, at a splash and when the engine starts.

**The conversation is spoken** (user request, same day): three distinct young voices, one per trainer, in both boat
scenes. Every line in `src/data/trainerLines.ts` (the one script both scenes, the sim and the builder read) is a
recorded clip under `public/audio/voices/<scene>-<trainer>-<n>.m4a` — 27 clips, about 570 KB — played by
`Audio.voice()` as its caption appears and cut by `Audio.stopVoice()` on a skip.

| Trainer | Kokoro voice | Pace | Pitch |
|---|---|---|---|
| Kai | `am_puck` | 0.92 | ×1.07 |
| Marin | `af_heart` | 0.92 | ×1.05 |
| Juno | `af_bella` | 0.95 | ×1.10 |

- Made by `scripts/buildTrainerVoices.mjs` with Kokoro-82M through `kokoro-js` (model, voices and runner all
  Apache 2.0, so the clips may ship). The library is not a dependency of the game: it is installed outside the
  project and found through `KOKORO_DIR`. macOS's own `say` voices were ruled out: their licence forbids publishing.
- A voice is made younger by speaking slower and playing back faster by the pitch factor: same pace, higher voice.
- The finale's line slots went from 2.2 s to 2.7 s so the longest line (2.41 s) is finished before the next
  begins; the arrival's 2.0 s slots already fit (longest 1.81 s).
- Changing a line means re-running the builder; the sim fails if any line lacks its clip.

**Later the same day (user feedback):** the thumbs-up has its own fanfare (`Audio.victory`); the two congratulation
lines were added ahead of the banter; under way one friend turns right round to the camera and waves until the fade.

**The welcome aboard is a handshake** (first built as high-fives; the user asked for handshakes, then for hands that
really meet). Each friend steps right up to the trainer just before their turn (`GREET`; the one from the helm
waits a couple of steps off at `WAIT`) and shakes their hand for 0.8 s, with a "ta-da" on the first
(`Audio.cheer`). The two right hands truly clasp: both bodies aim their palm at one shared point
(`handshakePoint` in `finale.ts` — midway between the two, a little above the waist, pumping once the grip has
closed), and each arm is solved to it as two bones (`TrainerBody.armTo`, corrected frame to frame by where the palm
actually ended up). That holds for any pair of the three, whatever their heights; fixed arm angles left the hands
10-25 cm apart. Measured palm to palm mid-grip: 4-8 cm, i.e. the hands wrapped around each other.

**A boarding ladder and a proper helm on the boat** (user feedback, 2026-12-23; in both scenes, which share
`buildBoat`). The ladder hangs on the starboard quarter where the trainer comes aboard (`LADDER` in `arrival.ts`,
read by the boat's builder and the finale's climb): two steel rails hooked over the gunwale with a handhold above
it, six teak treads from just under the rail down into the water. The finale's climb is now up those treads —
a pull on the rails, three and a half steps hand over hand, a leg swung over the gunwale (`climbPose`,
`CLIMB_STEPS`) — in place of the haul over the bare side. In the arrival the diver steps up between the handrails
to dive. The helm went from a console with a bare ring to a steering station: a raked instrument panel (three
dials with needles, a chart screen, switches), a compass, a throttle with a red knob, a framed windscreen, and a
wooden-rimmed wheel with three spokes, grips and a hub on its column. The helm seat became a leaning post and the
one who steers stands between it and the wheel (the old spot stood them inside the wheel).

**No Lapras ferry in the finale** (user feedback, 2026-12-23): the scene is the trainer's celebration with their
friends, and Level 4 is a ferry level, so the ferry could rise beside the boat. `Ecosystem.cancelFerry()` runs when
the finale starts: a ferry under way is called off at once (the Lapras goes back under and wanders, its riders are
back in the sea) and it never calls again on that reef, which is thrown away when the scene ends. The arrival is
unchanged.

**The landing page's tune starts under the departure** (user request, same day): from the moment the throttle goes
down (`setMenuMusicEarly` in `src/audio/menuMusic.ts`), so it is already playing when the landing page arrives and
carries straight through. Like the landing page itself, it only has a tune in season and with Music on.

**The grab** (`reachOut` in `TrainerAvatar.tsx`, `reach` in `swimPose`). From 3.2 m beyond the pick-up distance, the
hand on the item's side goes out for a berry, a dropped held item or the open chest's loot — open, the trunk and the
eyes following; when the item is taken the fingers shut and the arm draws back to the chest (0.6 s). The left hand
is used while the right holds a weapon. The models' fingers are now posed (`curlL/R`, `thumbL/R` on a pose).

**The faint fades instead of shrinking.** After the 2.4 s faint the whole figure (body, hair, clothes, gear) turns
see-through over 1.1 s (`TrainerBody.setOpacity`), the way a fainted wild does; the ink outlines are dropped at once
so they do not darken the fading body.

**The dive mask** stood 12 mm off the eyes' own surface, which put its frame inside the brow and cheeks of all three
models (only the corners showed from the front). It now stands 36 mm off, with a deeper skirt.

## The trainers: three original characters on authored anime models (2026-12-21)

The start of the third-person trainer feature (plan approved 2026-12-21). The trainer becomes a body in the water, so
the roster became PokeWorld's own: **Kai**, **Marin** and **Juno** — original characters with their own names, looks
and outfits (USER RULINGS 2026-12-21: code-built bodies were rejected twice as not good enough; the trainers must be
authored 3D models; the designs were approved the same day).

- **Models.** `public/models/trainers/<id>.vrm`, loaded with `@pixiv/three-vrm` (`src/render/player/trainerVrm.ts`):
  toon shading with outlines, hair physics, facial expressions and a standard humanoid skeleton come from the file.
  The bases are VRoid's CC0 sample avatars (each file's VRM meta says `licenseName: CC0`, commercial use allowed):
  Sakurada Fumiriya → kai, Sendagaya Shino → marin, Sendagaya Shibu → juno. `scripts/buildTrainerModels.mjs` re-packs
  the 15–19 MB bases (kept in the git-ignored `data/models-src/`) with web-sized textures: ~7 MB each.
- **Style.** `src/data/trainerStyles.ts` gives each trainer its identity on the base, applied at load
  (`trainerStyle.ts`): hair, brows and skin through the toon materials' colour factors; the iris and the garments
  re-toned on a canvas, which keeps every painted fold and changes only the colours; Kai's trousers are cut to shorts
  through the texture's alpha; a per-trainer height scale so the friends stand eye to eye.
- **Poses.** `src/engine/player/trainerAnim.ts` is pure: a pose is Euler angles per joint for limbs that hang at
  rest. The loader re-bases the arms from the VRM's T-pose. `standPose` (breathing, weight shift, a wave) is the first.
- **Picker.** `TrainerStage.tsx` is a live line-up: the picked trainer steps forward and waves. Phones and tablets load
  only the picked model. Cards and profile avatars use portraits rendered from the same models by the dev page
  `#portraits`, which posts PNGs to a dev-only Vite endpoint.
- **Saved ids.** The picker's old ids map forward (`ash → kai`, `misty → marin`) in `migrateSave` and in the shared
  `parseAvatar`, so no save or profile card breaks; the API check covers it.

### Third-person view (2026-12-21, the feature's second milestone)

A dive is seen over the trainer's shoulder by default (USER RULING 2026-12-21); `V`, the HUD's view button and
Settings → View switch to first-person, which is the old code path untouched. The simulation is unchanged: the player
is still a point with a look direction, so predators, catching and combat know nothing of the view.

- **Camera** (`src/engine/player/chaseCamera.ts`, pure; dials in `GAME.THIRD`): 3.9 m behind the trainer along their
  own look direction, 0.95 m above and 0.42 m to the right (a third of that on a portrait screen). It keeps the
  trainer's exact yaw and pitch. A walk outward from the trainer finds how far it may sit before sand or rock; it snaps
  in at once and eases back out at 5 m/s. Riding a sky legendary, the dojo and the menu reef stay first-person.
- **Aiming.** The crosshair stays screen-centre, so aim rays now start at the camera (`session.aimOrigin`) and skip
  everything up to the trainer (`aimNear`): the crosshair's wild, the sky target, the auto-ball pick and the laser all
  read those. `session.throwSolution()` is the one place a throw's origin and direction come from, for the engine and
  the arc preview alike: in third person the ball leaves the trainer's right hand and converges on the crosshair's
  point (`computeThrowThird`), at the aimed wild's distance or 18 m over open water.
- **Body** (`src/render/player/TrainerAvatar.tsx`): the picked trainer's model placed on the player each frame.
  `swimPose` hangs upright and sculls when still, tips forward and flutter-kicks under way (the kick's phase is
  integrated, so a change of pace never makes the legs jump), reaches ahead at a sprint, banks into turns, whips the
  right arm through on a throw, points the team at a quarry, curls at a hit and goes limp while knocked out.
- **Sim checks** ("third-person view"): the camera stays out of sand and rock over 4,000 poses and eases out in 0.6 s;
  a hand throw lands as close to the crosshair's point as a first-person throw at 4, 12 and 25 m; the pose never snaps.
- **Dive gear** (`src/render/player/trainerGear.ts`, 2026-12-21): a low-volume mask with its strap, a regulator, a
  compact tank on a back plate and a pair of fins, built from a few toon-shaded shapes with an ink hull and hung on
  the model's own bones (head, upper chest, feet), sized from the model's measurements (eye spacing, shoulder width,
  foot length). Colours per trainer in `TrainerStyle.gear`. The pose decides it: off in the picker, on in the water
  with the mask down and the regulator in; `maskDown` 0 tips the mask back onto the forehead (for the boat).
- **Body language, second pass** (USER REQUEST 2026-12-21: feel the blow, faint when knocked out, throw like a
  person). All in `swimPose`, with whole-body asks returned in `SwimBody` (tilt, bank, a knock back and aside, a sink,
  a turn) for `TrainerAvatar` to apply to the body while the player point stays put:
  - *Throw.* The ball still leaves at once, so the body is caught at the release — turned through side-on, the
    throwing arm long and above the head (seen from behind, a throw reads by the arm coming over the top), the other
    arm tucked to the chest, a stride — then follows through: the arm sweeps down across the body, the chest keeps
    turning and bows over the front leg, the back leg swings through; 0.75 s in all.
  - *Hit.* The body is knocked back and away from the blow's side (the side alternates), the trunk folds and twists,
    the head whips then tucks, the arms fly out then guard, the knees come up, the face winces (`pose.pain` → the
    model's sad expression, eyes shut); two thirds of a second.
  - *Faint.* After the blow the body goes slack over a second and a half and settles onto its back — head lolling,
    arms drifting up, knees loose — sinking half a metre and turning slowly until the trainer comes round.
  - For the trunk, +x bends BACK: the first pass had the swimmer's chin tucked to the chest; it now lifts to look ahead.
- **Third pass on the swimmer** (USER FEEDBACK 2026-12-21, five points):
  - *Breathing.* Every ~3 s a string of bubbles leaves the regulator and rises, wobbling, to the surface
    (`TrainerAvatar`: a 48-bubble instanced pool, `breathe`); a blow knocks a few out at once.
  - *A wound-up throw.* In third person a hand throw is held for `GAME.THIRD.WINDUP` (0.16 s) before the ball leaves
    (`GameSession.pendingThrows` → `releaseThrows`, aimed where the crosshair is at the release, a slingshot's offset
    kept). The pose has the whole motion: the body coils away, the hand goes up and back behind the head with the
    elbow bent, the other arm points at the target; then the whip through the release and the follow-through. First
    person and the launcher are instant as before.
  - *Strokes that match the direction.* Swimming ahead is a front crawl (each arm reaches past the head, pulls under
    the body, recovers over the top with the elbow high; the trunk rolls with it). Backing away (`SwimInput.fwd`
    negative) the body leans back and both hands sweep forward together, pushing the water ahead.
  - *Throws as good as first person's.* The ball flies `THROW_SPEED` 1.3× faster in third person, and
    `aimThrowThird` solves the launch direction against the ball's real flight (lift, gravity, drag) so it passes
    through the crosshair's point; the distance it converges at is the aimed wild's, else that of the wild nearest
    the ray within `ASSIST` radians, else `FOCUS` (28 m). Sim: it passes nearer that point than a first-person throw
    at 4, 12 and 25 m (0.21 / 0.22 / 0.02 m against 0.35 / 0.39 / 1.52 m).
  - *The faint ends.* After 2.4 s of the faint the body shrinks away in a burst of bubbles and stays gone until the
    trainer comes round, when it grows back in a third of a second.
- **Weapons in hand.** The Ball Launcher and the Catch Laser are the first-person view's own models (`WeaponModels`
  in `WeaponView.tsx`, with world-depth materials) held in the swimmer's right hand (`HandWeapon`): placed at the
  palm, pointed along the aim, kicked by a shot, the laser's muzzle flashing. The arm holds them out ahead and to the
  side so the chase camera sees them past the swimmer's back.
- **Touch.** The aiming arc leaves the trainer's hand through `throwSolution`. On a wide touch screen the camera sits
  2.3× further to the side (`chaseSide`), so the trainer stands left of the ball counter instead of under it.

### The arrival scene (2026-12-21, the feature's fourth milestone)

Before a trainer's first dive, 18.6 seconds of story (9.6 s at first; USER FEEDBACK 2026-12-21: unhurried, a second
between its parts — the boat sits for a beat, the three are seen together before anyone speaks, each line stays two
seconds, a beat before the diver gets ready, a hold under water): the three friends race in on a speedboat, trade a line each, and
the one who dives pulls the mask down, steps onto the gunwale and goes over the side; the camera follows them under and
becomes the dive's own camera. Everything in it is PokeWorld's own: the trio, the boat, the lines.

- **Timeline** (`src/engine/cinematic/arrival.ts`, pure): `arrivalAt(frame, t, setup)` gives the whole picture at time
  t — the boat (a 78 m run-in easing to a stop, bow up while it planes, a swing broadside, a rock when the diver
  leaves it), the diver (aft deck → gunwale → an arc through the air → down to `playerStart`, turning onto the dive's
  heading), the two aboard (they turn to the diver, talk, wave), the camera's three shots (low on the water for the
  run-in; off the starboard beam for the lines; wide for the jump, through the surface, then eased into the dive's
  camera) and which of the three lines is on screen. The lines (`ARRIVAL_LINES`) are per diver: a friend, the diver,
  the other friend.
- **Session**: a new phase `'arrival'`. The reef and the sky keep living with the trainer out of everyone's reach;
  the HUD stays away; `CameraRig` hands the camera to the frame. It ends by starting and pausing the dive exactly as
  a normal entry does, so the controls prompt (or a veteran's instant dive) follows. The scene waits up to 8 s for
  the crew's models, then plays regardless.
- **Picture** (`src/render/cinematic/`): `boat.ts` is an original runabout lofted from six hull sections, flat-shaded
  with an ink hull; `ArrivalScene.tsx` places it, the two friends, the wake (the boat's own past positions, spreading
  and fading) and the splash (a ring and a crown of droplets). The diver is the reef's own `TrainerAvatar`, so there
  is no swap of bodies when the dive begins; on deck they wear the gear with the mask on the forehead.
- **When it plays**: on a fresh dive whose trainer has not had it (`save.arrivalSeenFor`, part of the cloud save),
  never on a resumed dive, never with reduced motion. Skip button, or Esc / Enter / Space. Settings → Arrival scene
  → Replay. Picking another trainer plays theirs.
- **Sound**: an outboard winding down, the mask's snap, the splash (three small synth calls in `AudioManager`).
- **Sim checks** ("arrival scene"): every trainer has three short lines with the right speakers; the boat, the crew
  and the diver move without a jump; the scene ends exactly on the dive's start and its camera.

## Battery saver defaults to OFF (2026-12-20)

USER RULING 2026-12-20: "Keep 'Battery Saver' option OFF in Settings UI." `DEFAULT_SETTINGS.batterySaver` is now `'off'`; `migrateSave` reads a stored `'auto'` (the shipped default, never a deliberate pick) as `'off'` and keeps an explicit `'on'`; the Settings segment lists Off · On · Auto, Off first. Auto (saver when discharging at or under 30 %) stays available as a choice.

## A caught Pokémon keeps its moves for life — individuals in the collection (2026-12-20)

USER FEEDBACK 2026-12-20 (annotated brief): "The Pokémon moves get different every time the trainer goes for a dive. This is incorrect. The moves should be different only when a new species gets spawned in the reef. Any Pokémon who gets caught by the trainer should persist its moves for its entire life." And the clarification: "two Gyarados can have two various moves … Whichever one the trainer catches will persist its moves for life."

- **Wild spawns still roll** (the section below): every spawn has its own pair. **Companions no longer roll per dive.**
- **The catch stores the kit** (`kits.caughtKit`): the wild's own two moves, an offensive utility swapped for the species' companion replacement ONCE at the catch (the companion rule; a shiny Horsea's Brine + Icy Wind became Brine + Water Pulse in the check), then never again. Bosses and sky birds store their fixed companion kit.
- **Individuals** (`CollectionEntry.kits`: every DISTINCT pair caught for a species token, in catch order, with a count): a second Gyarados with a different pair is a second party pick. A **party token** names the individual — the species token plus `#k` for kits[k], `#0` omitted (`gyarados`, `gyarados#1`, `gyarados__shiny#2`; `TOKEN_RE` accepts it, so the API does too; `speciesTokenOf` / `kitIndexOf` / `withKit` in species.ts; `baseSpeciesId` and `isShinyToken` see through it). The collection's keys and counts stay per species token, so the Pokédex, boards and avatars are untouched; the boss-party boards get species tokens (`speciesTokenOf`).
- **Everywhere reads the stored kit** (`kits.kitOfToken`): the brief's cards (one card per individual, a muted № beside the name when a species has several; the saved party keeps `#k` picks), `GameSession.setParty` / `swapPartner` → `Ecosystem.addPartner(…, kit)`, the HUD (via `kitOf`), the Collection detail ("Moves caught", each pair with its count) and the profile's partner career. A companion's HUD/battle token is its party token (`GameSession.partnerTokens`), so two Gyarados are two rows.
- **Legacy entries** (caught before 2026-12-20, no kits): `migrateSave` gives each ONE kit for life from `kits.legacyKit` — a deterministic companion-form roll from the token alone, so every device and the cloud agree — and writes it into the entry; `recordCatch` does the same for a catch that arrives without a kit. The save carries `kits` to the cloud verbatim (the server stores the whole save).
- **Harness**: `addPartner` without a kit (the sim, the dojo) still rolls on the dive seed (`companionKitFor`) or pins the fixed kit (`rollKits = false`).

## Pause menu: "How to Play" replaces the key legend (USER FEEDBACK 2026-12-23)

The pause menu no longer carries the four-row key legend or the "Veteran shortcuts" drawer under its buttons
(`ControlsLegend` and its styles are removed). In their place is one button, **How to Play**, between Settings and
Fullscreen: it opens the same guide a first dive shows (`HowToPlay`, touch-aware) as its own modal
(`HowToPlayOverlay`, store overlay `'howto'`) with a **Back** button — Esc or Backspace too — that returns to the
pause menu. The dive stays paused throughout.

## Lineup rows: a ✕ to remove a Pokémon (USER REQUEST 2026-12-23)

Every filled row of "Your Lineup" on the mission brief carries a small ✕ on its top-right corner that takes that
Pokémon out of the party (the same `toggleParty` the roster cell uses). It is absolutely positioned, hanging off
the corner, so the row's layout is untouched; its pointer-down never starts the row's drag, and it hides while a
row is being dragged. The two-column phone lineups get 7 px of right padding so the right column's ✕ is not clipped
by the column's scroll edge. Empty slots have none.

*Same day, USER REPORT: the lineup column had grown a horizontal scrollbar.* The ✕ hung 6 px past the rows' right
edge and its invisible touch area 6 px further, both outside the scrolling column's width. Fixed: the lineup has
7 px of right padding in every layout (the ✕ hangs into it), the touch area grows up, down and inward only, and
the column (`.brief-left`) scrolls down only (`overflow: hidden auto`). Measured `scrollWidth === clientWidth` at
1440, 1024, 900 and 740 px wide.

## Party screen polish: banded stat bars, roster search, Tip tags, bosses first (2026-12-20)

USER FEEDBACK 2026-12-20 (two annotated screenshots of the L3 brief):
- **Stat bars in the Team Strength colours** — the lineup's HP / Atk / Def bars had fixed per-stat colours (green / red / aqua); now each bar is banded like the team bar: `teamStrength.statBand` holds ONE stat to the reference pair's mean (Kingdra + Gyarados, 1.0 = a stage-2 companion) and uses the same edges (`BANDS`: < 0.85 weak = red, < 1.5 average = gold, else strong = green), the fill being the ratio over `BANDS.full` like the team bar. One colour language: a red Def bar means "weak for this reef". The tooltip names the band.
- **A search box before the sort dropdown** — `Search…` filters the reef/sky roster AND the bosses by name (label or id substring); an empty match says so.
- **"Tip:" with a lightbulb** before the brief's flavour line and the menu's line under the panel (`.tip-tag`, gold).
- **Boss Pokémon first** — the boss section (with its "field one at a time" badge) now heads the roster; the regular grid follows under a "Your Collection" eyebrow.

## Gyarados's serpent surge removed (2026-12-20)

USER RULING 2026-12-20: "Shiny Gyarados's idle speed-up animation doesn't look smooth, so let's remove it completely." The re-timed loop (`art/clips/gyarados-surge.json` → `scripts/loopRemap.mjs`) is the same design on both forms, so the clip is gone for both: the rig/clip JSON, `idle/130.gif` and `idle/shiny/130.gif` deleted, Gyarados dropped from `IDLE_CLIP`, `IDLE_SURGE` and `DOJO_SHINY`. Its untouched Showdown loop plays again; the 'collapse' KO (procedural, no clip) stays. Basculegion's surge, the other loopRemap clip, is unchanged. Ten species keep drawn clips (Carvanha, Sharpedo, Kingdra, Seadra, Seaking, Barraskewda, Poliwrath, Basculegion, Blastoise, Feraligatr). The design record below stays as the record of what was tried.

## Rolled move kits — two moves per spawn, from the learnset (2026-12-20)

USER REQUEST 2026-12-20: "a Pokémon can learn other and new moves as well … assign different moves (our existing moves of course) to our roster every time they spawn in the reef. This way, Gyarados, companion or predator, will have two various moves every time … In the party screen, show the two move names, attack damage / utility description for every Pokémon."

- **The pool** (`src/data/kits.ts`, `kitPool`): a species' own signature kit (`SPECIES_MOVES`) plus every WATER / ICE / FLYING move of the game it can learn in canon (`src/data/learnsets.ts`, GENERATED by `scripts/genLearnsets.mjs` from the PokeAPI learnsets, every method and generation — the ✓ columns of `docs/moves-learnsets.md`; 33 rollable moves, 1279 pool entries over 103 species). One entry per move NAME, so a tuned variant (`hornAttackFast`, `supersonicSlow`, `bodySlamBoss`) is never rolled beside its base move.
- **The power ceiling** (`COMBAT.KIT_ROLL.POWER_CAP` = 65 / 90 / 999 by stage 0 / 1 / 2): a LEARNED damage move may not exceed the stage's ceiling — the hand-tuned kits top out near 65 / 90 / 120, so a Horsea never rolls Hydro Pump while a Kingdra may; the species' own kit is exempt (Wailmer keeps its 85-power Body Slam option). Pools run 2–19 moves.
- **The roll** (`rollKit`): slot one is a damage move of the pool, drawn in proportion to its POWER (USER TUNING 2026-12-20: the first cut was a flat draw, which handed a Gyarados Whirlpool + Brine as readily as Hydro Pump — now a 110-power move comes up nearly four times as often as a 30-power one), slot two any other move of the pool, uniformly; a wild's kit rides the Ecosystem's OWN seeded stream (`KIT_SALT`), so layouts, schools, the chest and the shiny rolls are exactly what they were. Reinforcements roll too. Predators roll like everyone else. **Bosses keep their lore signatures** (the lore-based signatures ruling) and **sky birds** their SkyCombat kits.
- **Companions** — SUPERSEDED the same day (see the individuals section above): a caught Pokémon keeps the kit it spawned with; `companionKitFor(speciesId, seed)` (a pure function of the dive seed) now serves only the harness paths that field a companion without a collection. The dojo still strips the override and reviews the species' true kit.
- **The party screen** (MissionBrief): every roster cell shows its two moves for THIS dive as one slim chip each — the name on a tint of its type colour and ONE tag (`moveTag`: a damage move's power, a utility's effect in a word — `heals`, `Def ↑`, `slows`); the full `describeMove` line (`90 power · 7 s · 10 % chance: freezes for 1.5 s`, `Def +50 % for 6 s`) is the chip's tooltip. USER FEEDBACK 2026-12-20 on the first cut (two-line chips with the full description, plus a Def · SpD line): "too much detail is bad UX" — the card is now sprite, name, the sorted stat, two chips; Defense and Sp. Def are read by sorting on them. The lineup rows carry the two names. Different dive, different pair: the same Gyarados read Whirlpool + Brine on one seed and Brine + Surf on the next (check dives 2026-12-20).
- **Checks**: `auditKitPools` (checks.ts) rolls 120 wild and 120 companion kits per rollable species — slot one damage, no duplicate names, the companion rule, the power ceiling — and asserts a companion kit is deterministic per seed. The sim's named-move scenarios (Heal Pulse, Withdraw, Wave Crash, Whirlpool, Dive) pin the fixed kits with `Ecosystem.rollKits = false`; the full-level sims roll.
- **Not changed**: the Collection still shows a species' signature kit (its identity); `movesFor` / `companionMovesFor` remain the fixed kits behind the pools.

## Shiny reef wilds, and the learnset table (2026-12-20)

USER REQUEST: "Our wild reef pokemon don't get their shiny version in the game. We have shiny version for predators, sky and bosses. Add shiny versions of our reef roster for every level: a 20–30 % chance of a Pokémon being shiny when it spawns, so it is a special moment to catch it; 2× harder to catch, with Atk, HP and defense boosted like the predators' shiny stats."

- **The roll** (`COMBAT.REEF_SHINY.CHANCE` 0.2 — USER TUNING 2026-12-20, down from the 0.25 first cut; `scripts/checks.ts` holds it inside 20–30 %): every eligible wild in the dive's first population rolls on the dive's seed (generator.ts, after all spawns are placed, so a resume reproduces it), and every reinforcement rolls the same odds in Ecosystem (`rollReefShiny`: school members, their guardian, objective top-ups). Eligible = `reefShinyAble(species)`: not a predator (they keep their two pack-lead shinies), not a reef giant, legendary, the Lapras ferry, a trial sprite, a sky or boss-only species; chest guardians and bosses are never re-rolled.
- **The stats** (Ecosystem.spawn): HP ×2, Attack and Sp. Atk ×1.5, Defense and Sp. Def ×1.5 (USER TUNING 2026-12-20: the first cut doubled Attack like the predators' SHINY_MULT, and a shiny Horsea school knocked the trainer out in the check dive — the big health bar stays, the bite is softened). Predators and chest guardians keep their own branch.
- **The catch** (catching.ts): a shiny wild keeps `CATCH_MULT` 0.5 of the odds after the usual formula, floored at CATCH_MIN — twice as hard to hold, every ball, Razz Berry and feeding bonus still apply on top. Bosses are not caught, so they are excluded; shiny predators now take the same halving (they had none).
- **The moment** — REMOVED 2026-12-21 (USER RULING: "The trainer can spot shiny Pokémon on its own"): the "A SHINY … glitters nearby!" HUD toast within 22 m, its `SPOT_R` dial and `GameSession.shinySeen` are gone; the catch toast and `lastCatch` still say SHINY, and the trophy is its own `<id>__shiny` token.
- **The art**: every one of the 103 species now has its shiny Showdown front AND back sheet under public/sprites/pokemon/shiny and back/shiny — 146 files, 7.4 MB, vendored by the new `scripts/fetchShinySheets.mjs` from the PokeAPI sprites mirror (the same source and paths as the normal sheets, verified byte-identical on Seadra's). Sheets load on demand, so a dive only pays for the shinies it rolls. `checks.ts` now requires shiny sheets for every reef-shiny-able species.
- **Not changed**: the halo pulse stays off for every shiny (USER RULING 2026-12-18); sky shinies and boss shinies keep their own rolls and multipliers.
- **Two things the stronger shinies shook loose** (sim checks): the generator's and the Ecosystem's shiny rolls run on their OWN seeded stream (`REEF_SHINY_SALT`), so a dive's layout, schools, chest and every later random draw are exactly what they were before the feature; and a Dive burst now stops under a festival floe instead of rising through it (`MoveHost.floeCeiling`, a Drednaw diving at prey hauled out on the ice). The L3 elite-boost and chest-placement checks now expect shiny reef wilds.

The learnset table the user asked for is `docs/moves-learnsets.md`: all 103 species in rows, the game's 33 water, ice and flying moves in columns, ★ the wild kit's move, ◆ the companion replacement, ✓ learnable in canon (PokeAPI, every method and generation), with the full current kit in the last column. Nine current moves are outside their species' canon learnset (Spheal's Ice Shard, Frillish's and Jellicent's Draining Kiss, Octillery's Smokescreen, Kabutops's Aqua Cutter, Ho-Oh's and Yveltal's Wing Attack, Pelipper's Gust, Ducklett's Bubble) — kept as they are; the table is the map for a later move-learning feature.

## A special KO for every species with a drawn clip (2026-12-19)

USER REQUEST: "Add the special KO animations for all the pokemon for which we added idle/curious/attack animations." Twelve species have a drawn clip (eleven IDLE_CLIP + Greninja's drawn Shoot cast); five already had a FAINT choreography (Kingdra and Seadra keel, Carvanha and Sharpedo thrash, Greninja crumples). The other seven get one each — procedural, on the same levers as the existing three (in-plane tilt, scale, offset, alpha, flash, the grey ramp, the glow floor), never a sheet swap, so there is no new art and nothing to load. `faintPose` in PokemonLayer.tsx; FAINT / FAINT_SECONDS in personality.ts; the sim keeps the body for FAINT_SECONDS[kind] (`faintSeconds`).

| species | kind | s | what you see |
|---|---|---|---|
| Seaking | float | 2.9 | the goldfish: rolls belly-up with a wobble, then drifts UP against the sim's sink, bobbing, greying, and fades at the top |
| Gyarados | collapse | 3.0 | the giant: rears a beat (scale up, tilts back), topples nose-down like a felled tree on a gravity curve, THUDS with a shudder, greys, sinks |
| Barraskewda | spiral | 2.5 | the torpedo loses power: the nose drops, it corkscrews a full turn more, slowing, drifting sideways as it sinks out |
| Poliwrath | stagger | 2.7 | the boxer's count: sways on its feet, slowing, the knees buckle, it falls flat on its back with a bounce |
| Basculegion | depart | 2.8 | the ghost fish: the body stills and greys at once, lists, then the spirit rises, swells and flickers out with a soft glow |
| Blastoise | topple | 2.8 | the turtle: knocked over onto its shell past upside-down, bounces, rocks on the shell's curve until it settles, sinks |
| Feraligatr | deathroll | 2.6 | the crocodile: one and a half violent rolls, slowing, to end belly-up; a last lash of the tail; greys, sinks |

Checked in the dojo with Knock out (the pane's rAF stalls between screenshots here, so the body's `animT` was set by hand at three moments each and zoomed). The sim's solid-slab check then caught a side effect: a body that now lingers up to 3 s drifted INTO a festival floe, because the KO branch moved the body but skipped the slab solidity — it now gets `floeSolid` like every living entity and slips under a slab, never through it. Gates: typecheck, check, sim.

## Two simple behaviour idles: Blastoise, Feraligatr (2026-12-19)

A day of over-built drafts for four species (a shell-withdraw volley, a barrel roll, a neck-extension lunge that USER FEEDBACK called "a broken gif … its shape is distorted", a crocodile crawl) was DROPPED on the user's call; the tool fixes from it were kept (ea1b0fb). The user then gave simple specs, a first cut shipped (ddcac81), and a second round of USER FEEDBACK followed ("all four have issues": the Dewgong face marks and boost invisible, Feraligatr's jaw not filled with teeth, Blastoise's jets to be thick AND long, Drednaw's head shake barely visible). Rules carried: check the sprite's real shape before cutting — parts hug the limbs, every displaced region has a backfill or a fill, no silhouette is cut — and make the motion big enough to read at game scale.

**Dewgong — REMOVED** (USER RULING 2026-12-19: "it just doesn't look great and ruins the beautiful original gif"). What was tried, for the record: lids and a smile painted over the LIVE loop in loop mode (Showdown redraws Dewgong's face turned to the viewer mid-roll, so the paint could only ride the side-on loop frames), then the gif re-timed in place into a hang and a 3× surge with IDLE_SURGE 2.6. Rig, clip, gifs and wiring all deleted; its vendored shiny sheets stay (they are its shiny front and back). Dewgong keeps its untouched Showdown loop.

**Blastoise — the pose and the pumps** (`art/rigs/blastoise-pose.json`, 43 f × 40 ms, pad [36, 20]). The forearms are traced as spans (near: rows 25–41, its right edge the rim's own outline column; far: rows 24–41, the fist and forearm only — the blue strip right of it is the flank running down to the far leg, so it stays). A settle and hop (shift down 1, 1, up 1), then both curl 35° about their LOWER corners (so the base never swings into the body), dy −3: the near fist rises over the cannon, the far over the shell rim; each carries a backfill list — the rim's outline / white / blue columns behind the near shoulder, the rim white, plastron shade (`@60,46`), plastron outline and flank blue behind the far. It holds the pose and fires twice: a flash paint on both muzzles with a [1,1] recoil, then jets as thick as the bores at the muzzle and flaring wider as they run — the near one rows 11–21 leftward 34 px past the sprite's edge, the far one 11–13 px across its axis up-right out of the top — held for four frames and a thinner tail breaking into drops (USER FEEDBACK ×2: three times thicker, then thick AND long); then the arms come down. First and last frame 0 px vs rest (normal + shiny, shiny rest frame 71).

**Feraligatr — the shake and the bite** (`art/rigs/feraligatr-bite.json`, 31 f × 40 ms, pad [4, 6]). Three parts: body (the rest), head (poly from the snout tip over the crest and the two back spikes down the neck to the chest), jaw (the cream lower jaw hugging its own outline — the near arm's top stays with the body). The head jerks up twice (dy −4, snout +4°, the jaw riding with it; column fills `below` between head/body and jaw/body close the neck and chin seams from the chest), then the jaw swings down 28° about the hinge behind the corner while the snout lifts 5°: the mouth a dark maroon with the lip lines in the sprite's own outline colour and FULL of fangs — `partsRig` teeth gained `width` (two columns at the base, one at the tip) and `fit` (shortened to the gap instead of skipped, so they run from the tip to the hinge), every third column from both lips, up to four long (USER FEEDBACK ×2: scarier, then "the jaw isn't filled with teeth"); holds four frames, SNAPS shut past rest to +3° with a three-pixel lunge, clenches, settles. 0 px first/last (shiny rest frame 34). The older toothed rigs (Carvanha, Sharpedo, Barraskewda) do not set `fit` and render byte-identically.

**Drednaw — REMOVED** (USER RULING 2026-12-19: "remove Drednaw's animation as well, you didn't do a good job"). For the record: a 2-px head jab (invisible), a ±12° head rotation (tore the shape at the horn and the near leg, which stand in front of the head), a vertical head toss (opened a band under the chin), a parts-free 23-px lunge over the live loop (read subtle), and a staged 48-px pounce with a held coil, an arc and speed lines — all dropped. Drednaw keeps its untouched Showdown loop. Lesson: a still-bodied or slide-only motion on a wide, low, breathing sprite does not read as behaviour; do not retry Drednaw without a new idea.

Wiring: IDLE_CLIP + DOJO_SHINY for the two; SHINY_REST_FRAME blastoise 71, feraligatr 34. Checks: `npm run typecheck`, `npm run check`, `npm run sim` pass; `clipCheck` 9 0/0, 160 0/0 (normal + shiny); dojo zooms of both as shinies at 4.8 m front-on. Eleven species now have a drawn clip; 26 predators/guardians left.

## Performance pass (2026-12-24)

**Brief (user, 2026-12-24):** measure the whole game, find the bottlenecks that make it smoother and faster when
fixed — without compromising the game design, Pokémon moves, animations, lore behaviour, the third-person trainers
or the game loop. Asked where it feels slow: *phones and tablets, loading and the first dive*.

**Rule of the pass: lossless only.** Same geometry, textures, materials, shader output, AI, timings and RNG order.
Two proofs stay in the repo: `pwPerf.trainerParity()` (pixel diff of every trainer, old against new) and
`npm run sim:hash` (a fingerprint of eight fixed-seed runs that must not move).

### Measured (Chrome, M1 Pro, High quality, 1536×1152 canvas)

| Scene | Draw calls before | after | HUD store writes/s before | after |
|---|---|---|---|---|
| Level 1, third person | 218-220 | 136-139 | 9-16 | 8 |
| Level 1, first person | 100-102 | 96 | — | 9 |
| Level 4, roaming | 195 | 109 | 9-16 | 9 |
| Level 4, boss fight, party of 6 | 210-211 | 113-130 | 47-76 | 8-17 |

| | before | after |
|---|---|---|
| Trainer alone (Kai / Marin / Juno), draw calls with gear | 121 / 88 / 86 | 40 / 42 / 42 |
| Trainer files (Kai / Marin / Juno) | 7.6 / 6.8 / 7.5 MB | 4.06 / 3.37 / 3.78 MB |
| All three (the arrival needs them) | 21.9 MB | 11.2 MB |
| First JavaScript download | includes the VRM libraries | 205 kB (52 kB gzipped) of them load on demand |
| Simulation, eight fixed-seed runs (node profile) | 5932 ms | 4377 ms |

JS time per frame on this Mac went from roughly 2-4.6 ms to 1.2-1.9 ms; the Browser pane's timing is noisy, so the
draw-call, byte and profile figures above are the ones to trust. **Not measured: a real phone.** `?perf=1` puts a
readout on screen so the numbers can be read on the device.

### What changed

1. **Trainer** (`trainerVrm.mergeAlikeMeshes`): a VRoid model is ~100 skinned meshes, most of them hair strands drawn
   identically. Meshes sharing parent, skeleton, material and layout become one. Parity: 0 differing pixels in most
   shots, 1-23 isolated pixels (≤ 0.005 %) on hair-strand seams in the rest — three.js already ordered those strands
   by view, so the seam winner was never fixed.
2. **Loading** (`scripts/buildTrainerModels.mjs`): only the face shapes of the three expressions the game drives
   (blink, joy, sorrow) are kept; textures are lossless WebP where the decoded pixels match the PNG byte for byte
   (all 90 did). Parity against the old files: 0 differing pixels in all 18 shots. Each file is downloaded once per
   page; the mission brief starts the download (and the two friends' before a fresh Level 1 dive); `/models` and
   `/audio` are cached by the host.
3. **HUD**: `setHud` writes only fields whose value changed; the status chips select the values they show.
4. **Render churn**: a Pokémon batch's eight per-instance attributes are one interleaved buffer uploaded for the
   instances in use; empty batches and empty effect pools (move effects, health bars, talk marks, balls, confetti,
   burrows) are hidden and upload nothing.
5. **Engine**: the floor height was 44 % of all simulation time (28 `Math.sin` per call). The noise lattice values
   are remembered — the same doubles, so heights are bit for bit the same. The neighbour grid reuses its buckets and
   only walks occupied cells.
6. **Pixels**: the water dome and the sea surface each computed the underwater AND the open-air look for every
   pixel; now only the side in view (both inside the blend band at the waterline). The sprite shader skips its four
   colour look-ups where all four texels are the transparent index.

### Measured and left alone

Autosave (7.7 KB, 0.04 ms a write), `enforcePosse` (0.6 % of the simulation), move kits (not on the profile), the
obstacle push-out (6 %; a grid would have to prove the same push order). Out of scope because they would trade looks
or behaviour: one sprite atlas for all species, simpler trainer models, fewer Pokémon or effects on phones.

### Rough trainer outlines → the render resolution rule reworked (2026-12-24)

**User feedback (2026-12-24, finale screenshot):** "The outline of the trainer (its body, clothes, hair) all looks
pixelated and rough. Previously, it was buttery smooth and gave a HD feel. I want that high-definition trainer
design back."

**Finding.** The trainers were not changed by the performance pass: the build from before it (fe6072a), run side
by side at the same resolution, draws the same outline. What differs is the resolution. The canvas has no
multisampling on a retina screen and renders at up to 1.5×; at 1× an ink outline one pixel wide breaks into dots,
and every hard edge (the boat's rails too) stair-steps. `AdaptiveDpr` had walked the game down to 1× and left it
there: it stepped down after two slow seconds whatever the cause, and climbed back only after six seconds under
17.2 ms each — which a 60 Hz screen dropping two frames a second never reaches. A browser capping the page at
30 fps on battery, a throttled window or the models parsing was enough. Why frames ran long on the user's Mac in
that session is not known; none of those causes is something fewer pixels can fix.

**The rule now** (`src/render/adaptiveDpr.ts`, pure, played through whole sessions in `npm run check`):
- a second with a hitch (a frame over 100 ms) in it, or drawn while the page is hidden, is not judged;
- a step down is a trial — if the frame time is not at least 10 % better three seconds later, it is undone and not
  tried again for 45 s (doubling while it keeps failing);
- back up after four comfortable seconds at 55 fps or better; a step up that had to be taken back waits 15 s
  (doubling), so the resolution does not pump;
- the boat scenes hold the full resolution on a computer (phones and battery saver keep adapting).

Checks: a 30 fps cap costs 6 s of the first minute at 1.25× and never 1×; a pixel-bound GPU still settles lower;
hitches and a throttled page cost nothing; after a rough patch the full resolution is back within 16 s.

### Google button: drawn once, shown once it has settled (2026-12-24)

**User feedback (2026-12-24, screenshot):** "The Google Sign in button flickers when we click on 'Log in' and 'Sign
up' screens. Initially, it renders as 'Sign in with Google' then, it flickers for a sec and says 'Sign in as zahin'.
It creates bad UX."

Two causes. Google's script draws a button in two goes — its own plain one at once, then the real one from its
frame, which for a signed-in Google user is personal — and the card drew a fresh button on every tab change, so the
swap replayed each time. Now: one button (`continue_with`) serves both forms, in a row outside the forms that is
hidden, not removed, on the other tabs (the frame is never reloaded); the row holds its place with a quiet pill
while Google loads; the button fades in only when the frame has been given its size, or after 4 s if the frame is
blocked. Pointing at the Log in / Sign up tab starts fetching Google's script. The script is still not loaded for a
visitor who never opens a sign-in tab.

### Leaderboard: bigger, polished podium trophies (2026-12-24)

**User request (2026-12-24):** "On Leaderboard page, for every stat card, make the trophies bigger and shiny so
they are highlighted!"

The top three of every board on the leaderboard page (the six cards and the full-board view) now carry
`ShinyTrophy` (`common.tsx`): the same cup shape at 26 px (was 15), in a gold / silver / bronze metal gradient with a
glow in its own metal, a band of light that crosses the cup every 3.6 s and a star that twinkles on its rim — each
rank a beat after the one above. Reduced motion keeps the metal and the glow, without the movement. The landing
card's small top-three list keeps its small flat trophy. On a phone the rows wrap exactly as they did (6 of 30
names on a second line at 375 px, before and after).

### Avatar frames redesigned: designer art, Pokémon names, clear unlocks, progress bars (2026-12-24)

**User feedback (2026-12-24, profile screenshot):** the frames "need to be designer, a bit dramatic and gorgeous so
the users feel compelled to grind and unlock them. Give them a pokemon-related and friendly name. Be very clear on
how these frames will be unlocked." And on the plan: "Add a progress bar for a frame so users can see progress to
unlock their favourite frame."

**Kept on purpose:** the frame ids and the unlock rules (ids are stored in saves and on the server, which re-checks
the same rules — nobody loses a frame, no migration, no API change) and the trainer titles.

| Id | Name | Rarity | How to unlock (shown word for word) | Design |
|---|---|---|---|---|
| driftwood | Magikarp Splash | Starter | Yours from the start. | Red-orange scales, golden crown fin, long barbels, white tail, a splash |
| coral | Corsola Reef | Rare | Clear Level 1 — The Sunlit Shallows. | Pink coral branches with pale tips, pearls |
| kelp | Dragalge Kelp | Rare | Clear Level 2 — The Dusk Reef. | A wreath of kelp in dusk colours, a crimson plume |
| moonlit | Lumineon Moonlight | Rare | Clear Level 3 — The Night Reef. | Night-blue ring traced in neon, crescent moon, fin flares, stars |
| abyss | Lanturn Deep | Epic | Clear Level 4 — The Deep Trench. | Near-black ring, the two-orb lure blazing, lights adrift |
| flawless | Milotic Grace | Epic | Finish 5 dives without losing a lifeline. | Pearl ring, iridescent sheen, long ribbons, the tail fan |
| gilded | Shiny Charm | Epic | Catch 10 shiny Pokémon. | Beaded gold, a crown of sparkles, a travelling light |
| tide | Kyogre's Tide | Legendary | Catch Kyogre. | Sea blue cut with red glyph lines, a breaking wave, the great fins |
| leviathan | Wailord's Wake | Legendary | Catch Wailord. | Navy over cream with belly grooves, a raised fluke, foam |
| dexmaster | Pokédex Master | Mythic | Catch all 103 species. | A Poké Ball ring set with gems in a prism rim |
| primal | Primordial Sea | Mythic | Catch a shiny Kyogre. | Deep night veined with molten gold, a crest of blades, embers |

**Art** (`src/ui/components/AvatarFrame.tsx`): original ornaments drawn in SVG — motifs and colours of the Pokémon,
no sprites or official artwork — in a canvas 30 % larger than the avatar. Three levels of detail by drawn size:
64 px and up, every ornament and its movement; 36–63 px, every ornament, still; under 36 px (leaderboard rows, the
partner tag), the ring and one accent, nothing moving. Reduced motion stops all of it.

**Picker** (profile → Change frame): every frame in full colour, locked or not; name, rarity and the unlock
sentence always shown; `★ Equipped` / `✓ Unlocked`, or a **progress bar** with the count (`7 / 10 shinies`,
`62 / 103 species`, `0 / 1 Kyogre caught`). Tapping a locked frame opens a preview — the frame on the trainer's own
avatar, the large bar and what is left (`3 more shinies to go`); it equips and saves nothing. Every figure comes
from `progress()` in `src/data/frames.ts`, which reads the inputs the unlock rules read.

DEV review page: `#frames` (all eleven at every size the game draws them, and the picker at three stages).
Not included: a celebration when a frame is earned, new frames, changed unlock difficulty.

## Memory pass (2026-12-24)

**User report (2026-12-24):** Chrome's tab card said "Using heavy RAM: 903 MB" — reduce it without compromising the
game loop, Pokémon and trainer animation, moves, designs or held items. So, lossless only: memory the game holds but
no longer uses.

**The measuring stick** — `npm run mem` (`scripts/memProbe.mjs`): launches the installed Chrome with a throwaway
profile, plays fixed checkpoints over the DevTools protocol and reads each process's physical footprint with macOS
`footprint` (the figure the tab card shows). `--dev` measures the dev server, `--heap` adds a heap snapshot summary,
`--landing` watches the landing page settle. Every reading is taken after a forced garbage collection.

### What the tab uses (MB, fresh tab, M1 Pro)

| Checkpoint | Production before | after | Dev server before | after |
|---|---|---|---|---|
| Landing page (8 s in) | 288 | 263 | 379 | 304 |
| Boat arrival, three trainers | **424** | **234** | **486** | **224** |
| Level 1, playing | 208 | 166 | 269 | 207 |
| Level 4, boss fight, party of 6 | 224 | 221 | 283 | 230 |
| Finale, three trainers | 288 | 223 | 313 | 259 |
| Back on the landing page | 235 | 249 | 270 | 316 |
| After four more dives | 287 | 162 | 333 | 293 |
| **Peak** | **424** | **263** | **486** | **316** |

Readings move ±15 MB between runs. The landing page's figure is a loading transient: 251 MB at 8 s, 185 at 30 s,
168 at 60 s. JS heap is 38–61 MB in production and never grows across dives.

**About the 903 MB.** A fresh tab never came close — 486 MB at worst on the dev server, 424 in production. The
903 MB was read on a dev tab that had been open through a day of hot reloads, in a browser with extensions; most of
that is not something a player's tab has. The GPU process (400–600 MB, a separate process shared by all tabs) is not
part of the tab's figure and was not touched.

### What changed

1. **Trainer images leave the CPU once the GPU has them** (`trainerVrm.ts`): a body carried ~46 MB of decoded
   images for as long as it lived — three bodies in the boat scenes. Each image is closed after its last upload;
   images a re-tone replaced are closed at load. A restored GPU context reloads the bodies
   (`trainerContextRestored`). Parity: 0 differing pixels in 18 shots, images kept against images released.
2. **Sprite decode workers shut down when idle** (`sprites.ts`): 6 s after the last sheet, restarted on demand.
3. **Model bytes** are let go 20 s after the last body built from them; **voice clips** when their scene ends.
4. **Dev only:** a hot reload of the sprite module terminates its old worker pool instead of leaving three more
   workers alive each time.

Already in good shape and left alone: sprite sheets, cries (capped at 16), synthesised music. Not done because it
would trade looks for memory: smaller trainer textures, fewer sprite frames, dropping the reef behind the menus.

## The giants' jaw bites — Wailord, Kyogre, Primal Kyogre (2026-12-24)

**Brief (user, 2026-12-24):** idle animations for Wailord and Kyogre at the quality of the other clip species; then, on
seeing the plan under way: "Make their idle animation intimidating. Give them a nasty jaw bite as part of their idle
animation." Two decisions by question: the bite also plays **when they charge**, and **Primal Kyogre gets its own cut**.

### The sprites first (the 2026-12-19 rule)

| | Wailord `321.gif` | Kyogre `382.gif` | Primal `primal/382.gif` |
|---|---|---|---|
| Canvas, loop | 146×81, 119 f, 3.57 s | 234×55, 75 f, 2.25 s | 230×64, 69 f, 2.07 s |
| View | three-quarter, snout at the left | three-quarter, snout at the left, fins spread | the same |
| Mouth | the blue/white line, ~110 px, corner beside the eye [102,48] | the red lip over the white chin, corner behind the eye [131,37] | a glowing cyan lip, corner [127,41] |
| Body motion in the loop | 1 px | the head PITCHES: the lip rises 7–8 px, the chin grows 16 → 21 rows | the lip rises 10 px |
| Room under the jaw | none | none | 9 rows |
| Shiny rest frame | 111 | 43 | 18 (`SHINY_REST_FRAME['kyogre:primal']`) |

- No jaw can drop below the canvas (the game anchors the bottom row), so the gape is made **upward**: the body rears on a
  top-padded canvas (`pad` [4,17] / [3,10] / [3,4]).
- Kyogre's fins must keep beating: both Kyogre rigs are **loop mode** at the loop's own 30 ms, one whole loop long.
- Kyogre's head pitches, so a rigid jaw polygon re-aimed by the tracker is a pixel off on some frames and splits the lip.
  `partsRig.mjs` gained **`lip`** on a part: the part's top edge is snapped, per column and per frame, to the row after
  the lowest lip-coloured pixel within ±search rows. The jaw polygon is then simply "everything under the lip between the
  snout and the mouth corner". It also gained a **`recolor`** paint (an exact colour swapped over the whole frame — the eye's
  yellow is used by no other pixel, so the flare needs no tracking). Carvanha's, Feraligatr's and Barraskewda's rigs recut
  byte-identical after the change.

### The three clips (each with a shiny cut)

- **Wailord — The Maw** (`art/rigs/wailord-maw.json`, 45 f × 40 ms = 1.8 s, cut from frame 0). Two parts split along the
  lip by spans (per column, the first pale pixel from row 30 down): the whole upper body, and the white pleated jaw.
  A glare (a dark brow slash, the eye red) for 0.24 s; the cave opens over 0.68 s (upper body +11°, jaw −5°, the whale
  rearing 6 px: about 28 px of gape at the snout); a dark maw with a saw of cream fangs on both jaws (2 px at the base, up
  to 6 long, every fourth column); held 0.32 s trembling; SNAPS shut past rest in three frames with a 3 px lunge; recoils.
  The first cut (8.5° / −3.5°, a one-pixel comb every second column) read as a barcode and was widened.
- **Kyogre — The Sea Basin's bite** (`art/rigs/kyogre-bite.json`, 75 f × 30 ms = 2.25 s). The eye goes white-hot; the chin
  swings 15° off the lip while the body rears 9 px — a blood-red mouth with white fangs above and below; a shuddering
  hold; snap with a 2 px lunge; open to 70 %; snap harder (3 px); the jaw eases back and the last frames are the plain loop.
- **Primal Kyogre** (`art/rigs/kyogre-primal-bite.json`, 69 f × 30 ms = 2.07 s). The same on the Primal sheet, 17°. A
  gold-lit mouth with dark fangs was cut first and read as a checkered belt; the shipped cut is a **dark mouth whose fangs
  and lips glow gold**. No eye flare (the eye shares its colours with the markings).

`clipCheck` (now with a form folder and the loop-mode handover figure): Wailord first / last against the rest pose 0 / 0 px
(normal and shiny); Kyogre and Primal first frame 0 px against rest, last frame 0 px against the loop frame before rest
(normal and shiny).

### When it plays (`PokemonLayer.pickClip`, `CHARGE_BITE` in personality.ts)

- The idle beat, every 5–6 s, booked for the loop's next pass through its rest frame like every other clip.
- On a charge, cut in at once, one bite per cue: Wailord as it lands from a breach (its `recover` beat — so the jaws are
  open through the charge at the team and snap about 0.6 s into it), on a `rush` that starts with no clip playing, and as a
  `gulp` charge starts; a boss of the usual charge `CHARGE_BITE_LEAD` 0.5 s before its lunge launches (the telegraph's white
  flash hides the first half second; the gape is wide a third of a second into the lunge).
- Never while Wailord runs for the surface, is in the air, in a Bounce or sounding; in its fight a beat clip starts only if
  it is over before the next run. Never while a boss is its lair silhouette or reverting.
- Primal Kyogre's clip is its own variant (`primalidle` / `primalshinyidle`, `/sprites/pokemon/idle/primal/`), chosen while
  `e.primal.state === 'primal'`; `loopSheet` / `loopRest` follow the form. The clip sheet is requested from the start of a
  fated dive. Picture only: `npm run sim` and the fingerprint are unchanged.

### Checked, and not

- Gates: typecheck, check, sim, `sim:hash` identical on all four levels.
- Browser pane, Level 4: Wailord's Maw on the crash cue at 9 m and at 29 m; Kyogre's bite in its lunge; a shiny Primal
  Kyogre playing its own cut (clip length 2.07 s); a shiny Kyogre's idle-beat clip booked 1.1 s ahead for its rest frame and
  played; no clip booked as the lair silhouette, in the air, or while sounding (a beat forced due in each). Console clean.
- Known look: in a charge a boss already glows toward white (the charge's existing glow), so the mouth's colours are paler
  there than on the idle beat.
- Not checked: the Move Dojo (companions there show their backs, so the clip only plays facing the trainer), a caught
  Wailord or Kyogre as a companion, first person, a real phone, the memory figure after a boss dive (`npm run mem`).

### Fins and tail move through the bite (USER REQUEST 2026-12-24: "Move Wailord and Kyogre's fin and tail during the idle animation. This will make their animation more lively.")

- **Wailord.** Its clip is cut from one frame, so the flukes and the pectoral fins were frozen onto the upper body. They are
  parts of their own now, drawn under the body and carried by its turn (a child pose: the body's rotation about its hinge
  taken to the child's own pivot, plus the child's swing): the **tail flukes** (exact rows, pivot [86,8]) and the
  **pectoral fins** (everything right of x 118 under row 35, pivot [118,44]). They rise as the mouth opens (−14° / −12°:
  the fluke tip travels about 10 px), quiver and beat through the hold, slam down with the snap (+14° / +12°) and wag out
  over the recoil. Rest pose first and last, 0 px.
- **Kyogre and Primal Kyogre.** Their fins already beat (loop mode), at the loop's own slow pace. `partsRig.mjs` gained
  **`loop.cycles`**: the clip covers that many whole loops in its own length. Both rigs use 2 — the wings and the tail fin
  behind the head beat twice as fast on average and three times as fast at the height of the bite, leaving and rejoining
  the loop at its own pace; every frame is still a drawn loop frame and the last one is the loop frame before rest (0 px).
  A separate tail part was not cut for Kyogre: its head pitches through the loop, so the fin behind it is not rigid to
  anything the tracker can hold.
- Carvanha's, Feraligatr's and Barraskewda's rigs recut byte-identical after the tool change. Seen in the Level 4 fight
  (a shiny Wailord, 0.98 s into the clip: jaws wide, flukes lifted, fins flared); console clean.

### A special KO for the two giants (USER REQUEST 2026-12-24: "Add the special KO animations for Wailord and Kyogre")

Procedural, on the same levers as the other twelve (in-plane tilt, offset, scale, glow, grey drain, fade), but sized by the
body's real size — the others cap their travel at a 2.5 m body, which would barely move a 9 m whale. Primal Kyogre goes
down the same way as Kyogre (the kind is by species).

| species | kind | s | what you see |
|---|---|---|---|
| Wailord | whalefall | 3.6 | the Float Whale: a shudder through the whole body, a slow heavy roll onto its back, one last swell like a breath, then the long fall — straight down about 3.8 m, shrinking, greying, fading |
| Kyogre | trench | 3.4 | the Sea Basin Pokémon goes back to the trench it sleeps in: thrown back by the blow, it rears and its light blazes one last time, gutters out in three flickers, then tips nose-down and glides about 3.6 m into the deep, shrinking as it fades |

The body stays for `faintSeconds` (3.6 / 3.4 s instead of the generic 1.6 s); the defeat itself is announced at the KO as
before. Checks: typecheck, check, sim pass; `sim:hash` identical on all four levels. Seen in the Level 4 fights with the
body's `animT` set by hand at three moments each: Wailord mid-roll at 0.9 s, belly-up and greyed at 1.9 s, low and fading at
2.9 s; Kyogre blazing at 0.7 s, its light guttering at 1.25 s, tipped over, smaller and grey at 2.5 s. Console clean. Not
watched in real time, and not for Primal Kyogre or a shiny.

## Wailord — the Terror of the Reef (USER REQUEST 2026-12-24)

> "I am really enjoying the havoc Wailord is causing in the reef. To make it truly terrifying, make it attack and kill
> the fellow wild reef pokemon. Other pokemon will also try to run away from Wailord during the battle."

Built on the Float Whale's fight (`FLOAT_WHALE`, `Ecosystem.whaleTick`); every number below is a constant there.

### It kills the reef

| how | when | to a reef wild |
|---|---|---|
| **The Maw** (bite) | as it lands from every breach that a charge follows, and once more in the brawl or off the end of that charge if the jaws will have shut before the next wind-up starts to glow (1.4 s apart at least) | the 3 nearest within 28 m of its mouth are caught in the draught, dragged in over 1.25 s and bitten as the jaws shut: knocked out; +3 % of its max HP per bite |
| Crushed | the crash of a breach | knocked out, if it is under the falling body and less than 18 m deep |
| Shock ring | the same crash, as the ring spreads | 40 % of its max HP at full force (the companions' depth falloff) and the same stun |
| Run down | its charge at the team, a gulp charge (the herd excepted: that is the meal), its ram from below | knocked out |
| Thrown | the launch of a Bounce | 30 % of its max HP |

- The bite is the jaw clip: the sim opens the jaws at `whale.snapAt` and bites `SNAP_LEAD` (1.25 s) later, which is the
  clip's own glare + gape + hold; `PokemonLayer.pickClip` starts the clip on that cue, cutting in over a beat clip.
- A Bounce mid-snap shuts the jaws early, on whoever the draught has already brought to them.
- Killed Pokémon are bodies: their own knock-out animation, flung from the whale, the usual KO sound; a bite adds a clap
  and a small shake, the draught a rush of water. No toast (lore toasts stay silent).
- They are not caught (a KO by the team is the catch on L3/L4; this is not the team's), and they come back through the
  reef's usual respawn pressure.
- **Free attacks.** Its prey is still the team: the CAST_EVERY rule (never more than 3 s without an attack on the team)
  and the 6-second breach beat run on untouched (sim: worst gap 2.5 s, 20 breaches one every 6.0 s).
- **Nothing answers it.** Its hits on the reef go through `whaleMaul` (never `damageAbs`): no retaliation, no duel, no
  Mantine family defence; and a wild caught by one of its moves no longer turns on it either (it runs).

### The reef runs

- A wild within 18 m of the fighting whale bolts straight away from it at 1.1 × its burst, breaking off a hunt or a duel
  with a companion, until it is 28 m clear (2 s at least). Every crash sends everything within 30 m of the splash running
  for 2.5 s.
- Not: its pod, a chest's guard, a lured or mission Pokémon, a ferry rider, one in its hole or a funnel, the herd in its
  ball, one in the draught of its jaws.
- Only while it fights (not as the silhouette in its lair), and the reef is let go the moment it is down.
- **The 2026-12-04 ruling (wilds keep attacking during boss fights) stands away from the whale**: a predator out of its
  reach hunts the team as before, and one that comes back inside 18 m runs again. In practice the wilds near Wailord stop
  attacking while they flee — in the automated fights their damage to the companions roughly halved.

### Difficulty (the reason for the 3 % a bite)

Level 4 fight in the game, the same automated party of six, the hunting predators on (trainer HP pinned), seeds 11, 42,
7, 3, 19, 5:

| | Wailord down | its HP left on average | reef killed |
|---|---|---|---|
| the feature switched off | 1 of 6 | 35 % | — |
| on, no heal | 2 of 6 | 18 % | 0–9 (5 on average) |
| on, +3 % a bite (shipped) | 1 of 6, then 2 of 6 on the final build | 25 %, 22 % | 0–7 (3–4 on average) |

Headless, ten seeds: before 1 of 10, 20.3 s, 5.8 companions lost, 28 % left; shipped 2 of 10, 21.9 s, 5.5 lost, 21 %
left, 5.8 of the reef killed a fight. These fights turn on a few percent of its HP, so the win counts are noisy; the HP
left is the steadier measure.

One knock-on fix: a bite's heal could lift it back over `GULP_HP` in the middle of its wait for the One Gulp and call the
gulp off; once it has waited past `RUSH_AFTER` it now stays committed to its meal.

### Checked, and not

- `npm run typecheck`, `npm run check`, `npm run sim` pass (three new checks: the reef runs / the Maw / crushed, shocked
  and run down; the party check now also requires reef kills and that no wild turned on it); `npm run sim:hash` identical
  on all four levels (nothing outside the Wailord fight changed).
- In the Level 4 fight in the pane: a Sharpedo, a Crawdaunt and a Finizen dragged to its mouth mid-charge; two Tentacool
  at its open jaws with the rest of their group fleeing; six kills in the first 8 s of a staged fight; console clean on a
  fresh dive. One test page logged a WebGL context loss after some thirty dives in the pane; replaying that page's steps
  on a fresh page was clean.
- Not checked: played by hand in real time (all of the above is stepped), the sounds by ear, a phone, how the bite reads
  against the wind-up glow at fight distance, Level 3's bosses (untouched).

## "Deepwater" — a dark theme, in PREVIEW behind a dev switch (USER REQUEST 2026-12-25)

The user shared another designer's dark game UI and asked for a design pass in that spirit on **Landing, Menu,
Profile and Leaderboard**, with screenshots; if they like it, the whole game follows. Their answers: the single
accent is **gold**, titles use a **soft serif**. Deepwater is PokeWorld's own look (its own palette, shapes,
ornament and type); the reference lent its discipline, not its art, text or layout.

**History.** The first design (flat blue-black tiles, plain hairlines, capsule buttons, a pearl pill for the current
page) was **dropped by the user the same day as ordinary** ("nothing close to the premium UI I showed you"). The
second, below, is built as a made object: a ship's instrument case.

**How to see it (dev builds only).** `?theme=deepwater` turns it on for the tab, `?theme=off` turns it off;
`?theme=deepwater#system` is the system sheet. `src/ui/theme.ts` sets `<html data-theme="deepwater">`, loads
`src/styles/theme-deepwater.css` and the serif (Fraunces) only then. Every rule in that stylesheet sits inside one
`:root[data-theme="deepwater"]` block. A production build contains none of it (checked: no `dw-window`,
`theme-deepwater` or `Fraunces` in the built files).

**The five rules.**
1. *Material.* Petrol ink lit from above, a sea chart's depth contours and a fine grain under everything; surfaces
   are bevelled, never flat.
2. *Brass is the only accent*, and it is a metal: a foil gradient on rules, plates, dials and marks. Colour comes
   from the art (Pokémon, avatars, frames, the world painting). Inside this theme gold supersedes the coral
   call-to-action ruling of 2026-12-07; trophies keep their metals.
3. *Frames.* What matters is framed twice (an outer rule and an inner one), with an engraved bracket in each corner
   and a keystone on the top edge.
4. *Lettering.* Titles, names and figures in the serif (italic for the quiet line under a title); labels in small
   wide capitals; label and value joined by a dotted leader. The yellow wordmark is unchanged.
5. *Plates.* A button is a riveted plate: brass for the one primary action, ink with a brass rule for the rest. The
   page you are on is a brass-ruled plate with a lozenge marker.

**Tokens.** Ink `#060c0e` / `#0d181b` / `#132328` / `#1a2f35`; ivory `#f2ebdc`, text `#ece5d6`, quiet `#a7b2ac`,
dim `#8a9b96`; brass `#f9e7b4` → `#dcae52` → `#8f6522`; states kelp `#7ed0a4`, coral `#e97a6c`. Measured contrast
on the window: text 14.4, quiet 8.3, dim 6.2 (4.8 on a raised tile), ink on brass 8.9.

**Pieces** (`src/ui/components/DeepWindow.tsx`): `DeepWindow` (title bar with the compass rose and the engraved
rule, the nav rail with the trainer's medallion in a compass bezel, main, optional detail, footer, art past the right
edge), `Frame`, `Rule`, `Head`, `Dial`, `CompassRose`, `DeepChip`. On a phone the rail is an icon strip along the
bottom and windows go edge to edge.

**The four pages.**
- *Landing:* the welcome card as a framed case; tabs as engraved capitals with a brass underline; one brass plate.
- *Menu* (`MainMenu.tsx`): the next dive on the world's painting in a double frame, three brass dials (species,
  Pokémon, levels), the four levels as the legs of a voyage (roman numerals, a seal for cleared / open / locked),
  the trainer's own diver past the window's edge (`TrainerStage` gained a `fov` prop for headroom).
- *Profile* (`ProfileScreen.tsx`): the identity plate with three dials, the lifetime ledger beside the level
  records, boss teams, partner career. The card's five sections were lifted into pieces shared by both layouts.
- *Leaderboard* (`LeaderboardScreen.tsx`): The Sea World / Level 1–4 as chips in the title bar; boards as tiles
  with a brass medallion, the leader's row set larger.

**Not themed yet.** Worlds, Levels, Collection, Settings, the single-board page, the mission brief, the pause menu
and the in-dive HUD. The rail links to them and they look as before.

**Checked.** Typecheck and `npm run check`. With the switch off: no `data-theme`, no theme stylesheet, no serif
request, no `dw-` element; the rendered HTML of Menu, Profile and the landing card is byte-identical to the commit
before, and the Leaderboard differs only by the three added class names. Screenshots by `scripts/shots.mjs`
(headless Chrome; the Menu is shot with SAMPLE progress staged in a throwaway profile) at 1440×900 and 390×844.
Not checked: a real phone; the avatar and frame pickers inside the themed Profile; keyboard-only navigation.

### Deepwater is the game's look (USER RULING 2026-12-25: "The new theme looks great! Let's apply it everywhere")

- **Default on.** `src/ui/theme.ts`: `DEEP` is always true in a production build; in dev `?theme=classic` shows the
  look before it (kept for the tab), `?theme=deepwater` brings the theme back. The classic branches of the rebuilt
  screens stay in the code as a safety net until the user says to delete them. The stylesheet is imported statically
  (every rule still inside the one `:root[data-theme="deepwater"]` block) and the serif loads from `index.html`.
- **Tokens reach everything.** The theme re-points the game's own tokens on the root (`--text`, `--muted`, `--line`,
  `--panel`, `--aqua` …), so menus, dialogs and the HUD follow without being rewritten. For that, the accent's 54
  literal `rgba(53,208,255,…)` uses in `global.css` became `rgba(var(--aqua-rgb), …)`; the classic look computes to
  the same colours (checked).
- **In the window frame** (`DeepWindow`, with the rail): Menu, Worlds, Levels, Collection, Settings, Hall of Fame,
  one board in full, Trainer card. Collection and Settings reuse their views; the theme hides the view's own title and
  Back button (`.view-head`).
- **Framed cases** (`Panel` adds `.dw-framed` and the corner brackets to `strong`, `framed`, `trainer-panel` and
  `brief` panels; no brackets on a panel that scrolls): the pause menu, How to Play, the mission brief, trainer pick,
  the reset dialog, the results and defeat panels, the boss intro. The sign-in card wears the landing card's frame.
- **The in-dive HUD and the touch controls are NOT themed (USER RULING 2026-12-25, the same day):** "keep the
  Desktop, Mobile and Tablet in-game controls transparent. If they become black, the game will lose its 3D ecosystem
  feeling." A first version of this pass had restyled them as dark ink glass; that was taken out. Inside `.hud` and
  `.touch-controls` the theme sets its tokens back to their old values, and the theme's shared pieces (tiles, plates,
  badges, key caps, progress bars) are scoped with `:where(.screen, .overlay, .dw-stage, .dw-sheet-stage)` so they
  never reach in. Dialogs opened during a dive (pause, How to Play, settings, the mission overlay, the boss intro)
  stay themed. Measured: with the theme on, all 223 HUD elements on desktop and all 230 on touch (the item panel
  open) have the same computed colours, backgrounds, borders, radii, fonts, shadows, sizes and blur as with
  `?theme=classic`.
- **Trainer card fix (USER REPORT 2026-12-25):** with the avatar picker open the identity plate collapsed into a
  narrow column (the picker was a flex sibling). The plate is now a grid: who and dials on the first row, the picker
  across the full width below. Pickers, the segmented control and the switch are styled.
- **Ornament** moved to `src/ui/components/Ornament.tsx` (no dependency on `common.tsx`, so `Panel` can use it).
- **Checked.** Typecheck, `npm run check`, a production build. `node scripts/shots.mjs` captures twenty screens
  (desktop 1440×900, phone 390×844 and 852×393) into `data/design/deepwater/`. Classic (`?theme=classic`): no
  `data-theme`, no `dw-` element, accent and buttons compute to the old colours.
- **Not checked.** The results and defeat screens, the boss bar and boss intro, the single-board page, the frame
  picker, tablets, a real phone, keyboard-only navigation. `npm run sim` was not run (no simulation code changed).
- **Home in the rail (USER REQUEST 2026-12-26):** the window's rail opens with **Home** (house icon), above
  Sea World; it leads to the landing page from every window and is never the "current" item. On phones the bottom
  strip has eight items (44 px each at 375 px wide, no label clipped). Checked in the Browser pane on the menu and
  the Hall of Fame, desktop and 375×812.
- **Set aside (USER RULING 2026-12-26):** three own faces and a motivating move per trainer for the picker and the
  menu were started and then dropped for now — the beta launch comes first. Nothing of it is in the tree; the
  unfinished work (faces baked into the model build, three new standing moves, the loop) is kept as a patch in the
  git-ignored `data/wip/trainer-expressions-2026-12-26.patch`, poses untuned and unreviewed.

## Battle report: the MVP badge and upright phones (USER REPORT 2026-12-26)

- **The badge.** In the party's battle report (results and defeat, Levels 3 and 4) the "★ MVP" badge beside a long
  name was squeezed until the star and the word sat on two lines. The badge no longer shrinks or breaks
  (`flex: none; white-space: nowrap`); a long name wraps instead. Measured 49×17 px and one line at 1280×800,
  768×1024, 852×393, 375×812 and 320×640, in Deepwater and in the classic look.
- **Upright phones (found while measuring).** The results and defeat screens have no rotate gate, and on a phone
  held upright the panel was wider than the screen (448 px on a 375 px screen), cutting off KOs and Assists. The
  name column can now shrink (`minmax(0, 1fr)`); at 520 px and narrower the panel and the report use tighter
  padding and columns, the name may wrap and the badge drops under it; under 360 px the sprite column is hidden.
  At 375 px and 320 px the panel fits with every column and header visible and no sideways scroll.
- **Not checked:** the defeat screen was not staged on its own (it draws the same report component); a real phone.

## Deepwater on phones: a layout for a phone held on its side (USER REPORT 2026-12-26)

Play-tested by the user on an iPhone 14 Pro Max: upright looked fine, on its side the theme "was designed for
desktop and fighting for its life". Cause: the phone layout switched on by WIDTH only (≤ 860 px), so 932×430 got the
whole desktop window, with 34 px margins, in 348 px of height.

- **Three layouts now** (`src/styles/theme-deepwater.css`):
  - desktop and tablets (unchanged);
  - **NARROW** — an upright phone: `(max-width: 860px) and (min-height: 541px), (max-width: 559px)` (the old ≤ 860 px
    rules, which now step aside for a short, wide screen);
  - **SHORT** — a phone on its side: `(max-height: 540px) and (min-width: 560px)`, with a few extra rules up to
    800 px wide for small phones (667×375).
- **SHORT, the window.** Height is the scarce side, so the window runs to the screen's edges inside the notch and the
  home indicator (`--safe-*`), the title bar is 40 px and the footer 30 px, and the rail stays at the LEFT (142 px,
  eight rows sharing the height) rather than becoming a strip along the bottom. The medallion, the keystone and the
  diver art are hidden.
- **SHORT, the pages.** Menu: the voyage card is a band, the three dials and the four legs one row each (the whole
  page fits 932×430). Trainer card: face, name and dials on one line. Hall of Fame: two boards side by side (one on
  small phones). Worlds and Levels: one row of cards sized to the height. Collection: denser tiles; an entry keeps
  its picture beside the text (the global ≤ 540 px rule stacked a 140 px picture over it). Settings: tighter rows.
- **Outside the window, SHORT.** Sign-in: wordmark beside the card, the card fits the height. Trainer picker: stage
  at the left, cards and button at the right. Results and defeat with a battle report: summary left, report right,
  no scrolling. Every `.screen` and `.overlay` starts at the top when it does not fit (it was centred, which cut
  its top off beyond reach) and dialogs stay inside the safe area.
- **Hall of Fame rows (all sizes).** In a narrow board the trainer's NAME was squeezed to nothing under the avatar.
  Boards are size containers: at 340 px and narrower the secondary figure ("92 species") is dropped and a team shows
  its first three portraits, so the name keeps its room. Desktop boards (391 px) are unchanged.
- **Also fixed.** The Collection window filled only 760 px of an upright phone (`.dw-window.wide` out-ranked the
  full-height rule). How to Play, the pre-dive card and the boss intro focused their button with `autoFocus`, which
  on a short screen opened them scrolled to the last line; they now focus without scrolling (`focusNoScroll`,
  HUD.tsx). Level status badges never break in two.
- **In-dive HUD and touch controls: untouched** (USER RULING 2026-12-25).
- **Tool.** `node scripts/shots.mjs --only p-ls` (932×430 with the notch simulated), `p-ss` (667×375), `p-pt`
  (430×932), `t-ls` / `t-pt` (tablet): sixteen pages each.
- **Checked.** All sixteen pages at 932×430, 667×375 and 430×932; six pages on a tablet both ways; Menu, Trainer
  card, Hall of Fame and Levels at 1440×900 (unchanged). Typecheck, `npm run check`, a production build.
- **Not checked.** A real phone (the notch and home indicator are simulated; Safari's own toolbars are not); the
  single-board page, the avatar and frame pickers and the defeat screen in the new layout; `npm run sim` (no
  simulation code changed).
