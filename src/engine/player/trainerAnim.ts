/**
 * The trainer's body language (the third-person trainer, 2026-12-21). Pure and framework-free: a pose is a flat
 * array of Euler angles, one XYZ triple per joint, plus a few scalars the rig reads (mask, blink, regulator).
 * src/render/player/trainerVrm.ts turns a pose into the model's bone rotations; nothing here imports three.
 *
 * Conventions (the model faces −Z, Y is up, +X is its right hand side):
 *   rot.x > 0 swings a hanging limb FORWARD, rot.z > 0 swings it toward the model's RIGHT, rot.y > 0 turns LEFT.
 *   So: a knee flexes with x < 0, an elbow with x > 0; the right arm lifts sideways with z > 0, the left with z < 0.
 */
import { GAME } from '@/data/gameConfig';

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
  /** 0–1: a wince (a hit just landed). */
  pain: number;
  /** The hands: how far the four fingers are curled (0 = flat, 1 = a fist), and the thumb (−1 = stuck out, as in a
   *  thumbs-up; 0 = at rest; 1 = folded over the fingers). */
  curlL: number; curlR: number; thumbL: number; thumbR: number;
}

/** A hand at rest: the fingers a little curled. */
const REST_CURL = 0.22;

export const newPose = (): TrainerPose => ({ rot: new Float32Array(JOINTS.length * 3), maskDown: 0, blink: 0, regulator: 0, mood: 0, gear: 0, pain: 0, curlL: REST_CURL, curlR: REST_CURL, thumbL: 0, thumbR: 0 });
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
  /** 0..1: the right fist held out with the thumb up. */
  thumb?: number;
  /** 0..1: the right hand out at waist height, closed on another's, pumping: a handshake. `beat` is the clock the
   *  pumping runs on — the same for both people, so the two hands move as one. */
  shake?: number;
  beat?: number;
  /** The handshake arm solved by the rig (TrainerBody.armTo) so the palm lands on the shared meeting point: the
   *  shoulder's x and z and the elbow's bend. Without it the arm takes a fixed, plausible reach. */
  shakeArm?: { x: number; z: number; elbow: number } | null;
  /** 0..1: the left arm pointing ahead and up, over the heads of whoever stands there, at something far off. */
  point?: number;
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
  out.curlL = REST_CURL; out.curlR = REST_CURL; out.thumbL = 0; out.thumbR = 0;
  const thumb = o.thumb ?? 0, point = o.point ?? 0, shake = o.shake ?? 0;
  if (thumb > 0) thumbsUp(out, thumb, Math.sin(t * 6.5) * 0.04, 0);
  if (shake > 0) {
    // the arm comes forward and a little across the body (two right hands meet on the line between two people),
    // the hand upright as it hangs — thumb on top — and closed; the forearm pumps; the body leans in
    const k = jointIndex('shoulderR'), e = jointIndex('elbowR'), h = jointIndex('wristR');
    const arm = o.shakeArm, pump = arm ? 0 : Math.sin((o.beat ?? t) * 15) * 0.09 * smooth((shake - 0.8) / 0.2);
    out.rot[k] += ((arm ? arm.x : 1.0 + pump * 0.35) - out.rot[k]) * shake; out.rot[k + 1] *= 1 - shake; out.rot[k + 2] += ((arm ? arm.z : -0.2) - out.rot[k + 2]) * shake;
    out.rot[e] += ((arm ? arm.elbow : 0.36 + pump) - out.rot[e]) * shake; out.rot[e + 1] *= 1 - shake; out.rot[e + 2] *= 1 - shake;
    out.rot[h] *= 1 - shake; out.rot[h + 2] *= 1 - shake;
    const grip = smooth((shake - 0.6) / 0.4);
    out.curlR += (0.08 + 0.5 * grip - out.curlR) * shake; out.thumbR += (0.35 * grip - 0.3 * (1 - grip) - out.thumbR) * shake;
    addJoint(out, 'chest', -0.07 * shake, 0.12 * shake, 0); addJoint(out, 'spine', -0.06 * shake, 0.05 * shake, 0);
    addJoint(out, 'head', -0.04 * shake, 0, 0);
  }
  if (point > 0) {
    const k = jointIndex('shoulderL'), e = jointIndex('elbowL');
    out.rot[k] += (1.86 + Math.sin(t * 2.2) * 0.03 - out.rot[k]) * point; out.rot[k + 2] += (-0.12 - out.rot[k + 2]) * point;
    out.rot[e] += (0.08 - out.rot[e]) * point; out.rot[e + 2] *= 1 - point;
    out.curlL += (0.06 - out.curlL) * point; out.thumbL += (-0.5 - out.thumbL) * point;      // an open hand: that way
    addJoint(out, 'chest', 0, -0.1 * point, 0);
  }
  // feet a little apart, knees soft
  setJoint(out, 'hipL', 0.02, 0.1, -0.06 - sw * 0.01);
  setJoint(out, 'hipR', 0.02, -0.1, 0.06 - sw * 0.01);
  setJoint(out, 'kneeL', -0.05, 0, 0);
  setJoint(out, 'kneeR', -0.05, 0, 0);
  setJoint(out, 'ankleL', 0.03, 0, 0.06);
  setJoint(out, 'ankleR', 0.03, 0, -0.06);
  out.blink = blinkAt(t, seed);
  out.maskDown = 0; out.regulator = 0; out.gear = 0; out.pain = 0; out.mood = wave > 0.5 || thumb > 0.5 || shake > 0.5 ? 1 : 0;
  return out;
}

/** A fist with the thumb up on the right hand (blended in by w; `bob` nudges it for emphasis). Hanging, the thumb
 *  points forward; a quarter turn of the arm forward stands it up — so shoulder and elbow together make that quarter
 *  turn. `out` = 1 holds the arm straight out ahead at shoulder height (toward a camera in front); 0 keeps the elbow
 *  bent and the fist beside the chest (among friends on a small deck). */
function thumbsUp(out: TrainerPose, w: number, bob = 0, far = 1) {
  const k = jointIndex('shoulderR'), e = jointIndex('elbowR'), h = jointIndex('wristR');
  const sx = 0.42 + 0.8 * far, ex = 1.16 - 0.8 * far, sz = 0.52 - 0.22 * far;
  out.rot[k] += (sx + bob - out.rot[k]) * w; out.rot[k + 1] *= 1 - w; out.rot[k + 2] += (sz - out.rot[k + 2]) * w;
  out.rot[e] += (ex - out.rot[e]) * w; out.rot[e + 1] *= 1 - w; out.rot[e + 2] *= 1 - w;
  out.rot[h] *= 1 - w; out.rot[h + 1] *= 1 - w; out.rot[h + 2] *= 1 - w;
  out.curlR += (1 - out.curlR) * w; out.thumbR += (-1 - out.thumbR) * w;
}

/** The shoulder angles that point a straight arm along a direction given in the trunk's frame (model axes: +x the
 *  model's right, +y up the spine, −z out of the chest). Returns [x, z] for setJoint. */
export function aimArm(dx: number, dy: number, dz: number): [number, number] {
  const n = Math.hypot(dx, dy, dz) || 1;
  return [Math.atan2(-dz / n, -dy / n), Math.asin(Math.max(-1, Math.min(1, dx / n)))];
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
  /** Speed along the facing as a fraction of cruise, signed: negative = backing away (default: `speed`). */
  fwd?: number;
  /** Sideways and vertical drift in the body's frame, −1..1 (a strafe leans the body, a rise lifts the chin). */
  strafe: number;
  rise: number;
  /** Turn rate, radians per second (a turn banks the body). */
  yawRate: number;
  /** Seconds since the last throw or shot, hit taken and order given (large = long ago). */
  throwT: number;
  hurtT: number;
  orderT: number;
  /** Which side the last blow came from (−1 left, 1 right): the body is knocked the other way. */
  hurtSide?: number;
  /** 0–1: a launcher or the laser is in the right hand (the arm holds it out; a shot kicks instead of a throw). */
  armed?: number;
  /** 0–1 while knocked out, and the seconds since the knock-out began. */
  out: number;
  koT?: number;
  /** A hand going out for a berry or a held item (USER REQUEST 2026-12-22): how far into the reach (0–1), which
   *  hand (−1 left, 1 right), the way to the item in the trunk's frame (see aimArm), and how far the hand has
   *  closed on it (0 = open and reaching, 1 = shut and drawn back in). */
  reach?: { w: number; side: number; x: number; y: number; z: number; grip: number };
  /** 0–1: the right fist out, thumb up. */
  thumbsUp?: number;
  /** 0–1: the right arm up out of the water, waving. */
  wave?: number;
}

/** What swimPose asks of the whole body besides its joints: how far it tips forward from upright (negative = lying
 *  back), its bank, a knock backward and sideways in metres (a blow), how far it sinks and turns (a faint). */
export interface SwimBody { tilt: number; roll: number; pushBack: number; pushSide: number; sink: number; turn: number }
export const newSwimBody = (): SwimBody => ({ tilt: 0, roll: 0, pushBack: 0, pushSide: 0, sink: 0, turn: 0 });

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
  // backing away: the swimmer faces where they look and moves the other way
  const back = go * smooth(-(i.fwd ?? i.speed) / 0.4), ahead = go - back;
  const t = i.t;
  // the body tips forward as it gets under way (and leans back a little when backing); a rise or a dive is mostly
  // the look direction's doing
  body.tilt = 0.22 + ahead * 1.12 + sprint * 0.08 * (1 - back) - back * 0.42 - i.rise * 0.18 * ahead;
  body.roll = Math.max(-0.5, Math.min(0.5, -i.yawRate * 0.22 - i.strafe * 0.28));

  body.pushBack = 0; body.pushSide = 0; body.sink = 0; body.turn = 0;
  // the back arches and the chin lifts so the head looks ahead, not at the sand (for the trunk, +x bends BACK)
  const arch = ahead * 0.2;
  setJoint(out, 'spine', arch * 0.6, 0, 0);
  setJoint(out, 'chest', arch * 0.8, 0, i.strafe * 0.08);
  setJoint(out, 'neck', ahead * 0.42, 0, 0);
  setJoint(out, 'head', ahead * 0.5 + Math.sin(t * 0.9) * 0.04 * still, Math.sin(t * 0.5) * 0.14 * still, 0);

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

  // arms. Hanging: sculling out to the sides. Swimming ahead: a front crawl — each arm in turn reaches out past
  // the head, pulls down and back under the body, and comes forward again over the top with the elbow high
  // (USER FEEDBACK 2026-12-21: the hands work forward when the swimmer goes forward). Backing away: both hands
  // sweep forward together, pushing the water ahead, and draw back in close to the chest.
  const scull = Math.sin(t * 2.6), scullC = Math.cos(t * 2.6);
  const push = Math.sin(i.kick * 0.5);
  for (const [side, s] of [['L', -1], ['R', 1]] as const) {
    const ph = s > 0 ? scull : scullC;
    const th = i.kick * 0.5 + (s > 0 ? 0 : Math.PI), c = Math.cos(th), sn = Math.sin(th);
    const recover = Math.max(0, sn), pull = Math.max(0, -sn);          // coming forward over the top / pulling back under
    const x = still * (0.5 + ph * 0.12) + ahead * (1.3 + 1.5 * c) + back * (0.8 + 0.5 * push);
    const z = s * (still * (0.5 + ph * 0.14) + ahead * (0.1 + 0.55 * recover) + back * (0.55 - 0.32 * push));
    const el = still * (1.0 + ph * 0.22) + ahead * (0.12 + 1.15 * recover + 0.4 * pull) + back * (0.85 - 0.6 * push);
    setJoint(out, `shoulder${side}`, x, 0, z);
    setJoint(out, `elbow${side}`, el, 0, 0);
    setJoint(out, `wrist${side}`, still * ph * 0.25 + back * push * 0.3, 0, 0);
  }
  // the crawl rolls the trunk toward the reaching arm
  body.roll += Math.sin(i.kick * 0.5) * 0.13 * ahead;
  addJoint(out, 'chest', 0, Math.sin(i.kick * 0.5) * 0.14 * ahead, 0);

  /** Blend a joint toward a target by weight w. */
  const toward = (j: Joint, x: number, y: number, z: number, w: number) => {
    const k = jointIndex(j); out.rot[k] += (x - out.rot[k]) * w; out.rot[k + 1] += (y - out.rot[k + 1]) * w; out.rot[k + 2] += (z - out.rot[k + 2]) * w;
  };
  const armed = i.armed ?? 0;
  // a weapon in the right hand: the arm holds it out along the aim; a shot kicks it up and back
  if (armed > 0) {
    const kick = i.throwT < 0.28 ? Math.exp(-i.throwT * 14) : 0;
    // held out to the side of the body as well as ahead, so the chase camera sees it past the swimmer's back
    toward('shoulderR', 1.3 + kick * 0.3, 0, 0.42, armed);
    toward('elbowR', 0.2 + kick * 0.55, 0, 0, armed);
    toward('wristR', 0, 0, 0, armed);
    addJoint(out, 'chest', 0, 0.12 * armed, 0);
  }
  // a throw, the way a person throws a ball (USER FEEDBACK 2026-12-21: pull the hand well back, then throw). The
  // game holds the ball for GAME.THIRD.WINDUP seconds, so the whole motion is there: the WIND-UP — the body coils
  // away from the target, the throwing hand goes up and back behind the head with the elbow bent, the other arm
  // points at the target, the weight sits on the back leg; the RELEASE as the ball leaves — the body uncoils, the
  // arm whips through long and high; the FOLLOW-THROUGH — the arm sweeps down across the body, the chest keeps
  // turning and bows over the front leg, the back leg swings through; then it eases back into the stroke
  const W = GAME.THIRD.WINDUP;
  if (i.throwT < W + 0.8 && armed < 0.5) {
    const tt = i.throwT;
    const cock = smooth(tt / (W * 0.8));                                 // into the wind-up
    const whip = smooth((tt - W * 0.72) / (W * 0.28 + 0.07));           // wind-up → release, through the moment the ball leaves
    const fol = smooth((tt - W - 0.05) / 0.22);                          // release → follow-through
    const w = cock * (1 - smooth((tt - W - 0.36) / 0.44));
    // three poses: wound up (A), released (B), followed through (C)
    const K = (a: number, b: number, c: number) => { const ab = a + (b - a) * whip; return ab + (c - ab) * fol; };
    toward('shoulderR', K(2.5, 2.55, 0.6), 0, K(0.75, 0.25, -0.62), w);
    toward('elbowR', K(2.0, 0.18, 0.6), 0, 0, w);
    toward('wristR', K(-0.5, 0.6, 0.15), 0, 0, w);
    toward('spine', K(0.14, -0.08, -0.2), K(-0.34, 0.2, 0.32), 0, w);
    toward('chest', K(0.12, -0.1, -0.3), K(-0.6, 0.36, 0.6), 0, w);
    toward('neck', K(0, 0.05, 0.2), K(0.45, -0.26, -0.42), 0, w);
    toward('head', K(0, 0.05, 0.15), K(0.35, -0.2, -0.32), 0, w);
    toward('shoulderL', K(1.35, 0.35, -0.2), 0, K(-0.1, -0.3, -0.45), w);
    toward('elbowL', K(0.2, 1.6, 1.15), 0, 0, w);
    toward('hipL', K(0.3, 0.5, 0.32), 0, -0.06, w);
    toward('kneeL', K(-0.25, -0.5, -0.28), 0, 0, w);
    toward('hipR', K(-0.25, -0.5, 0.28), 0, 0.06, w);
    toward('kneeR', K(-0.55, -0.3, -0.75), 0, 0, w);
    body.tilt += (Math.min(body.tilt, 0.5) - body.tilt) * w * 0.75;      // a throw wants the body up, not stretched out
    body.roll *= 1 - w * 0.7;
  }
  out.curlL = REST_CURL; out.curlR = armed > 0.5 ? 0.85 : REST_CURL; out.thumbL = 0; out.thumbR = armed > 0.5 ? 0.6 : 0;
  // a berry or a held item within reach: the nearer hand goes out for it, open, the trunk and the eyes following;
  // as it is taken the fingers shut on it and the arm draws back in to the chest
  const r = i.reach;
  if (r && r.w > 0) {
    const S = r.side > 0 ? 'R' : 'L', [ax, az] = aimArm(r.x, r.y, r.z), pull = r.grip, w = r.w;
    toward(`shoulder${S}`, ax * (1 - pull * 0.5), 0, az * (1 - pull * 0.4), w);
    toward(`elbow${S}`, 0.1 + pull * 1.45, 0, 0, w);
    toward(`wrist${S}`, -0.15 * (1 - pull), 0, 0, w);
    addJoint(out, 'chest', 0, r.side * 0.2 * w * (1 - pull), 0);
    addJoint(out, 'neck', 0, -r.x * 0.25 * w, 0); addJoint(out, 'head', 0, -r.x * 0.3 * w, 0);
    const curl = 0.04 + pull * 0.96;
    if (r.side > 0) { out.curlR += (curl - out.curlR) * w; out.thumbR += (pull - 0.4 - out.thumbR) * w; }
    else { out.curlL += (curl - out.curlL) * w; out.thumbL += (pull - 0.4 - out.thumbL) * w; }
  }
  if ((i.thumbsUp ?? 0) > 0) {
    thumbsUp(out, i.thumbsUp!, Math.sin(t * 6.5) * 0.04);
    addJoint(out, 'head', 0.1 * i.thumbsUp!, 0, -0.08 * i.thumbsUp!);
  }
  if ((i.wave ?? 0) > 0) {
    const wv = i.wave!, sw = Math.sin(t * 8.5);
    toward('shoulderR', 0.2, 0, 2.3, wv); toward('elbowR', 0.1, 0, 0.5 + sw * 0.38, wv); toward('wristR', 0, 0, sw * 0.25, wv);
    out.curlR += (0.05 - out.curlR) * wv;
  }
  // an order to the team: the left arm points ahead for a moment
  if (i.orderT < 0.6) {
    const w = 1 - smooth((i.orderT - 0.3) / 0.3);
    toward('shoulderL', 1.5, 0, -0.1, w); toward('elbowL', 0.1, 0, 0, w);
  }
  // a blow: it is felt. The body is knocked back and away from the side it came from; the trunk folds over it and
  // twists, the head whips and tucks, the arms fly out and come in to guard, the knees come up; it takes two thirds
  // of a second to shake off
  let pain = 0;
  if (i.hurtT < 0.66) {
    const side = i.hurtSide ?? 1, w = 1 - smooth(i.hurtT / 0.66), snap = Math.exp(-i.hurtT * 9), guard = smooth(i.hurtT / 0.14) * w;
    addJoint(out, 'spine', -0.55 * w, -side * 0.3 * snap, -side * 0.32 * w);
    addJoint(out, 'chest', -0.25 * w, -side * 0.45 * snap, -side * 0.15 * w);
    addJoint(out, 'neck', -0.28 * w + 0.35 * snap, 0, side * 0.2 * snap);
    addJoint(out, 'head', -0.3 * w + 0.45 * snap, side * 0.25 * snap, side * 0.3 * snap);
    addJoint(out, 'shoulderL', 0.75 * guard - 0.3 * snap, 0, -0.95 * snap - 0.1 * guard);
    addJoint(out, 'shoulderR', 0.75 * guard - 0.3 * snap, 0, 0.95 * snap + 0.1 * guard);
    addJoint(out, 'elbowL', 1.3 * guard); addJoint(out, 'elbowR', 1.3 * guard);
    addJoint(out, 'hipL', 0.6 * w, 0, -0.12 * snap); addJoint(out, 'hipR', 0.6 * w, 0, 0.12 * snap);
    addJoint(out, 'kneeL', -1.0 * w); addJoint(out, 'kneeR', -1.0 * w);
    body.tilt -= 0.4 * w; body.roll -= side * 0.5 * snap;
    body.pushBack = 0.6 * snap + 0.18 * w; body.pushSide = -side * (0.32 * snap + 0.08 * w);
    pain = Math.min(1, w * 1.6);
  }
  // knocked out: a faint. After the blow the body goes slack over a second and a half and settles onto its back —
  // head lolling, arms drifting up beside it, knees loose — sinking a little and turning slowly in the water
  if (i.out > 0) {
    const koT = i.koT ?? 9, slack = smooth((koT - 0.35) / 1.4) * i.out, drift = Math.sin(t * 0.9), drift2 = Math.cos(t * 0.7);
    for (let j = 0; j < out.rot.length; j++) out.rot[j] *= 1 - slack * 0.9;
    toward('spine', 0.22, 0, drift * 0.04, slack);
    toward('chest', 0.12, 0, 0, slack);
    toward('neck', 0.3, drift2 * 0.1, 0, slack);
    toward('head', 0.42, drift2 * 0.16, drift * 0.08, slack);
    toward('shoulderL', 0.95 + drift * 0.1, 0, -0.75 - drift2 * 0.08, slack);
    toward('shoulderR', 0.8 - drift * 0.1, 0, 0.85 + drift2 * 0.08, slack);
    toward('elbowL', 0.75 + drift2 * 0.12, 0, 0, slack); toward('elbowR', 0.6 - drift2 * 0.12, 0, 0, slack);
    toward('wristL', 0.4, 0, 0, slack); toward('wristR', 0.35, 0, 0, slack);
    toward('hipL', 0.42 + drift * 0.06, 0, -0.14, slack); toward('hipR', 0.24 - drift * 0.06, 0, 0.1, slack);
    toward('kneeL', -0.8, 0, 0, slack); toward('kneeR', -0.5, 0, 0, slack);
    toward('ankleL', -0.3, 0, 0, slack); toward('ankleR', -0.3, 0, 0, slack);
    body.tilt += (-1.1 - body.tilt) * slack;                             // onto the back
    body.roll = body.roll * (1 - slack) + Math.sin(t * 0.55) * 0.16 * slack;
    body.sink = (0.55 + Math.sin(t * 0.8) * 0.08) * slack; body.turn = Math.max(0, koT - 0.35) * 0.22 * i.out;
    pain *= 1 - slack;
  }
  out.blink = i.out > 0.5 || pain > 0.35 ? 1 : blinkAt(t);
  out.mood = 0; out.pain = pain; out.maskDown = 1; out.regulator = 1; out.gear = 1;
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
  out.curlL = out.curlR = 0; out.thumbL = out.thumbR = 0;
  out.blink = 0; out.mood = 0; out.pain = 0; out.maskDown = 1; out.regulator = 1; out.gear = 1;
  return out;
}

/** Up a boarding ladder and aboard: `u` runs 0–1, the first `steps` of it on the treads. A reach up the rails and
 *  a pull out of the water; then hand over hand, each foot in turn stepping up a tread, the body close to the
 *  ladder; then a leg swung over the gunwale, the other after it, and standing on the deck. */
export function climbPose(out: TrainerPose, u: number, steps = 0.64): TrainerPose {
  out.rot.fill(0);
  const a = Math.max(0, Math.min(1, u / steps)), over = smooth((u - steps) / (1 - steps)), on = 1 - over;
  const pull = 1 - smooth(a / 0.22);                               // the first reach, arms high
  const ph = a * Math.PI * 3.5, sL = Math.sin(ph), sR = Math.sin(ph + Math.PI);   // three and a half steps up
  setJoint(out, 'spine', -0.1 * on); setJoint(out, 'chest', -0.08 * on); setJoint(out, 'neck', 0.22 * on); setJoint(out, 'head', 0.18 * on);
  for (const [side, s, st] of [['L', -1, sL], ['R', 1, sR]] as const) {
    const lift = Math.max(0, st);                                   // this leg is stepping up
    // the hand on this side goes up the rail as the OTHER foot steps
    setJoint(out, `shoulder${side}`, (1.32 - st * 0.3 + pull * 0.95) * on + 0.04 * over, 0, s * (0.06 * on + 0.17 * over));
    setJoint(out, `elbow${side}`, (0.95 + st * 0.28 - pull * 0.6) * on + 0.22 * over, 0, 0);
    setJoint(out, `hip${side}`, (0.2 + lift * 0.8) * on * (1 - pull * 0.7), s * 0.08 * on, s * 0.05);
    setJoint(out, `knee${side}`, -(0.28 + lift * 1.15) * on * (1 - pull * 0.6) - 0.05 * over);
    setJoint(out, `ankle${side}`, (-0.55 * pull + 0.1 * (1 - pull)) * on + 0.03 * over);
  }
  // over the gunwale: the right leg swings high and in, the left follows
  const sw = Math.sin(over * Math.PI), sw2 = Math.sin(Math.max(0, over - 0.3) / 0.7 * Math.PI);
  addJoint(out, 'hipR', sw * 1.1 * (over < 0.6 ? 1 : 0.6), 0, sw * 0.25); addJoint(out, 'kneeR', -sw * 1.2);
  addJoint(out, 'hipL', sw2 * 0.7); addJoint(out, 'kneeL', -sw2 * 0.9);
  addJoint(out, 'spine', -sw * 0.18); addJoint(out, 'shoulderL', sw * 0.5); addJoint(out, 'shoulderR', sw * 0.5);
  out.curlL = out.curlR = 0.85 * on + REST_CURL * over; out.thumbL = out.thumbR = 0.5 * on;
  out.blink = 0; out.mood = over > 0.5 ? 1 : 0; out.pain = 0; out.maskDown = 0; out.regulator = 0; out.gear = 1;
  return out;
}
