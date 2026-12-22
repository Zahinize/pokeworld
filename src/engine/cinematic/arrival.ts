/**
 * The arrival (2026-12-21): before a trainer's first dive, three friends race in on a speedboat, trade a line each,
 * and the one who dives pulls the mask down and goes over the side — the camera follows them under and hands over
 * to the dive. Pure and deterministic: everything on screen at time t comes out of arrivalAt(), so the engine, the
 * renderer and the sim check all read the same scene.
 *
 * Yaw follows the player's convention: forward = (−sin yaw, 0, −cos yaw), right = (cos yaw, 0, −sin yaw).
 * Boat-local coordinates: +x starboard, +y up from the waterline, +z aft (the boat's bow points down −z).
 */
/** The only level whose fresh dive opens with the arrival (USER FEEDBACK 2026-12-23). */
export const ARRIVAL_LEVEL = 1;

export const ARRIVAL = {
  /** The whole scene, and where its three shots begin (seconds). Unhurried (USER FEEDBACK 2026-12-21: a second
   *  between its parts, time to take each one in): the boat sits for a beat before the cut to the deck, the three
   *  are seen together for a beat before anyone speaks, each line stays two seconds, a beat passes before the
   *  diver gets ready, and the scene holds under water before the dive begins. */
  DURATION: 18.6, DECK_SHOT: 5.4, DIVE_SHOT: 13.3,
  /** The boat's run-in: metres covered and seconds until it sits still. */
  RUN: 78, STOP: 4.4,
  /** The diver: a salute, mask down, steps up to the gunwale, leaves it, hits the water; how long the scene holds at the end. */
  SALUTE: 12.6, MASK: 13.7, STEP: 14.3, JUMP: 14.9, SPLASH: 15.5, HOLD: 0.7,
  /** The three lines of banter: when each shows (seconds). */
  LINES: [6.5, 8.5, 10.5] as readonly number[], LINE_END: 12.5,
  /** The aft deck's height above the waterline, and the gunwale step the diver jumps from. */
  DECK_Y: 0.42, GUNWALE_Y: 0.74,
} as const;

export { ARRIVAL_LINES } from '@/data/trainerLines';
import { ARRIVAL_LINES } from '@/data/trainerLines';

/** The boarding ladder on the boat's starboard quarter (USER FEEDBACK 2026-12-23: the trainer climbs aboard by
 *  steps): where it hangs (boat-local x of its rails, z of its middle), its treads from the top one just under the
 *  gunwale down into the water, and how far the treads stand out from the rails. The boat's builder and the
 *  finale's climb both read these. */
export const LADDER = { x: 1.15, z: 1.3, top: 0.56, bottom: -0.74, treads: 6, half: 0.2, depth: 0.11 } as const;

export interface ArrivalSetup {
  /** Where the dive begins, and the way the trainer faces there. */
  ps: { x: number; y: number; z: number };
  yaw0: number;
  /** The trainer who dives, and the two who stay aboard. */
  diver: string;
  crew: [string, string];
  /** The camera the dive starts with (the chase camera's spot, or the trainer's eyes in first person). */
  end: { x: number; y: number; z: number };
}

export interface BoatPose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; speed: number }
export interface Person {
  /** Standing: feet on the deck. Free (in the air, in the water): the chest. */
  x: number; y: number; z: number; yaw: number;
  /** 0 = standing upright on the deck; otherwise the body's forward tip in radians (free). */
  free: boolean; tilt: number;
  /** 0–1 each: waving, talking (a livelier stance), mask over the eyes, regulator in. */
  wave: number; talk: number; mask: number; regulator: number;
  /** In the water: swim speed as a fraction of cruise. In the air: 0–1 through the dive. */
  swim: number; air: number;
  /** 0–1 each: a thumbs-up, pointing ahead, cheering. `climb` ≥ 0 while hauling out over the gunwale (0–1 through
   *  it; the point is then the feet, as when standing); −1 otherwise. */
  thumb: number; point: number; cheer: number; climb: number;
  /** 0–1: the right hand out for a handshake (gripping and pumping at 1). */
  shake: number;
}
/** One of the three Pokémon riding along: where its feet are, and which way the boat faces (a sprite, always
 *  turned to the camera). */
export interface Rider { x: number; y: number; z: number }
/** The three who ride the boat with the trainers (USER REQUEST 2026-12-22; a shiny Starmie in the Staryu's place the
 *  same day): species, sheet variant, height in
 *  metres, and their place aboard (boat-local x, y, z): two on the stern bench, one on the foredeck. */
export const RIDERS = [
  { species: 'totodile', shiny: true, h: 0.6, at: [-0.5, 0.86, 2.7] },
  { species: 'starmie', shiny: true, h: 0.62, at: [0.48, 0.86, 2.7] },
  { species: 'psyduck', shiny: false, h: 0.78, at: [-0.3, 0.93, -1.95] },
] as const;
export interface ArrivalFrame {
  boat: BoatPose;
  cam: { x: number; y: number; z: number; tx: number; ty: number; tz: number; fov: number };
  diver: Person;
  crew: [Person, Person];
  /** Which line is on screen (−1 = none). */
  line: number;
  /** Seconds since the diver hit the water (negative before), and how big the splash is (1 = a dive off the boat). */
  splash: number;
  splashSize: number;
  /** Where they went in. */
  entry: { x: number; z: number };
  /** The three Pokémon aboard. */
  riders: [Rider, Rider, Rider];
  /** 0–1: the picture fading to black (the end of the finale). */
  fade: number;
}

const person = (): Person => ({ x: 0, y: 0, z: 0, yaw: 0, free: false, tilt: 0, wave: 0, talk: 0, mask: 0, regulator: 0, swim: 0, air: 0, thumb: 0, point: 0, cheer: 0, climb: -1, shake: 0 });
export const newArrivalFrame = (): ArrivalFrame => ({
  boat: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0 },
  cam: { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, fov: 50 },
  diver: person(), crew: [person(), person()], line: -1, splash: -1, splashSize: 1, entry: { x: 0, z: 0 },
  riders: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }], fade: 0,
});

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (v: number) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The boat's swing as it stops: it comes in on `heading` and sits `SWING` further round, broadside to the camera. */
const SWING = 0.62;
/** Where the diver leaves the boat and where they land beside it (boat-local). */
const LEAVE = { x: 1.02, z: 1.35 }, LAND = { x: 2.75, z: 1.35 };
/** The run-in comes from behind the trainer's left shoulder, so the dive's first view looks away from the boat. */
const headingOf = (s: ArrivalSetup) => s.yaw0 + 2.35;

/** Where the boat sits once stopped: placed so the diver's landing point is just behind the dive's start. */
function berth(s: ArrivalSetup): { x: number; z: number; yaw: number; ex: number; ez: number } {
  const yaw = headingOf(s) + SWING;
  const ex = s.ps.x + Math.sin(s.yaw0) * 1.4, ez = s.ps.z + Math.cos(s.yaw0) * 1.4;      // the entry: 1.4 m behind the start
  const rx = Math.cos(yaw), rz = -Math.sin(yaw), ax = Math.sin(yaw), az = Math.cos(yaw);   // starboard, aft
  return { x: ex - rx * LAND.x - ax * LAND.z, z: ez - rz * LAND.x - az * LAND.z, yaw, ex, ez };
}

/** The boat at time t: a fast run-in that eases to a stop, the bow up while it planes, a swing at the end, a bob. */
export function boatAt(out: BoatPose, t: number, s: ArrivalSetup): BoatPose {
  const b = berth(s), h = headingOf(s);
  const u = clamp01(t / ARRIVAL.STOP), left = ARRIVAL.RUN * Math.pow(1 - u, 2.3);
  const speed = u < 1 ? (ARRIVAL.RUN * 2.3 * Math.pow(1 - u, 1.3)) / ARRIVAL.STOP : 0;
  const plane = clamp01(speed / 26);
  out.x = b.x + Math.sin(h) * left; out.z = b.z + Math.cos(h) * left;          // `left` metres short of the berth, along −forward
  const swing = smooth((t - (ARRIVAL.STOP - 1.9)) / 1.9);
  out.yaw = h + SWING * swing;
  out.y = plane * 0.16 + Math.sin(t * 1.9) * 0.035 * (1 - plane) + Math.sin(t * 9) * 0.02 * plane;
  out.pitch = plane * 0.15 + Math.sin(t * 1.6 + 1) * 0.012;
  // leans into the swing, and rocks when the diver goes over the side
  const kick = t > ARRIVAL.JUMP ? Math.exp(-(t - ARRIVAL.JUMP) * 2.2) * Math.sin((t - ARRIVAL.JUMP) * 7) * 0.07 : 0;
  out.roll = -Math.sin(swing * Math.PI) * 0.1 + Math.sin(t * 1.3) * 0.015 - kick;
  out.speed = speed;
  return out;
}

/** A boat-local point in the world. The boat's pitch and roll are small, so they only raise and lower the point
 *  (the stern sits down while the bow planes, a lean lifts one side): feet stay on the deck. */
export function onBoat(b: BoatPose, lx: number, ly: number, lz: number, p: { x: number; y: number; z: number }) {
  const rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw), ax = Math.sin(b.yaw), az = Math.cos(b.yaw);
  p.x = b.x + rx * lx + ax * lz; p.y = b.y + ly + lx * Math.sin(b.roll) - lz * Math.sin(b.pitch); p.z = b.z + rz * lx + az * lz;
}

const _p = { x: 0, y: 0, z: 0 }, _q = { x: 0, y: 0, z: 0 };

/** The three Pokémon on the boat at time t: each in its place, with a little hop whenever something happens
 *  (`cheers`: the moments, in seconds — a line spoken, a splash, the engine starting). */
export function ridersAt(out: [Rider, Rider, Rider], boat: BoatPose, t: number, cheers: readonly number[]) {
  for (let i = 0; i < 3; i++) {
    const [lx, ly, lz] = RIDERS[i].at;
    onBoat(boat, lx, ly, lz, out[i]);
    let hop = 0;
    for (const c of cheers) { const u = t - c - i * 0.13; if (u > 0 && u < 0.9) hop += Math.abs(Math.sin((u * Math.PI) / 0.3)) * 0.16 * (1 - u / 0.9); }
    out[i].y += hop;
  }
}
const ARRIVAL_CHEERS: readonly number[] = [ARRIVAL.STOP + 0.2, ...ARRIVAL.LINES, ARRIVAL.SPLASH + 0.1];

export function arrivalAt(out: ArrivalFrame, t: number, s: ArrivalSetup): ArrivalFrame {
  const A = ARRIVAL;
  t = Math.max(0, Math.min(A.DURATION, t));
  const boat = boatAt(out.boat, t, s), b = berth(s);
  out.entry.x = b.ex; out.entry.z = b.ez;
  out.splash = t - A.SPLASH; out.splashSize = 1;
  out.line = t >= A.LINE_END ? -1 : t >= A.LINES[2] ? 2 : t >= A.LINES[1] ? 1 : t >= A.LINES[0] ? 0 : -1;
  const lines = ARRIVAL_LINES[s.diver] ?? ARRIVAL_LINES.kai;
  const speaker = out.line >= 0 ? lines[out.line][0] : '';

  ridersAt(out.riders, boat, t, ARRIVAL_CHEERS); out.fade = 0;

  // ---- the two who stay: one by the port quarter, one at the helm; they turn to the diver and wave them off
  const spots: [number, number, number][] = [[-0.62, 0.35, 0.95], [0.42, -0.5, 0.4]];   // local x, z, and how far they turn toward the diver
  for (let i = 0; i < 2; i++) {
    const c = out.crew[i], [lx, lz] = spots[i];
    onBoat(boat, lx, A.DECK_Y, lz, c);
    // facing: forward on the run-in, then toward the diver's spot on the aft deck
    const toward = Math.atan2(-(0.3 - lx), -(1.2 - lz));                 // local yaw that faces the diver
    const turn = smooth((t - (A.DECK_SHOT - 0.9)) / 1.1);
    c.yaw = boat.yaw + toward * turn; c.free = false; c.tilt = 0; c.mask = 0; c.regulator = 0; c.swim = 0; c.air = 0; c.thumb = 0; c.point = 0; c.cheer = 0; c.climb = -1; c.shake = 0;
    c.talk = speaker === s.crew[i] ? 1 : 0;
    c.wave = smooth((t - (A.STEP - 0.15 + i * 0.22)) / 0.4);
  }

  // ---- the diver
  const d = out.diver;
  d.mask = smooth((t - A.MASK) / 0.4); d.regulator = t >= A.STEP ? 1 : 0; d.talk = speaker === s.diver ? 1 : 0;
  d.wave = 0; d.swim = 0; d.air = 0; d.tilt = 0; d.free = false; d.thumb = 0; d.point = 0; d.cheer = 0; d.climb = -1; d.shake = 0;
  if (t < A.JUMP) {
    // on the aft deck, then up onto the gunwale, turning to face the water
    const step = smooth((t - A.STEP) / (A.JUMP - A.STEP - 0.12));
    onBoat(boat, lerp(0.3, LEAVE.x, step), lerp(A.DECK_Y, A.GUNWALE_Y, step), lerp(1.2, LEAVE.z, step), d);
    const faceCrew = Math.atan2(-(-0.2 - 0.3), -(-0.2 - 1.2));           // toward the other two (local)
    d.yaw = boat.yaw + lerp(faceCrew * smooth((t - (A.DECK_SHOT - 0.9)) / 1.1), -Math.PI / 2, step);   // −90° local = facing starboard
    d.wave = smooth((t - A.SALUTE) / 0.3) * (1 - smooth((t - (A.MASK - 0.35)) / 0.3));                  // a salute to the two who stay, before the mask
  } else if (t < A.SPLASH) {
    // off the gunwale: up and over in an arc, tipping head-first
    const u = (t - A.JUMP) / (A.SPLASH - A.JUMP);
    onBoat(boat, lerp(LEAVE.x, LAND.x, u), A.GUNWALE_Y + 0.95 + Math.sin(u * Math.PI) * 0.55 - u * (A.GUNWALE_Y + 1.1), lerp(LEAVE.z, LAND.z, u), d);
    d.free = true; d.yaw = boat.yaw - Math.PI / 2; d.air = u; d.tilt = lerp(0.35, 2.35, smooth(u));
  } else {
    // under: from the entry down to where the dive begins, turning onto its heading and levelling out
    const span = A.DURATION - A.HOLD - A.SPLASH, k = clamp01((t - A.SPLASH) / span), u = smooth(k);
    const depth = lerp(-0.25, s.ps.y, 1 - Math.pow(1 - k, 2));
    d.x = lerp(b.ex, s.ps.x, u); d.z = lerp(b.ez, s.ps.z, u); d.y = depth;
    d.free = true; d.swim = lerp(1.1, 0, smooth((t - (A.DURATION - A.HOLD - 0.9)) / 0.9));
    let dy = s.yaw0 - (b.yaw - Math.PI / 2); dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    d.yaw = b.yaw - Math.PI / 2 + dy * u;
    d.tilt = lerp(2.35, 0.3, smooth((t - A.SPLASH - 0.3) / (span - 0.4)));
  }

  // ---- camera: the run-in from the water, the deck, the dive
  const cam = out.cam, h = headingOf(s);
  if (t < A.DECK_SHOT) {
    // low on the water ahead of the berth, off the boat's port bow; it watches the boat grow and sweep in
    const fx = -Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    cam.x = b.x - fx * 11 - rx * 6.5; cam.z = b.z - fz * 11 - rz * 6.5; cam.y = 0.85 + t * 0.12;
    cam.tx = boat.x; cam.ty = boat.y + 0.9; cam.tz = boat.z; cam.fov = lerp(40, 52, smooth(t / A.DECK_SHOT));
  } else if (t < A.DIVE_SHOT) {
    // off the starboard beam, a slow push in on the three of them (profiles and faces, not the diver's back)
    const u = (t - A.DECK_SHOT) / (A.DIVE_SHOT - A.DECK_SHOT);
    onBoat(boat, lerp(4.5, 3.7, u), lerp(1.95, 1.75, u), lerp(1.75, 1.45, u), _p);
    onBoat(boat, -0.05, 1.48, 0.5, _q);
    cam.x = _p.x; cam.y = _p.y; cam.z = _p.z; cam.tx = _q.x; cam.ty = _q.y; cam.tz = _q.z; cam.fov = lerp(40, 36, u);
  } else {
    // wider off the starboard beam for the jump; it drops through the surface with the diver, then eases into the dive's own camera
    const u = (t - A.DIVE_SHOT) / (A.SPLASH - A.DIVE_SHOT);
    onBoat(boat, 5.6, lerp(1.5, 0.9, clamp01(u)), 4.2, _p);
    const under = smooth((t - A.SPLASH + 0.05) / 0.9), fin = smooth((t - (A.SPLASH + 0.8)) / (A.DURATION - A.HOLD - A.SPLASH - 0.8));
    const ux = lerp(_p.x, _p.x, 1), uy = lerp(_p.y, -1.6, under), uz = _p.z;
    cam.x = lerp(ux, s.end.x, fin); cam.y = lerp(uy, s.end.y, fin); cam.z = lerp(uz, s.end.z, fin);
    // look at the diver, and at the end along the dive's heading from its own camera
    const ax = s.end.x - Math.sin(s.yaw0) * 12, ay = s.end.y, az = s.end.z - Math.cos(s.yaw0) * 12;
    const ly = d.free ? d.y : d.y + 1.1;
    cam.tx = lerp(d.x, ax, fin); cam.ty = lerp(ly, ay, fin); cam.tz = lerp(d.z, az, fin);
    cam.fov = lerp(44, 64, fin);
  }
  return out;
}
