/**
 * The trainer's body language (the third-person trainer, 2026-12-21). Pure and framework-free: a pose is a flat
 * array of Euler angles, one XYZ triple per joint, plus a few scalars the rig reads (mask, blink, regulator).
 * src/render/player/trainerVrm.ts turns a pose into the model's bone rotations; nothing here imports three.
 *
 * Conventions (the model faces −Z, Y is up, +X is its right hand side):
 *   rot.x > 0 swings a hanging limb FORWARD, rot.z > 0 swings it toward the model's RIGHT, rot.y > 0 turns LEFT.
 *   So: a knee flexes with x < 0, an elbow with x > 0; the right arm lifts sideways with z > 0, the left with z < 0.
 */
export const JOINTS = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR',
  'hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR',
] as const;
export type Joint = (typeof JOINTS)[number];
const INDEX = Object.fromEntries(JOINTS.map((j, i) => [j, i * 3])) as Record<Joint, number>;

export interface TrainerPose {
  /** Euler XYZ per joint, in JOINTS order. */
  rot: Float32Array;
  /** 0 = the dive mask rides on the forehead, 1 = down over the eyes (dive gear, a later milestone). */
  maskDown: number;
  /** 0 = eyes open, 1 = shut. */
  blink: number;
  /** 1 = the regulator is in the mouth (underwater). */
  regulator: number;
  /** 0 = a calm smile, 1 = cheering (open-mouthed, brows up). */
  mood: number;
  /** 1 = wearing the dive gear (off in the picker and the portraits). */
  gear: number;
}

export const newPose = (): TrainerPose => ({ rot: new Float32Array(JOINTS.length * 3), maskDown: 0, blink: 0, regulator: 0, mood: 0, gear: 0 });
export function setJoint(p: TrainerPose, j: Joint, x: number, y = 0, z = 0) { const i = INDEX[j]; p.rot[i] = x; p.rot[i + 1] = y; p.rot[i + 2] = z; }
export function addJoint(p: TrainerPose, j: Joint, x: number, y = 0, z = 0) { const i = INDEX[j]; p.rot[i] += x; p.rot[i + 1] += y; p.rot[i + 2] += z; }
export const jointIndex = (j: Joint) => INDEX[j];

/** A blink every few seconds: 1 while the lids are shut (0.12 s), else 0. `seed` staggers a group. */
export function blinkAt(t: number, seed = 0): number {
  const period = 3.4 + (seed % 3) * 0.7;
  const u = (t + seed * 1.37) % period;
  return u < 0.12 ? 1 : 0;
}

export interface StandOpts {
  /** 0..1: how far the right arm is up in a wave. */
  wave?: number;
  /** Staggers the idle so a line-up does not breathe in unison. */
  seed?: number;
  /** 0..1: weight on the hips and a hand on the hip — the picked trainer's stance. */
  proud?: number;
}

/** Standing at ease on deck or in the picker: breathing, a slow weight shift, relaxed arms; optionally a wave. */
export function standPose(out: TrainerPose, t: number, o: StandOpts = {}): TrainerPose {
  const seed = o.seed ?? 0, wave = o.wave ?? 0, proud = o.proud ?? 0;
  out.rot.fill(0);
  const br = Math.sin(t * 1.7 + seed);           // breath
  const sw = Math.sin(t * 0.6 + seed * 2.1);     // weight shift
  setJoint(out, 'hips', 0, sw * 0.03, sw * 0.02);
  setJoint(out, 'spine', 0.02 + br * 0.008, -sw * 0.02, -sw * 0.015);
  setJoint(out, 'chest', -0.03 + br * 0.016, 0, 0);
  setJoint(out, 'neck', 0.02, sw * 0.05, 0);
  setJoint(out, 'head', -0.02 - br * 0.006, Math.sin(t * 0.43 + seed) * 0.12, sw * 0.02);
  // arms hang a little away from the body, elbows soft
  setJoint(out, 'shoulderL', 0.04, 0, -0.17 - br * 0.01);
  setJoint(out, 'elbowL', 0.22, 0, 0);
  setJoint(out, 'shoulderR', 0.04, 0, 0.17 + br * 0.01);
  setJoint(out, 'elbowR', 0.22, 0, 0);
  if (proud > 0) { // left hand to the hip
    addJoint(out, 'shoulderL', -0.25 * proud, 0, -0.42 * proud);
    addJoint(out, 'elbowL', 1.25 * proud, 0, 0.55 * proud);
  }
  if (wave > 0) {
    const w = Math.sin(t * 8.5);
    setJoint(out, 'shoulderR', 0.1 * wave, 0, 0.17 + 2.15 * wave);
    setJoint(out, 'elbowR', 0.22 * (1 - wave), 0, (0.55 + w * 0.38) * wave);
    setJoint(out, 'wristR', 0, 0, w * 0.25 * wave);
    addJoint(out, 'chest', 0, 0, -0.04 * wave);
  }
  // feet a little apart, knees soft
  setJoint(out, 'hipL', 0.02, 0.1, -0.06 - sw * 0.01);
  setJoint(out, 'hipR', 0.02, -0.1, 0.06 - sw * 0.01);
  setJoint(out, 'kneeL', -0.05, 0, 0);
  setJoint(out, 'kneeR', -0.05, 0, 0);
  setJoint(out, 'ankleL', 0.03, 0, 0.06);
  setJoint(out, 'ankleR', 0.03, 0, -0.06);
  out.blink = blinkAt(t, seed);
  out.maskDown = 0; out.regulator = 0; out.gear = 0; out.mood = wave > 0.5 ? 1 : 0;
  return out;
}

// ------------------------------------------------------------------------------------------------ swimming

export interface SwimInput {
  /** Seconds, running (drives the idle scull and the blink). */
  t: number;
  /** The flutter kick's phase in radians: the caller adds kickRate(speed) × dt each frame, so a change of pace never
   *  makes the legs jump. */
  kick: number;
  /** Swim speed as a fraction of the cruise speed (0 = hanging in the water, 1 = cruising, above = sprinting). */
  speed: number;
  /** Sideways and vertical drift in the body's frame, −1..1 (a strafe leans the body, a rise lifts the chin). */
  strafe: number;
  rise: number;
  /** Turn rate, radians per second (a turn banks the body). */
  yawRate: number;
  /** Seconds since the last throw or shot, hit taken and order given (large = long ago). */
  throwT: number;
  hurtT: number;
  orderT: number;
  /** 1 while knocked out and drifting. */
  out: number;
}

/** What swimPose adds to the joints: how far the whole body tips forward from upright, and its bank. */
export interface SwimBody { tilt: number; roll: number }

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => { const x = clamp01(v); return x * x * (3 - 2 * x); };

/** How fast the flutter kick runs at a swim speed (radians per second): unhurried when cruising, quick at a sprint. */
export const kickRate = (speed: number) => 4.2 + smooth(speed / 0.75) * 5.2 + smooth((speed - 1) / 0.6) * 4.5;

/**
 * A diver's body: hanging upright and sculling when still, stretched out and flutter-kicking when under way. Returns
 * the whole-body tilt (0 = upright, ~1.4 = prone) and bank for the caller to apply to the body's root; the joints go
 * into `out`. Throws, hits and orders play over the stroke.
 */
export function swimPose(out: TrainerPose, i: SwimInput, body: SwimBody): SwimBody {
  out.rot.fill(0);
  const go = smooth(i.speed / 0.75), sprint = smooth((i.speed - 1) / 0.6), still = 1 - go;
  const t = i.t;
  // the body tips forward as it gets under way; a rise or a dive is mostly the look direction's doing
  body.tilt = 0.22 + go * 1.12 + sprint * 0.08 - i.rise * 0.18 * go;
  body.roll = Math.max(-0.5, Math.min(0.5, -i.yawRate * 0.22 - i.strafe * 0.28));

  // spine arches back so the head looks ahead, not at the sand
  const arch = go * 0.2;
  setJoint(out, 'spine', -arch * 0.6, 0, 0);
  setJoint(out, 'chest', -arch * 0.8, 0, i.strafe * 0.08);
  setJoint(out, 'neck', -go * 0.42, 0, 0);
  setJoint(out, 'head', -go * 0.5 + Math.sin(t * 0.9) * 0.04 * still, Math.sin(t * 0.5) * 0.14 * still, 0);

  // legs: a flutter kick from the hips, knees trailing, toes pointed; a slow bicycle when hanging
  const amp = 0.16 + go * 0.2 + sprint * 0.08;
  const k = Math.sin(i.kick), kc = Math.cos(i.kick);
  const idle = Math.sin(t * 2.1), idleC = Math.cos(t * 2.1);
  setJoint(out, 'hipL', k * amp * go + (0.28 + idle * 0.22) * still, 0, -0.05 - still * 0.06);
  setJoint(out, 'hipR', -k * amp * go + (0.28 - idle * 0.22) * still, 0, 0.05 + still * 0.06);
  setJoint(out, 'kneeL', -(0.1 + Math.max(0, -kc) * 0.5) * go - (0.5 + idleC * 0.3) * still, 0, 0);
  setJoint(out, 'kneeR', -(0.1 + Math.max(0, kc) * 0.5) * go - (0.5 - idleC * 0.3) * still, 0, 0);
  setJoint(out, 'ankleL', -0.75 * go - 0.35 * still - k * 0.18 * go, 0, 0);
  setJoint(out, 'ankleR', -0.75 * go - 0.35 * still + k * 0.18 * go, 0, 0);

  // arms: sculling out to the sides when hanging; trailing along the body when cruising; stretched ahead at a sprint
  const scull = Math.sin(t * 2.6), scullC = Math.cos(t * 2.6);
  const reach = sprint * 2.6;                               // arms forward past the head
  for (const [side, s] of [['L', -1], ['R', 1]] as const) {
    const ph = s > 0 ? scull : scullC;
    setJoint(out, `shoulder${side}`,
      -0.2 * go * (1 - sprint) + reach + still * (0.5 + ph * 0.12),
      0,
      s * (0.14 + still * (0.36 + ph * 0.14) + go * 0.06 - sprint * 0.1));
    setJoint(out, `elbow${side}`, 0.18 * go + still * (1.0 + ph * 0.22) - sprint * 0.1, 0, 0);
    setJoint(out, `wrist${side}`, still * ph * 0.25, 0, 0);
  }

  // a throw: the right arm whips from behind the shoulder forward and through (0.42 s), the chest follows
  if (i.throwT < 0.42) {
    const u = i.throwT / 0.42, swing = u < 0.25 ? u / 0.25 : 1, settle = smooth((u - 0.55) / 0.45);
    const w = 1 - settle;
    setJoint(out, 'shoulderR', (-0.9 + swing * 3.0) * w + out.rot[jointIndex('shoulderR')] * settle, 0, (0.35 - swing * 0.2) * w + out.rot[jointIndex('shoulderR') + 2] * settle);
    setJoint(out, 'elbowR', (1.5 - swing * 1.35) * w + out.rot[jointIndex('elbowR')] * settle, 0, 0);
    addJoint(out, 'chest', 0, (0.3 - swing * 0.55) * w, 0);
  }
  // an order to the team: the left arm points ahead for a moment
  if (i.orderT < 0.6) {
    const w = 1 - smooth((i.orderT - 0.3) / 0.3);
    setJoint(out, 'shoulderL', 1.5 * w + out.rot[jointIndex('shoulderL')] * (1 - w), 0, -0.1 * w + out.rot[jointIndex('shoulderL') + 2] * (1 - w));
    setJoint(out, 'elbowL', 0.1 * w + out.rot[jointIndex('elbowL')] * (1 - w), 0, 0);
  }
  // a hit: the body curls and recoils for a third of a second
  if (i.hurtT < 0.35) {
    const w = 1 - smooth(i.hurtT / 0.35);
    addJoint(out, 'spine', 0.35 * w); addJoint(out, 'neck', 0.3 * w);
    addJoint(out, 'kneeL', -0.5 * w); addJoint(out, 'kneeR', -0.5 * w);
    addJoint(out, 'shoulderL', 0.5 * w, 0, -0.3 * w); addJoint(out, 'shoulderR', 0.5 * w, 0, 0.3 * w);
    body.tilt -= 0.25 * w;
  }
  // knocked out: limp, drifting, eyes shut
  if (i.out > 0) {
    const w = i.out;
    for (let j = 0; j < out.rot.length; j++) out.rot[j] *= 1 - w * 0.85;
    addJoint(out, 'spine', 0.3 * w); addJoint(out, 'head', 0.45 * w);
    addJoint(out, 'shoulderL', 0.3 * w, 0, -0.6 * w); addJoint(out, 'shoulderR', 0.3 * w, 0, 0.6 * w);
    addJoint(out, 'kneeL', -0.6 * w); addJoint(out, 'kneeR', -0.4 * w);
    body.tilt = body.tilt * (1 - w) + 0.9 * w; body.roll += Math.sin(t * 0.8) * 0.2 * w;
  }
  out.blink = i.out > 0.5 ? 1 : blinkAt(t);
  out.mood = 0; out.maskDown = 1; out.regulator = 1; out.gear = 1;
  return body;
}

/** Off the boat and into the water: `u` runs 0–1 through the air. The arms sweep from the sides to a point ahead of
 *  the head, the legs come together and trail, the back stays long. */
export function divePose(out: TrainerPose, u: number): TrainerPose {
  out.rot.fill(0);
  const a = smooth(u / 0.55);
  setJoint(out, 'spine', -0.1 * a); setJoint(out, 'chest', -0.12 * a); setJoint(out, 'neck', -0.25 * a); setJoint(out, 'head', -0.2 * a);
  for (const [side, s] of [['L', -1], ['R', 1]] as const) {
    setJoint(out, `shoulder${side}`, 0.2 + a * 2.75, 0, s * (0.45 - a * 0.33));
    setJoint(out, `elbow${side}`, 0.5 * (1 - a), 0, 0);
    setJoint(out, `hip${side}`, 0.35 * (1 - a) - 0.08 * a, 0, s * 0.04);
    setJoint(out, `knee${side}`, -0.6 * (1 - a));
    setJoint(out, `ankle${side}`, -0.8 * a);
  }
  out.blink = 0; out.mood = 0; out.maskDown = 1; out.regulator = 1; out.gear = 1;
  return out;
}
