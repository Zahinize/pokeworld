/**
 * Hauling out (Reef Festival, FESTIVAL.FLOE): now and then a free-roaming member of the ice crew swims to the
 * nearest floe with a seat free, climbs onto the deck and rests there a while — hat and all — before slipping
 * back into the swell. Two states of its own (`floeClimb`, `floeRest`); the deck sit reuses the ferry riders'
 * surface-clamp exemption (`aboardT`), so no Entity field is added. The ferry's call, a lure, a ball or a fight
 * all outrank a rest.
 */
import { FESTIVAL } from '@/data/festival';
import { GAME } from '@/data/gameConfig';
import type { Entity, EntityState } from './types';
import type { SimContext } from './behaviors';
import { accReset, seek, commit } from './steering';
import { HAUL_OUT_SPECIES } from '../world/floes';

const BUSY = new Set<EntityState>(['flee', 'scatter', 'retaliate', 'duel', 'support', 'ko', 'caught', 'captureAttempt', 'inflate', 'faint', 'lured',
  'ferryRise', 'ferry', 'ferryVoyage', 'ferryDisembark', 'breach', 'burrow', 'ambush']);

export const FLOE_STATES: ReadonlySet<EntityState> = new Set(['floeClimb', 'floeRest']);

/** Deck height a sitter of this size rests at, on top of `ice` (0..1, FESTIVAL.ICE) of stored blizzard ice. */
export const floeSitY = (e: Entity, ice = 0) => GAME.SURFACE_Y + FESTIVAL.FLOE.DECK + FESTIVAL.ICE.CAP_H * ice + e.species.size * 0.3;

/** Returns true when it drove the entity this tick. */
export function floeThink(e: Entity, ctx: SimContext, dt: number): boolean {
  const F = FESTIVAL.FLOE;
  if (!ctx.floes.length || !HAUL_OUT_SPECIES.has(e.species.id) || e.isBoss || e.role === 'partner') return false;

  if (e.state === 'floeClimb') {
    if (e.lured) { e.state = 'wander'; e.stateT = 0; return false; }
    e.aboardT = 0.5;
    accReset(); // the steering accumulator is shared: start from nothing, not from the last thinker's leftovers
    seek(e, e.target.x, floeSitY(e, ctx.floeIce), e.target.z, 2.0, 1.0);
    const d = Math.hypot(e.x - e.target.x, e.z - e.target.z);
    if (d < 0.9 && e.y > GAME.SURFACE_Y - 0.4) {
      e.state = 'floeRest'; e.stateT = 0; e.t1 = F.REST_S[0] + ctx.rng() * (F.REST_S[1] - F.REST_S[0]); e.talkT = 1.0;
      e.vx = e.vy = e.vz = 0;
    } else if (e.stateT > e.t2) { e.state = 'wander'; e.stateT = 0; e.aboardT = 0; } // the swim budget set at the call
    commit(e, e.species.speed * 1.1);
    return true;
  }

  if (e.state === 'floeRest') {
    e.aboardT = 0.5;
    // pinned on the deck, settling onto its spot; the integrate step's clamp keeps it on top of the swell
    const k = Math.min(1, dt * 4);
    e.x += (e.target.x - e.x) * k; e.z += (e.target.z - e.z) * k; e.y = floeSitY(e, ctx.floeIce);
    e.vx = e.vy = e.vz = 0;
    accReset();
    seek(e, e.target.x, e.y, e.target.z, 1, 1);
    commit(e, 0);
    // rest over, a lure, or worn down by a sky raid (GameSession.handleFloeStrike): back into the water
    if (e.stateT > e.t1 || e.lured || e.hp < e.maxHp * F.LEAVE_HP) { e.state = 'wander'; e.stateT = 0; e.aboardT = 0; e.vy = -1.2; e.talkT = 0.8; }
    return true;
  }

  // a free-roaming crew member, settled in its state for a bit, rolls for a rest
  if (BUSY.has(e.state) || e.stateT < 4 || e.rideK > 0 || e.dive.phase > 0 || e.hp < e.maxHp * 0.5) return false;
  if (ctx.rng() > dt / F.CALL_PERIOD_S) return false;
  let pick = -1, bd: number = F.REACH_M;
  for (let i = 0; i < ctx.floes.length; i++) {
    const f = ctx.floes[i];
    const d = Math.hypot(f.x - e.x, f.z - e.z);
    if (d < bd && (ctx.floeSeats[i] ?? 0) < F.SEATS) { bd = d; pick = i; }
  }
  if (pick < 0) return false;
  const f = ctx.floes[pick];
  const a = ctx.rng() * Math.PI * 2, r = Math.sqrt(ctx.rng()) * f.r * F.SPREAD; // even over the deck, not bunched at the middle
  e.target.x = f.x + Math.cos(a) * r; e.target.y = floeSitY(e, ctx.floeIce); e.target.z = f.z + Math.sin(a) * r;
  e.state = 'floeClimb'; e.stateT = 0; e.aboardT = 0.5;
  e.t2 = F.CLIMB_MAX_S + bd / Math.max(0.5, e.species.speed); // the climb budget: a slow Spheal 40 m out still gets there
  ctx.floeSeats[pick] = (ctx.floeSeats[pick] ?? 0) + 1;
  accReset();
  seek(e, e.target.x, e.target.y, e.target.z, 2.0, 1.0);
  commit(e, e.species.speed * 1.1);
  return true;
}
