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
}

export const newPose = (): TrainerPose => ({ rot: new Float32Array(JOINTS.length * 3), maskDown: 0, blink: 0, regulator: 0, mood: 0 });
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
  out.maskDown = 0; out.regulator = 0; out.mood = wave > 0.5 ? 1 : 0;
  return out;
}
