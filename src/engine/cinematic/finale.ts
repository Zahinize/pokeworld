/**
 * The finale (USER REQUEST 2026-12-22): the Sea World is complete. The trainer gives a thumbs-up down in the reef,
 * swims up to the surface, the friends' boat races in to pick them up, they climb aboard, trade four lines — the
 * Sea World is conquered, the Forest World is next — and the boat sets off for the forested island on the horizon.
 * The picture fades and the game returns to the landing page.
 *
 * The same kind of thing as the arrival (arrival.ts): pure and deterministic, one ArrivalFrame per moment, the same
 * boat, the same three Pokémon aboard. Six shots, each given time to be read; the cuts between them are the only
 * places anything jumps.
 */
import { ARRIVAL, clamp01, lerp, onBoat, ridersAt, smooth, type ArrivalFrame, type BoatPose } from './arrival';

export const FINALE = {
  DURATION: 40.5,
  /** Where each shot begins: the ascent, the surface, the climb aboard, the deck, the departure. */
  ASCENT_SHOT: 4.8, SURFACE_SHOT: 7.6, CLIMB_SHOT: 13.4, DECK_SHOT: 16.8, DEPART_SHOT: 35.5,
  /** In the reef: the thumb goes up, comes down, and the trainer kicks for the surface. */
  THUMB: 0.7, THUMB_END: 3.2, KICK: 3.5,
  /** The ascent: how deep the shot picks the trainer up, their climb rate (m/s), and when the head breaks the surface. */
  ASCENT_FROM: -8.4, ASCENT_RATE: 3.0, BREACH: 7.62,
  /** At the surface: regulator out, mask up, a wave to the boat; the boat's run (metres, from when to when). */
  REG_OUT: 8.5, MASK_UP: 8.9, WAVE: 9.6, RUN: 78, RUN_AT: 8.7, STOP: 13.1,
  /** The climb: the swim to the hull, the haul over the gunwale, on their feet. */
  HAUL: 14.2, ABOARD: 16.3,
  /** Aboard: a high-five with each friend (the moments the palms meet), then the lines — two of congratulations,
   *  four of banter — every one spoken (the longest recorded line runs 2.4 s) with a breath after it. */
  FIVE: [17.6, 18.6] as readonly number[],
  LINES: [19.3, 21.9, 24.5, 27.2, 29.9, 32.6] as readonly number[], LINE_END: 35.2,
  /** The departure: the throttle goes down, the title card shows, the picture fades. */
  AWAY: 35.9, CARD: 37.3, FADE: 39.2, TOP_SPEED: 19,
} as const;

export { FINALE_CARD, FINALE_LINES } from '@/data/trainerLines';
import { FINALE_CONGRATS, FINALE_LINES } from '@/data/trainerLines';

export interface FinaleSetup {
  /** Where the trainer hangs in the reef for the thumbs-up, and the way they face (toward the camera). */
  ps: { x: number; y: number; z: number };
  yaw0: number;
  /** The trainer, and the two who come to fetch them. */
  hero: string;
  crew: [string, string];
  /** Where they surface, and the island the boat leaves for. */
  sx: number; sz: number;
  island: { x: number; z: number };
}

/** Where the surfaced trainer floats beside the berthed boat, where they grip the gunwale, and their spot on deck (boat-local). */
const FLOAT = { x: 1.62, z: 1.3 }, GRIP = { x: 1.3, z: 1.3 }, DECK = { x: 0.3, z: 1.2 };
/** The two friends: one by the port quarter; the other at the helm, who comes aft to greet the trainer (NEAR) and
 *  goes back to the wheel when it is time to leave. */
const PORT = { x: -0.62, z: 0.35 }, HELM = { x: 0.5, z: -0.75 }, NEAR = { x: 0.82, z: 0.18 };
/** The brag and the naming of the next world: the second and fourth lines of the banter. */
const BRAG = FINALE_CONGRATS + 1, NEXT = FINALE_CONGRATS + 3;
/** An arm going up for a high-five whose palms meet at `c`: 0 → 1 → 0. */
const fiveAt = (t: number, c: number) => smooth((t - (c - 0.34)) / 0.3) * (1 - smooth((t - (c + 0.1)) / 0.35));
/** Afloat, the chest rides at the waterline: head and shoulders clear of it. */
const FLOAT_Y = 0.04;
/** The boat swings this far as it stops, as in the arrival. */
const SWING = 0.62;

interface Plan { x: number; z: number; yaw: number; h: number; yawI: number }
const plans = new WeakMap<FinaleSetup, Plan>();
/** The berth: the boat comes in a radian off the island's bearing and stops a little short of it, the trainer afloat
 *  off its starboard quarter. */
function plan(s: FinaleSetup): Plan {
  let p = plans.get(s);
  if (!p) {
    const ix = s.island.x - s.sx, iz = s.island.z - s.sz, il = Math.hypot(ix, iz) || 1;
    const yawI = Math.atan2(-ix / il, -iz / il), h = yawI - 1.0, yaw = h + SWING;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw), ax = Math.sin(yaw), az = Math.cos(yaw);
    p = { x: s.sx - rx * FLOAT.x - ax * FLOAT.z, z: s.sz - rz * FLOAT.x - az * FLOAT.z, yaw, h, yawI };
    plans.set(s, p);
  }
  return p;
}

/** The boat at time t: waiting out at sea, the run-in and the swing to a stop (the arrival's own curve), sitting
 *  while the trainer boards and they talk, then away — the bow comes round onto the island and it climbs onto the plane. */
export function finaleBoatAt(out: BoatPose, t: number, s: FinaleSetup): BoatPose {
  const F = FINALE, b = plan(s);
  if (t <= F.AWAY) {
    const span = F.STOP - F.RUN_AT, u = clamp01((t - F.RUN_AT) / span), left = F.RUN * Math.pow(1 - u, 2.3);
    const speed = u > 0 && u < 1 ? (F.RUN * 2.3 * Math.pow(1 - u, 1.3)) / span : 0;
    const plane = clamp01(speed / 26);
    out.x = b.x + Math.sin(b.h) * left; out.z = b.z + Math.cos(b.h) * left;
    const swing = smooth((t - (F.STOP - 1.9)) / 1.9);
    out.yaw = b.h + SWING * swing;
    out.y = plane * 0.16 + Math.sin(t * 1.9) * 0.035 * (1 - plane) + Math.sin(t * 9) * 0.02 * plane;
    out.pitch = plane * 0.15 + Math.sin(t * 1.6 + 1) * 0.012;
    // it leans into the swing, and heels toward the trainer as they haul themselves over the side
    const heave = Math.sin(clamp01((t - F.HAUL) / (F.ABOARD - F.HAUL)) * Math.PI) * 0.09;
    out.roll = -Math.sin(swing * Math.PI) * 0.1 + Math.sin(t * 1.3) * 0.015 + heave;
    out.speed = speed;
    return out;
  }
  // away: integrated in small fixed steps so any two calls agree to the last digit
  const tau = t - F.AWAY, H = 1 / 30;
  let x = b.x, z = b.z, yaw = b.yaw, speed = 0;
  for (let a = 0; a < tau; a += H) {
    const m = Math.min(tau, a + H) - a, mid = a + m / 2;
    yaw = b.yaw + (b.yawI - b.yaw) * smooth(mid / 2.6); speed = F.TOP_SPEED * smooth(mid / 2.5);
    x -= Math.sin(yaw) * speed * m; z -= Math.cos(yaw) * speed * m;
  }
  yaw = b.yaw + (b.yawI - b.yaw) * smooth(tau / 2.6); speed = F.TOP_SPEED * smooth(tau / 2.5);
  const plane = clamp01(speed / 26), turn = Math.sin(smooth(tau / 2.6) * Math.PI);
  out.x = x; out.z = z; out.yaw = yaw;
  out.y = plane * 0.16 + Math.sin(t * 1.9) * 0.035 * (1 - plane) + Math.sin(t * 9) * 0.02 * plane;
  out.pitch = plane * 0.17 + Math.sin(t * 1.6 + 1) * 0.012;
  out.roll = -turn * 0.09 + Math.sin(t * 1.3) * 0.015;                  // it leans into the turn onto the island's bearing
  out.speed = speed;
  return out;
}

const FINALE_CHEERS: readonly number[] = [FINALE.STOP + 0.2, FINALE.ABOARD, ...FINALE.FIVE, ...FINALE.LINES, FINALE.AWAY + 0.2];
const _p = { x: 0, y: 0, z: 0 }, _q = { x: 0, y: 0, z: 0 };

export function finaleAt(out: ArrivalFrame, t: number, s: FinaleSetup): ArrivalFrame {
  const F = FINALE;
  t = Math.max(0, Math.min(F.DURATION, t));
  const boat = finaleBoatAt(out.boat, t, s), b = plan(s);
  out.entry.x = s.sx; out.entry.z = s.sz; out.splash = t - F.BREACH; out.splashSize = 0.4;       // a head breaking the surface, not a dive
  out.line = -1;
  if (t < F.LINE_END) for (let i = 0; i < F.LINES.length; i++) if (t >= F.LINES[i]) out.line = i;
  out.fade = smooth((t - F.FADE) / (F.DURATION - F.FADE - 0.15));
  const lines = FINALE_LINES[s.hero] ?? FINALE_LINES.kai;
  const speaker = out.line >= 0 ? lines[out.line][0] : '';
  ridersAt(out.riders, boat, t, FINALE_CHEERS);
  const away = smooth((t - (F.DEPART_SHOT - 0.2)) / 0.9);           // everyone turns to face the bow

  // ---- the trainer
  const d = out.diver;
  d.free = true; d.tilt = 0.12; d.wave = 0; d.talk = 0; d.swim = 0; d.air = 0; d.thumb = 0; d.point = 0; d.cheer = 0; d.climb = -1; d.five = 0;
  d.mask = 1 - smooth((t - F.MASK_UP) / 0.4); d.regulator = t < F.REG_OUT ? 1 : 0;
  const bob = Math.sin(t * 2.3) * 0.04;
  if (t < F.ASCENT_SHOT) {
    // in the reef: hanging in the water, facing the camera; the thumb goes up; then a look at the light and away
    const up = Math.max(0, t - F.KICK);
    d.x = s.ps.x; d.z = s.ps.z; d.y = s.ps.y + Math.sin(t * 1.4) * 0.05 + 2.6 * up * up;
    d.yaw = s.yaw0; d.thumb = smooth((t - F.THUMB) / 0.35) * (1 - smooth((t - F.THUMB_END) / 0.3));
    d.swim = smooth(up / 0.5) * 1.05; d.tilt = lerp(0.12, 0.02, smooth(up / 0.5)); d.cheer = d.thumb;
  } else if (t < F.SURFACE_SHOT) {
    // the ascent: straight up toward the light, slowing as the head comes through
    const y = Math.min(FLOAT_Y, F.ASCENT_FROM + (t - F.ASCENT_SHOT) * F.ASCENT_RATE);
    d.x = s.sx; d.z = s.sz; d.y = y; d.yaw = s.yaw0 + (t - F.ASCENT_SHOT) * 0.5;
    d.swim = lerp(1.05, 0, smooth((y + 1.3) / 1.0)); d.tilt = 0.02;
  } else if (t < F.HAUL) {
    // afloat: regulator out, mask up, an arm up for the boat; then a few strokes to its side
    const to = smooth((t - F.CLIMB_SHOT) / (F.HAUL - F.CLIMB_SHOT - 0.1));
    onBoat(boat, lerp(FLOAT.x, GRIP.x, to), 0, lerp(FLOAT.z, GRIP.z, to), _p);
    // before the boat is in, they float where they came up; the two meet as it berths
    const berthed = smooth((t - (F.STOP - 0.6)) / 0.6);
    d.x = lerp(s.sx, _p.x, berthed); d.z = lerp(s.sz, _p.z, berthed); d.y = FLOAT_Y + bob;
    const look = Math.atan2(-(boat.x - d.x), -(boat.z - d.z));           // they watch it come
    d.yaw = look; d.swim = to * (1 - to) * 2.4;
    d.wave = smooth((t - F.WAVE) / 0.35) * (1 - smooth((t - (F.STOP - 0.9)) / 0.5));
    d.cheer = d.wave;
  } else if (t < F.ABOARD) {
    // over the side: hands on the gunwale, the press, a knee on the rail, and in
    const u = (t - F.HAUL) / (F.ABOARD - F.HAUL), press = smooth(u / 0.5), inb = smooth((u - 0.5) / 0.5);
    const lx = lerp(lerp(GRIP.x, 1.08, press), DECK.x, inb), lz = lerp(GRIP.z, DECK.z, inb);
    const ly = lerp(lerp(-1.3, -0.12, press), ARRIVAL.DECK_Y, inb) + Math.sin(inb * Math.PI) * 0.22;
    onBoat(boat, lx, ly, lz, d);
    d.free = false; d.climb = u; d.yaw = boat.yaw + Math.PI / 2;        // facing inboard (to port)
  } else {
    // aboard: a high-five with each friend in turn, their congratulations, the banter, the brag, and — once under
    // way — an arm out at the island ahead
    onBoat(boat, DECK.x, ARRIVAL.DECK_Y, DECK.z, d);
    d.free = false;
    const to = (p: { x: number; z: number }) => Math.atan2(-(p.x - DECK.x), -(p.z - DECK.z));
    let face = lerp(Math.PI / 2, to(PORT), smooth((t - F.ABOARD) / 0.6));
    face = lerp(face, to(NEAR), smooth((t - (F.FIVE[0] + 0.25)) / 0.45));
    face = lerp(face, to({ x: -0.2, z: -0.2 }), smooth((t - (F.FIVE[1] + 0.3)) / 0.5));       // between the two, for the talk
    d.yaw = boat.yaw + lerp(face, 0, away);
    d.five = Math.max(fiveAt(t, F.FIVE[0]), fiveAt(t, F.FIVE[1]));
    d.talk = speaker === s.hero ? 1 : 0;
    d.thumb = out.line === BRAG ? smooth((t - F.LINES[BRAG] - 0.15) / 0.3) * (1 - smooth((t - (F.LINES[BRAG + 1] - 0.35)) / 0.3)) : 0;
    d.point = Math.max(out.line === NEXT ? smooth((t - F.LINES[NEXT] - 0.2) / 0.35) * (1 - away) : 0, smooth((t - (F.AWAY + 0.5)) / 0.5) * (1 - smooth((t - (F.FADE - 0.2)) / 0.6)));
    d.cheer = d.thumb > 0.5 || d.talk > 0.5 || d.five > 0.3 || (out.line >= 0 && out.line < FINALE_CONGRATS) ? 1 : 0;
  }

  // ---- the two friends: one by the port quarter; one at the helm, who comes aft for the welcome
  const near = smooth((t - (F.ABOARD - 1.0)) / 0.9) * (1 - smooth((t - (F.DEPART_SHOT - 0.6)) / 0.9));
  for (let i = 0; i < 2; i++) {
    const c = out.crew[i], lx = i === 0 ? PORT.x : lerp(HELM.x, NEAR.x, near), lz = i === 0 ? PORT.z : lerp(HELM.z, NEAR.z, near);
    onBoat(boat, lx, ARRIVAL.DECK_Y, lz, c);
    // facing: the way the boat goes on the run-in, then the trainer (in the water, then on deck). Under way the one
    // at the wheel faces the bow; the other turns right round to the camera astern and waves the Sea World goodbye
    // (USER REQUEST 2026-12-22)
    const seen = smooth((t - (F.STOP - 2.4)) / 1.2);
    const tx = t < F.ABOARD ? FLOAT.x : DECK.x, tz = t < F.ABOARD ? FLOAT.z : DECK.z;
    const toward = Math.atan2(-(tx - lx), -(tz - lz));
    const astern = toward < 0 ? -Math.PI : Math.PI;                    // the short way round
    c.yaw = boat.yaw + lerp(toward * seen, i === 0 ? astern : 0, away);
    c.free = false; c.tilt = 0; c.mask = 0; c.regulator = 0; c.swim = 0; c.air = 0; c.thumb = 0; c.point = 0; c.climb = -1;
    c.talk = speaker === s.crew[i] ? 1 : 0;
    c.five = fiveAt(t, F.FIVE[i]);
    // a wave as they spot the trainer; and from the stern, all the way out, a goodbye
    c.wave = Math.max(
      smooth((t - (F.STOP - 2.2 + i * 0.25)) / 0.4) * (1 - smooth((t - (F.STOP + 0.5)) / 0.5)),
      i === 0 ? smooth((t - (F.AWAY + 0.3)) / 0.45) : 0,
    );
    c.cheer = (t > F.ABOARD - 0.3 && t < F.LINES[FINALE_CONGRATS]) || out.line === BRAG || c.talk > 0.5 || (i === 0 && t > F.AWAY) ? 1 : 0;
  }

  // ---- camera
  const cam = out.cam, fx = -Math.sin(s.yaw0), fz = -Math.cos(s.yaw0), rx = Math.cos(s.yaw0), rz = -Math.sin(s.yaw0);
  if (t < F.ASCENT_SHOT) {
    // in front of the trainer and a touch to the side, easing in; it tilts up after them as they leave
    const dist = lerp(3.5, 2.6, smooth(t / 3.2));
    cam.x = s.ps.x + fx * dist + rx * 0.6; cam.z = s.ps.z + fz * dist + rz * 0.6; cam.y = s.ps.y + 0.22;
    cam.tx = s.ps.x; cam.tz = s.ps.z; cam.ty = lerp(s.ps.y + 0.2, d.y + 0.2, 0.72); cam.fov = 46;
  } else if (t < F.SURFACE_SHOT) {
    // beside them and a little above, rising with them through the blue (looking up from below would show the sky
    // through the surface, and they would seem to fly); it stops under the surface as they go through it
    cam.x = s.sx + fx * 4.4 + rx * 2.0; cam.z = s.sz + fz * 4.4 + rz * 2.0; cam.y = Math.min(d.y + 1.5, -1.0);
    cam.tx = d.x; cam.ty = d.y + 0.1; cam.tz = d.z; cam.fov = 50;
  } else if (t < F.CLIMB_SHOT) {
    // low on the water behind the trainer's shoulder: the boat grows out of the distance and sweeps in beside them
    const ux = Math.sin(b.h), uz = Math.cos(b.h);                       // from the trainer toward where the boat comes from
    const px = uz, pz = -ux;
    cam.x = s.sx - ux * 3.4 + px * 1.15; cam.z = s.sz - uz * 3.4 + pz * 1.15; cam.y = 0.82 + (t - F.SURFACE_SHOT) * 0.04;
    const k = 0.45;
    cam.tx = lerp(d.x, boat.x, k); cam.tz = lerp(d.z, boat.z, k); cam.ty = 0.42 + smooth((t - (F.STOP - 1.8)) / 1.6) * 0.62;   // up to the two on deck as it berths
    cam.fov = lerp(44, 40, smooth((t - F.SURFACE_SHOT) / 4));
  } else if (t < F.DECK_SHOT) {
    // wide off the starboard quarter: the swim to the hull and the haul over the side
    onBoat(boat, 5.3, 1.25, 4.0, _p);
    cam.x = _p.x; cam.y = _p.y; cam.z = _p.z;
    const hy = d.free ? d.y + 0.2 : d.y + 1.0;
    cam.tx = lerp(d.x, boat.x, 0.25); cam.ty = lerp(Math.max(0.35, hy), 1.0, 0.3); cam.tz = lerp(d.z, boat.z, 0.25); cam.fov = 40;
  } else if (t < F.DEPART_SHOT) {
    // the arrival's deck shot again: a slow push in on the three of them
    const u = (t - F.DECK_SHOT) / (F.DEPART_SHOT - F.DECK_SHOT);
    onBoat(boat, lerp(4.5, 3.7, u), lerp(1.95, 1.75, u), lerp(1.75, 1.45, u), _p);
    onBoat(boat, -0.05, 1.48, 0.5, _q);
    cam.x = _p.x; cam.y = _p.y; cam.z = _p.z; cam.tx = _q.x; cam.ty = _q.y; cam.tz = _q.z; cam.fov = lerp(40, 36, u);
  } else {
    // behind the stern, rising: the boat pulls away down the line to the island, its wake opening behind it
    const u = clamp01((t - F.DEPART_SHOT) / (F.DURATION - F.DEPART_SHOT)), ix = -Math.sin(b.yawI), iz = -Math.cos(b.yawI);
    const run = Math.hypot(boat.x - b.x, boat.z - b.z);
    cam.x = b.x - ix * (9.5 - run * 0.3) - iz * 2.6; cam.z = b.z - iz * (9.5 - run * 0.3) + ix * 2.6; cam.y = lerp(2.1, 5.2, smooth(u));
    const ahead = lerp(5, 30, smooth(u));
    cam.tx = boat.x + ix * ahead; cam.tz = boat.z + iz * ahead; cam.ty = lerp(1.3, 3.2, smooth(u)); cam.fov = lerp(42, 36, smooth(u));
  }
  return out;
}
