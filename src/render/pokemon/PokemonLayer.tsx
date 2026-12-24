/**
 * Renders every Pokémon as a GPU-instanced, camera-facing sprite. One InstancedMesh per species sharing
 * one spritesheet texture; animation, flip, fade, hit-flash and bioluminescent glow are per-instance
 * attributes read by a single shader. Bioluminescent species get an additive halo layer at night.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { COMBAT, DIVE, PRIMAL, FLOAT_WHALE } from '@/data/combatConfig';
import { sheetKey, SHEET_GLSL, sheetUniforms } from './sprites';
import { CAST_FLOURISH, DANCE_PERIOD, STRIKE, STRIKE_SECONDS, IDLE_CLIP, CAST_CLIP, IDLE_SURGE, SHINY_REST_FRAME, CHARGE_BITE, CHARGE_BITE_LEAD, HUNT_BITE_PERIOD, IDLE_BITE_PERIOD, NO_IDLE_BITE, SHINY_HALO_PULSE, FAINT, FAINT_SECONDS, FAINT_GENERIC_SECONDS } from '@/data/personality';
import { floorY } from '@/engine/world/terrain';
import { GAME } from '@/data/gameConfig';
import { skyPartnerScale } from '@/data/sky';
import type { SpriteSheet } from './sprites';
import type { Entity } from '@/engine/ai/types';

const VERT = /* glsl */ `
attribute float aPhase;
attribute float aFlip;
attribute float aAlpha;
attribute float aFlash;
attribute float aGlow;
attribute float aSize;
attribute float aStatus;
attribute float aTilt;
uniform float uTime, uFrameTime, uFrames, uCols, uRows, uAspect;
varying vec2 vUv;
varying float vAlpha, vFlash, vGlow, vDepth, vWorldY, vStatus;
void main() {
  float frame = mod(floor((uTime + aPhase) / uFrameTime), uFrames);
  float col = mod(frame, uCols);
  float row = floor(frame / uCols);
  vec2 uv = vec2(position.x + 0.5, position.y + 0.5);
  uv.x = aFlip > 0.0 ? uv.x : 1.0 - uv.x;
  vUv = (vec2(col, uRows - 1.0 - row) + uv) / vec2(uCols, uRows);
  vec4 center = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float h = aSize;
  float w = h * uAspect;
  // aTilt pitches the sprite in its billboard plane (feeding fish tip nose-down like grazing birds)
  float tc = cos(aTilt), ts = sin(aTilt);
  vec2 lp = vec2(position.x * w, position.y * h);
  lp = vec2(lp.x * tc - lp.y * ts, lp.x * ts + lp.y * tc);
  vec3 world = center.xyz + camRight * lp.x + camUp * lp.y;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vDepth = -mv.z;
  vWorldY = world.y;
  gl_Position = projectionMatrix * mv;
  vAlpha = aAlpha; vFlash = aFlash; vGlow = aGlow; vStatus = aStatus;
}`;

const FRAG = SHEET_GLSL + /* glsl */ `
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uLight;
uniform float uTime;
varying vec2 vUv;
varying float vAlpha, vFlash, vGlow, vDepth, vWorldY, vStatus;
void main() {
  vec4 tex = sampleSheet(vUv);
  if (tex.a < 0.45) discard;
  vec3 col = tex.rgb;
  // 4 = a dormant boss: a black silhouette wrapped in a slow violet-black glow — its colours are
  // revealed only when the trainer reaches the lair (no light, no depth tint, no caustics touch it)
  if (vStatus > 3.5 && vStatus < 4.5) {
    float pulse = 0.6 + 0.4 * sin(uTime * 1.7 + vWorldY * 0.5);
    float lum = dot(tex.rgb, vec3(0.3, 0.59, 0.11));
    // the body stays black; only its brightest markings catch a faint violet sheen — the aura does the glowing
    col = vec3(0.01, 0.005, 0.025) + vec3(0.1, 0.02, 0.2) * vGlow * pulse * (0.15 + 0.85 * lum * lum);
    float fogS = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
    col = mix(col, uFogColor, fogS * 0.6);
    gl_FragColor = vec4(col, tex.a * vAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  // 5..6 = knocked out: the colour drains to a cool grey as the body goes still (the fraction is how far)
  if (vStatus > 4.5) { float lum = dot(col, vec3(0.3, 0.59, 0.11)); col = mix(col, vec3(lum) * vec3(0.62, 0.68, 0.78), clamp(vStatus - 5.0, 0.0, 1.0)); }
  // status tints: 1=slow (frost), 2=blind (ink veil), 3=stun (white pulse)
  else if (vStatus > 2.5) col = mix(col, vec3(1.0), 0.35 + 0.25 * sin(uTime * 14.0));
  else if (vStatus > 1.5) col = mix(col, vec3(0.1, 0.12, 0.2), 0.45);
  else if (vStatus > 0.5) col = mix(col, vec3(0.55, 0.8, 1.0), 0.4);
  // water absorption with depth (reds go first)
  float depth = clamp(-vWorldY / 60.0, 0.0, 1.0);
  col *= mix(vec3(1.0), vec3(0.62, 0.85, 1.0), depth * 0.7);
  col *= uLight;
  // caustic shimmer near the surface
  col *= 1.0 + (1.0 - depth) * 0.08 * sin(uTime * 2.3 + vWorldY * 3.0);
  col = mix(col, vec3(1.0), vFlash);
  col += vGlow * (col * 1.2 + vec3(0.35, 0.9, 1.0) * 0.5);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
  col = mix(col, uFogColor, fog * (1.0 - vGlow * 0.6));
  gl_FragColor = vec4(col, tex.a * vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const HALO_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying vec2 vUv; varying float vAlpha; varying vec3 vColor;
void main() {
  vUv = position.xy + 0.5;
  vec4 center = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 world = center.xyz + camRight * (position.x * aSize) + camUp * (position.y * aSize);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  vAlpha = aAlpha; vColor = aColor;
}`;
const HALO_FRAG = /* glsl */ `
varying vec2 vUv; varying float vAlpha; varying vec3 vColor;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  a = a * a * vAlpha;
  gl_FragColor = vec4(vColor * a, a);
}`;

const CAPACITY_PAD = 14;

/** A batch's per-instance values, interleaved in one buffer (performance pass, 2026-12-24: eight separate attributes
 *  were eight uploads per batch per frame — over 700 a frame with 80 sheets on screen; this is one). Slots, in order: */
const INST = 8, I_PHASE = 0, I_FLIP = 1, I_ALPHA = 2, I_FLASH = 3, I_GLOW = 4, I_SIZE = 5, I_STATUS = 6, I_TILT = 7;
interface SpeciesBatch {
  mesh: THREE.InstancedMesh;
  mat: THREE.ShaderMaterial;
  capacity: number;
  /** capacity × INST floats: phase, flip, alpha, flash, glow, size, status, tilt per instance. */
  data: Float32Array;
  buffer: THREE.InstancedInterleavedBuffer;
  sheet: SpriteSheet;
}

const planeGeo = new THREE.PlaneGeometry(1, 1);
const tmpM = new THREE.Matrix4();
const facingMemo = new Map<number, number>();
/** Which way an entity's sprite last faced (+1/−1 along the camera's right), for layers that ride on it (HatLayer). */
export const facingOf = (id: number): number => facingMemo.get(id) ?? 1;
const tiltMemo = new Map<number, number>();
/** Per-entity clip bookkeeping (2026-12-19, seamless clips): `shift` is added to the idle loop's phase so the loop sits on
 *  its rest frame the moment a drawn clip ends; `due` is when the next idle-beat clip is wanted; `start` the render time
 *  it is booked for (the loop's next pass through the rest frame); `playing` the render time the showing clip began
 *  (−1 when none) and `dur` its length. */
type ClipMemo = { shift: number; due: number; start: number; playing: number; dur: number; cue: string };   // cue: the charge cue last seen (CHARGE_BITE) — a bite per charge, on its edge
/** Wailord's lore modes in which no clip plays: it is running for the surface, in the air, bouncing, or a shadow on the sand. */
const WHALE_NO_CLIP: ReadonlySet<string> = new Set(['run', 'air', 'bounce', 'sound', 'rise']);
const clipMemo = new Map<number, ClipMemo>();
if (import.meta.env.DEV) (window as unknown as { __clipMemo: Map<number, ClipMemo> }).__clipMemo = clipMemo;   // dojo checks of the clip timing
/** Partner pose: true while the partner is clearly swimming TOWARD the trainer (show its face). */
const partnerFrontMemo = new Map<number, boolean>();

// ------------------------------------------------------------------ cast flourishes
interface FlourishPose {
  tilt: number;         // added in-plane roll
  scale: number;        // multiplied onto sprite scale (squash / pulses)
  dx: number; dy: number; dz: number; // world-space offset from the entity's anchor
  glow: number;         // charging-power aura (floors the instance glow)
  keepCastTilt: boolean;// shiver layers OVER the rear-back; the others replace it
  alpha: number;        // multiplied onto the instance alpha (a faint dissolving)
  flash: number;        // floors the white flash (a fang glint, the KO hit)
  grey: number;         // 0..1 colour drain (knock-outs)
}
const flPose: FlourishPose = { tilt: 0, scale: 1, dx: 0, dy: 0, dz: 0, glow: 0, keepCastTilt: false, alpha: 1, flash: 0, grey: 0 };
const resetPose = () => { flPose.tilt = 0; flPose.scale = 1; flPose.dx = 0; flPose.dy = 0; flPose.dz = 0; flPose.glow = 0; flPose.keepCastTilt = false; flPose.alpha = 1; flPose.flash = 0; flPose.grey = 0; };
const smooth = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

/**
 * The species' wind-up choreography at `now` — continuous transforms only (tilt, scale,
 * offset, glow), never sheet swaps: smooth motion is what makes the twirl read well.
 * Pure math on (entity, time); null outside a flourishing wind-up. The release whip after
 * castAt is untouched.
 */
/** The height a Pokémon's sprite is drawn at, in metres. Wilds draw at their species size; the reef giants shrink as
 *  companions (COMBAT.COMPANION_GIANT_SHRINK) and no companion may draw taller than 2.4 m, so it never walls off the
 *  view; flyers draw at flock scale. Move effects that have to sit on the sprite (Water Spout's blowhole) use this too. */
export function drawnScale(e: Entity): number {
  if (e.role !== 'partner') return e.species.size * e.scaleMul * (e.species.spriteScale ?? 1);
  if (e.species.skyOnly) return skyPartnerScale(e.species.size) * e.scaleMul;
  return Math.min(e.species.size * e.scaleMul * 0.62 * (COMBAT.COMPANION_GIANT_SHRINK[e.species.id] ?? 1), 2.4);
}

/** Where the drawn sprite's centre sits: the sprite is anchored so its foot stays at the entity's foot (y − size/2), so a
 *  shrunken companion's centre sits below e.y. */
export function drawnCenterY(e: Entity): number { return e.y + drawnScale(e) * 0.5 - e.species.size * 0.5; }

function flourishPose(e: Entity, now: number, f: number, casting: (id: number) => string | null): FlourishPose | null {
  const fl = CAST_FLOURISH[e.species.id];
  if (!fl || e.castAt <= 0 || now >= e.castAt || now < e.castFrom) return null;
  if (fl.moves && !fl.moves.includes(casting(e.id) ?? '')) return null; // a flourish kept for one move (Poliwrath's Hydro Pump spin)
  const dur = Math.max(e.castAt - e.castFrom, 0.001);
  const p = (now - e.castFrom) / dur;
  resetPose();
  switch (fl.kind) {
    case 'dance': {
      // the dragon dance: a rising orbit that quickens toward the strike, banking into the
      // turn, power building as glow. The radius envelope opens and closes, so the body
      // leaves home gently and lands home EXACTLY at release — the whip fires from center.
      const loops = Math.max(1, Math.round(dur / DANCE_PERIOD));
      const ph = p * p * loops * Math.PI * 2;              // accelerating, like the twirl
      const env = Math.sin(p * Math.PI);
      const r = Math.min(1.1, e.species.size * 0.3 + 0.25) * env;
      flPose.dx = Math.cos(ph + e.phase) * r;
      flPose.dz = Math.sin(ph + e.phase) * r;
      flPose.dy = 0.22 * Math.min(2.5, e.species.size) * env;  // lifts through the dance
      flPose.tilt = f * Math.sin(ph) * 0.38;               // banks into the circle — the sway
      flPose.scale = 1 + 0.05 * Math.sin(ph * 2);          // breath
      flPose.glow = 0.5 * p;                               // power visibly gathering
      break;
    }
    case 'coil':
      flPose.tilt = f * Math.sin(p * Math.PI) * 1.15;      // roll into a C…
      flPose.scale = 1 - 0.12 * Math.sin(p * Math.PI);     // …and compress, spring on release
      break;
    case 'pump':
      flPose.scale = 1 + 0.14 * Math.max(0, Math.sin(p * Math.PI * 4));  // two bell-pulses
      break;
    case 'shiver':
      flPose.tilt = Math.sin(now * 42 + e.phase * 9) * 0.09 * Math.min(1, p * 3);
      flPose.keepCastTilt = true;                          // tremble OVER the rear-back
      break;
    case 'twirl':
      flPose.tilt = p * p * Math.PI * 6;                   // accelerating 3-turn spin
      break;
    case 'quiver':
      // the piranha tenses: a tremble that grows with the wind-up, over a crouch, on top of the rear-back
      flPose.tilt = Math.sin(now * 38 + e.phase * 9) * 0.13 * p * p;
      flPose.scale = 1 - 0.1 * smooth(p);
      flPose.keepCastTilt = true;
      break;
    case 'crouch':
      // the ninja frog sets its feet: sinks and compresses, leaning back a touch, power gathering as glow
      flPose.scale = 1 - 0.14 * smooth(p);
      flPose.tilt = -f * 0.2 * smooth(p);
      flPose.dy = -0.12 * Math.min(2.5, e.species.size) * smooth(p);
      flPose.glow = 0.35 * p;
      break;
  }
  return flPose;
}

/**
 * The species' release choreography (STRIKE) from castAt for STRIKE_SECONDS — it replaces the generic forward
 * whip. `rx/rz` is the camera-right axis so "forward" follows the sprite's facing f. Null outside the strike.
 */
function strikePose(e: Entity, now: number, f: number, rx: number, rz: number, onClip = false): FlourishPose | null {
  const kind = STRIKE[e.species.id];
  if (!kind || e.castAt <= 0 || now < e.castAt) return null;
  const dur = STRIKE_SECONDS[kind];
  const t = now - e.castAt;
  if (t >= dur) return null;
  const p = t / dur, size = Math.min(2.5, e.species.size);
  resetPose();
  switch (kind) {
    case 'spring': {
      // the coil lets go: whips forward past level, then a damped sway back to rest; a stretch pulse and a recoil
      // (on a drawn clip the pixels rear and whip — only the recoil, a softer pulse and the glow ride along)
      const sway = onClip ? 0 : Math.exp(-3.4 * p) * Math.cos(p * Math.PI * 2 * 1.7);
      flPose.tilt = f * 0.8 * sway;
      flPose.scale = 1 + (onClip ? 0.08 : 0.18) * Math.exp(-5 * p) * Math.sin(p * Math.PI * 2);
      const recoil = -0.32 * size * Math.sin(p * Math.PI) * Math.exp(-2 * p);
      flPose.dx = f * rx * recoil; flPose.dz = f * rz * recoil;
      flPose.glow = 0.4 * (1 - p);
      break;
    }
    case 'snap': {
      // two and a half jaw chomps: the nose dips and lifts fast, the body pops on each, a fang glint on the first
      // (on a drawn clip the pixels chomp — only the lunge and the glint ride along)
      const chomp = onClip ? 0 : Math.sin(p * Math.PI * 5);
      flPose.tilt = f * 0.34 * chomp * (1 - p * 0.6);
      flPose.scale = 1 + 0.12 * Math.abs(chomp) * (1 - p);
      const lunge = 0.3 * size * Math.sin(p * Math.PI) * (1 - p);
      flPose.dx = f * rx * lunge; flPose.dz = f * rz * lunge;
      flPose.flash = Math.max(0, 1 - p / 0.14) * 0.45;
      break;
    }
    case 'flip': {
      // the ninja's kick: a full forward somersault on a hop, landing in a squash
      const roll = smooth(p);
      flPose.tilt = f * Math.PI * 2 * roll;
      flPose.dy = 0.55 * size * Math.sin(p * Math.PI);
      const land = p > 0.78 ? Math.sin((p - 0.78) / 0.22 * Math.PI) : 0;
      flPose.scale = 1 + 0.1 * Math.sin(p * Math.PI) - 0.12 * land;
      const hop = 0.25 * size * Math.sin(p * Math.PI);
      flPose.dx = f * rx * hop; flPose.dz = f * rz * hop;
      flPose.glow = 0.3 * (1 - p);
      break;
    }
  }
  return flPose;
}

/**
 * The knock-out (FAINT) over the body's whole stay (e.animT from the KO): the species' way of going down, the grey
 * drain and the final fade. Species without an entry get the generic plain fade over FAINT_GENERIC_SECONDS.
 */
function faintPose(e: Entity, f: number, rx: number, rz: number): FlourishPose {
  const kind = FAINT[e.species.id];
  const t = e.animT, size = Math.min(2.5, e.species.size);
  resetPose();
  if (!kind) { flPose.alpha = Math.max(0, 1 - t / (FAINT_GENERIC_SECONDS - 0.2)); return flPose; }
  const dur = FAINT_SECONDS[kind];
  flPose.flash = Math.max(0, 1 - t / 0.12) * 0.6;               // the hit that did it
  switch (kind) {
    case 'keel': {
      // keels over sideways, a wobble that settles, colour draining, slipping a little the way it falls
      const roll = 1 - Math.exp(-2.2 * t);
      flPose.tilt = f * (1.3 * roll + 0.14 * Math.sin(t * 5.5) * Math.exp(-t * 1.2));
      const slip = 0.18 * size * roll;
      flPose.dx = f * rx * slip; flPose.dz = f * rz * slip;
      flPose.scale = 1 - 0.05 * t / dur;
      flPose.grey = smooth(t / 1.0);
      flPose.alpha = t < dur - 1.0 ? 1 : Math.max(0, (dur - t) / 1.0);
      break;
    }
    case 'thrash': {
      // a violent thrash that dies out over the first second, then it turns belly-up and goes still
      const th = Math.max(0, 1 - t / 0.9);
      const belly = smooth((t - 0.45) / 0.9);
      flPose.tilt = f * (0.55 * Math.sin(t * 27 + e.phase) * th * th + Math.PI * belly);
      const jerk = 0.16 * size * Math.sin(t * 31 + e.phase * 3) * th;
      flPose.dx = rx * jerk; flPose.dz = rz * jerk;
      flPose.scale = 1 + 0.06 * Math.sin(t * 27) * th;
      flPose.grey = smooth((t - 0.5) / 1.0);
      flPose.alpha = t < dur - 0.8 ? 1 : Math.max(0, (dur - t) / 0.8);
      break;
    }
    case 'crumple': {
      // knocked back onto its back, sagging as it goes still, then it dissolves — the ninja's exit
      const fall = smooth(t / 0.55);
      flPose.tilt = -f * 1.9 * fall;
      const back = -0.5 * size * (1 - Math.exp(-3 * t));
      flPose.dx = f * rx * back; flPose.dz = f * rz * back;
      flPose.dy = -0.12 * size * fall;
      const gone = smooth((t - (dur - 0.9)) / 0.9);
      flPose.scale = (1 - 0.1 * fall) * (1 - 0.15 * gone);
      flPose.grey = smooth(t / 0.9);
      flPose.alpha = 1 - gone;
      break;
    }
    case 'float': {
      // the goldfish: rolls belly-up with a wobble, then drifts UP against the sim's sink, bobbing, and fades at the top
      const roll = 1 - Math.exp(-3.2 * t);
      flPose.tilt = f * (Math.PI * roll + 0.22 * Math.sin(t * 7) * Math.exp(-t * 1.6));
      const rise = smooth((t - 0.5) / 1.6);
      flPose.dy = 0.35 * Math.max(0, t - 0.5) + 0.3 * size * rise + 0.03 * size * Math.sin(t * 3.1 + e.phase);
      flPose.dx = f * rx * 0.08 * size * roll; flPose.dz = f * rz * 0.08 * size * roll;
      flPose.grey = smooth((t - 0.4) / 1.0);
      flPose.alpha = t < dur - 0.9 ? 1 : Math.max(0, (dur - t) / 0.9);
      break;
    }
    case 'collapse': {
      // the serpent giant: rears a beat, topples nose-down like a felled tree, THUDS with a shudder, greys and sinks
      const rear = smooth(t / 0.3) * (1 - smooth((t - 0.3) / 0.35));
      const fallK = smooth((t - 0.35) / 0.95), fall = fallK * fallK;                     // gravity: slow, then all at once
      const thud = t > 1.3 ? Math.exp(-(t - 1.3) * 5) * Math.sin((t - 1.3) * 42) : 0;
      flPose.tilt = f * (-0.3 * rear + 1.5 * fall) + 0.06 * thud;
      flPose.scale = 1 + 0.08 * rear + 0.05 * thud - 0.06 * t / dur;
      flPose.dy = 0.06 * size * rear - 0.32 * size * fall;
      const fwd = -0.22 * size * fall;
      flPose.dx = f * rx * fwd + rx * 0.04 * size * thud; flPose.dz = f * rz * fwd + rz * 0.04 * size * thud;
      flPose.grey = smooth((t - 1.0) / 1.0);
      flPose.alpha = t < dur - 1.0 ? 1 : Math.max(0, (dur - t) / 1.0);
      break;
    }
    case 'spiral': {
      // the torpedo loses power: the nose drops, it corkscrews a full turn more, slowing, drifting sideways as it sinks out
      const nose = smooth(t / 0.4);
      const spin = Math.PI * 2 * (1 - Math.exp(-1.7 * Math.max(0, t - 0.3)));
      flPose.tilt = -f * (Math.PI / 2 * nose + spin);
      const r = 0.14 * size * Math.min(1, t / 0.5);
      flPose.dx = rx * r * Math.sin(spin + e.phase); flPose.dz = rz * r * Math.sin(spin + e.phase);
      flPose.dy = -0.22 * size * smooth(t / dur);
      flPose.scale = 1 - 0.08 * t / dur;
      flPose.grey = smooth((t - 0.5) / 1.0);
      flPose.alpha = t < dur - 0.7 ? 1 : Math.max(0, (dur - t) / 0.7);
      break;
    }
    case 'stagger': {
      // the boxer's count: sways on its feet, slowing, the knees buckle, and it falls flat on its back
      const sw = Math.sin(t * 8.5 + 0.6) * Math.exp(-t * 1.1) * (1 - smooth((t - 1.1) / 0.3));
      const buckle = smooth((t - 0.85) / 0.3);
      const fallK = smooth((t - 1.15) / 0.5), fall = fallK * fallK;
      const bounce = t > 1.65 ? Math.exp(-(t - 1.65) * 7) * Math.abs(Math.sin((t - 1.65) * 18)) : 0;
      flPose.tilt = f * (0.22 * sw - 1.65 * fall);
      flPose.dx = rx * 0.1 * size * sw - f * rx * 0.3 * size * fall; flPose.dz = rz * 0.1 * size * sw - f * rz * 0.3 * size * fall;
      flPose.dy = -0.1 * size * buckle - 0.12 * size * fall + 0.04 * size * bounce;
      flPose.scale = 1 - 0.06 * buckle;
      flPose.grey = smooth((t - 1.3) / 0.9);
      flPose.alpha = t < dur - 0.8 ? 1 : Math.max(0, (dur - t) / 0.8);
      break;
    }
    case 'depart': {
      // the ghost fish: the body stills and greys at once, lists, then the spirit rises, swells and flickers out
      const list = 1 - Math.exp(-2.5 * t);
      const up = smooth((t - 0.8) / 1.6), gone = smooth((t - 1.3) / 1.4);
      flPose.tilt = f * 0.35 * list;
      flPose.dy = 0.35 * Math.max(0, t - 0.8) + 0.55 * size * up;
      flPose.scale = 1 + 0.14 * up;
      flPose.glow = 0.35 * up;
      flPose.grey = smooth(t / 0.5);
      flPose.alpha = (1 - gone) * (t > 1.3 ? 0.7 + 0.3 * Math.sin(t * 38 + e.phase) : 1);
      break;
    }
    case 'topple': {
      // the turtle: knocked over onto its shell with a bounce, rocks on the shell's curve until it settles, greys, sinks
      const over = smooth(t / 0.5), bounce = Math.sin(Math.min(Math.PI, Math.max(0, t - 0.5) * 7)) * 0.3;
      const rock = 0.2 * Math.sin(t * 6.5) * Math.exp(-t * 0.9) * smooth((t - 0.6) / 0.2);
      flPose.tilt = -f * (2.3 * over + bounce + rock);
      const back = -0.28 * size * (1 - Math.exp(-3 * t));
      flPose.dx = f * rx * back; flPose.dz = f * rz * back;
      flPose.dy = -0.1 * size * over + 0.05 * size * bounce;
      flPose.scale = 1 - 0.04 * over;
      flPose.grey = smooth((t - 0.8) / 1.0);
      flPose.alpha = t < dur - 0.9 ? 1 : Math.max(0, (dur - t) / 0.9);
      break;
    }
    case 'deathroll': {
      // the crocodile: one and a half violent rolls, slowing, to end belly-up; a last lash of the tail; greys and sinks
      const roll = 1 - Math.exp(-2.4 * t);
      const lash = t > 1.4 ? Math.exp(-(t - 1.4) * 4) * Math.sin((t - 1.4) * 24) : 0;
      flPose.tilt = f * (Math.PI * 3 * roll) + 0.08 * lash;
      const slosh = 0.1 * size * Math.sin(t * 8) * Math.exp(-t * 1.5);
      flPose.dx = rx * slosh; flPose.dz = rz * slosh;
      flPose.scale = 1 + 0.05 * Math.sin(t * 16) * Math.exp(-t * 2);
      flPose.dy = -0.08 * size * smooth(t / dur);
      flPose.grey = smooth((t - 0.7) / 1.0);
      flPose.alpha = t < dur - 0.9 ? 1 : Math.max(0, (dur - t) / 0.9);
      break;
    }
    case 'whalefall': {
      // the Float Whale: a shudder through the whole body, a slow heavy roll onto its back, one last swell like a breath,
      // then the long fall — straight down, shrinking into the dark. Sized by the body itself (a giant, not a 2.5 m fish)
      const big = e.species.size;
      const shudder = Math.exp(-t * 3.2) * Math.sin(t * 34 + e.phase);
      const roll = smooth((t - 0.3) / 1.7);
      const breath = t > 0.8 && t < 1.7 ? Math.sin((t - 0.8) / 0.9 * Math.PI) : 0;
      const fallK = smooth((t - 1.4) / (dur - 1.4)), fall = fallK * fallK;
      flPose.tilt = f * (Math.PI * roll + 0.1 * Math.sin(t * 2.6) * roll * (1 - fallK)) + 0.05 * shudder;
      flPose.scale = (1 + 0.035 * shudder + 0.07 * breath) * (1 - 0.14 * fall);
      flPose.dy = -0.42 * big * fall;
      const drift = 0.06 * big * fallK;
      flPose.dx = f * rx * drift + rx * 0.012 * big * shudder; flPose.dz = f * rz * drift + rz * 0.012 * big * shudder;
      flPose.grey = smooth((t - 1.2) / 1.2);
      flPose.alpha = t < dur - 1.2 ? 1 : Math.max(0, (dur - t) / 1.2);
      break;
    }
    case 'trench': {
      // the Sea Basin Pokémon goes back to the trench it sleeps in: thrown back by the blow, it rears and its light blazes one
      // last time, gutters out in three flickers, then it tips nose-down and glides into the deep, shrinking as it goes
      const big = e.species.size;
      const back = -0.07 * big * (1 - Math.exp(-5 * t)) * (1 - smooth((t - 0.9) / 0.8));
      const rear = smooth(t / 0.45) * (1 - smooth((t - 1.0) / 0.5));
      const blaze = smooth((t - 0.2) / 0.3) * (1 - smooth((t - 0.95) / 0.25));
      const gutter = t > 1.0 && t < 1.75 ? Math.max(0, Math.sin((t - 1.0) / 0.75 * Math.PI * 3)) * (1 - (t - 1.0) / 0.75) : 0;
      const diveK = smooth((t - 1.45) / (dur - 1.45)), dive = diveK * diveK;
      flPose.tilt = f * (-0.22 * rear + 0.95 * smooth((t - 1.35) / 0.9)) + 0.03 * Math.sin(t * 40) * blaze;
      flPose.scale = (1 + 0.11 * rear) * (1 - 0.24 * dive);
      flPose.glow = 0.75 * blaze + 0.55 * gutter;
      flPose.dy = 0.05 * big * rear - 0.55 * big * dive;
      const fwd = back + 0.18 * big * dive;
      flPose.dx = f * rx * fwd; flPose.dz = f * rz * fwd;
      flPose.grey = smooth((t - 1.7) / 1.0);
      flPose.alpha = t < dur - 1.1 ? 1 : Math.max(0, (dur - t) / 1.1);
      break;
    }
  }
  return flPose;
}

// ------------------------------------------------------------------ grounding shadows
const SHADOW_CAP = 256;

/**
 * A soft blob shadow on the sea floor beneath every Pokémon: sharp and dark when the
 * body is near the bottom, wide and faint when it swims high — the reef feels inhabited.
 */
export function PokemonShadows() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const { geo, mat, aAlpha, aSize } = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mk = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(SHADOW_CAP), 1); a.setUsage(THREE.DynamicDrawUsage); return a; };
    const aAlpha = mk(), aSize = mk();
    geo.setAttribute('aAlpha', aAlpha); geo.setAttribute('aSize', aSize);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aAlpha; attribute float aSize;
        varying vec2 vUv; varying float vA;
        void main(){ vUv = uv; vA = aAlpha; vec4 w = instanceMatrix * vec4(position * aSize, 1.0); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying float vA;
        void main(){
          float d = length(vUv - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.2, d) * vA;
          if (a < 0.012) discard;
          gl_FragColor = vec4(0.008, 0.035, 0.07, a);
        }`,
    });
    return { geo, mat, aAlpha, aSize };
  }, []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  const m = useMemo(() => new THREE.Matrix4(), []);

  useFrame(() => {
    const mesh = ref.current; const eco = session.eco;
    if (!mesh) return;
    let n = 0;
    if (eco) {
      for (const e of eco.alive) {
        if (n >= SHADOW_CAP) break;
        if (e.state === 'caught' || e.state === 'removed' || e.dive.phase === 2) continue; // under on a Dive: no body, no shadow
        const fy = floorY(e.x, e.z);
        const h = e.y - fy;
        if (h > 15) continue;                       // too high up: no shadow reaches the sand
        const closeness = Math.max(0, 1 - h / 15);
        let alpha = 0.5 * Math.pow(closeness, 1.5); // DARKER the nearer the bottom
        if (e.state === 'ko') alpha *= Math.max(0, 1 - e.animT / ((FAINT[e.species.id] ? FAINT_SECONDS[FAINT[e.species.id]] : FAINT_GENERIC_SECONDS) - 0.2));
        if (alpha < 0.02) continue;
        // constant footprint, lifted off the sand: a big height-scaled quad gets sliced
        // into polygons by sloping terrain — a fixed circle never does
        m.makeTranslation(e.x, fy + 0.12, e.z);
        mesh.setMatrixAt(n, m);
        aSize.array[n] = e.species.size * e.scaleMul * 1.3;
        aAlpha.array[n] = alpha;
        n++;
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    aAlpha.needsUpdate = aSize.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, SHADOW_CAP]} frustumCulled={false} renderOrder={2} />;
}

function makeBatch(sheet: SpriteSheet, capacity: number): SpeciesBatch {
  const geo = planeGeo.clone();
  const data = new Float32Array(capacity * INST);
  for (let i = 0; i < capacity; i++) { data[i * INST + I_FLIP] = 1; data[i * INST + I_ALPHA] = 1; data[i * INST + I_SIZE] = 1; }
  const buffer = new THREE.InstancedInterleavedBuffer(data, INST, 1); buffer.setUsage(THREE.DynamicDrawUsage);
  for (const [name, at] of [['aPhase', I_PHASE], ['aFlip', I_FLIP], ['aAlpha', I_ALPHA], ['aFlash', I_FLASH], ['aGlow', I_GLOW], ['aSize', I_SIZE], ['aStatus', I_STATUS], ['aTilt', I_TILT]] as const)
    geo.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 1, at));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: true, side: THREE.DoubleSide,
    uniforms: {
      ...sheetUniforms(sheet), uTime: { value: 0 }, uFrameTime: { value: sheet.frameTime }, uFrames: { value: sheet.frames },
      uCols: { value: sheet.cols }, uRows: { value: sheet.rows }, uAspect: { value: sheet.aspect },
      uFogColor: { value: new THREE.Color() }, uFogDensity: { value: 0.02 }, uLight: { value: 1 },
    },
  });
  const mesh = new THREE.InstancedMesh(geo, mat, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return { mesh, mat, capacity, data, buffer, sheet };
}

/** Per-frame scratch, kept between frames so the layer allocates nothing while it draws. */
const frameCounts = new Map<string, number>(), frameKeys: string[] = [], frameClipT: number[] = [], frameClipDur: number[] = [];
const scratchA = new THREE.Vector3(), scratchB = new THREE.Vector3();

export function PokemonLayer() {
  const group = useRef<THREE.Group>(null);
  const batches = useRef(new Map<string, SpeciesBatch>());
  const halo = useMemo(() => {
    const geo = planeGeo.clone();
    const cap = 96;
    const aSize = new THREE.InstancedBufferAttribute(new Float32Array(cap).fill(1), 1); aSize.setUsage(THREE.DynamicDrawUsage);
    const aAlpha = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1); aAlpha.setUsage(THREE.DynamicDrawUsage);
    const aColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); aColor.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSize', aSize); geo.setAttribute('aAlpha', aAlpha); geo.setAttribute('aColor', aColor);
    const mat = new THREE.ShaderMaterial({ vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.count = 0; mesh.renderOrder = 5;
    return { mesh, aSize, aAlpha, aColor, cap };
  }, []);
  const { camera } = useThree();
  const camRight = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const g = group.current!;
    g.add(halo.mesh);
    return () => { g.remove(halo.mesh); for (const b of batches.current.values()) { g.remove(b.mesh); b.mesh.geometry.dispose(); b.mat.dispose(); } batches.current.clear(); };
  }, [halo]);

  useFrame((state) => {
    const eco = session.eco;
    const g = group.current;
    if (!eco || !g) return;
    const light = session.lighting;
    const night = light.nightness;
    const festive = session.festive;
    const time = state.clock.elapsedTime;
    if (import.meta.env.DEV) (window as unknown as { __rtime: number }).__rtime = time;
    const castingOf = (id: number) => eco.moves.castingMove(id); // which move a flourishing caster is winding up
    camera.matrixWorld.extractBasis(camRight, scratchA, scratchB);

    // Partners show their BACK while swimming with you or idling at your side, but their FRONT while
    // catching up from behind — a lagging companion chasing the trainer should look at them, not away.
    // Hysteresis on closing speed + distance keeps the sheet from flickering at the boundary.
    const partnerShowsBack = (e: (typeof eco.alive)[number]) => {
      if (e.duelWith !== -1) return false;                 // duels always face the opponent
      const p = eco.player;
      const dx = p.x - e.x, dy = p.y - e.y, dz = p.z - e.z;
      const dist = Math.hypot(dx, dy, dz) || 0.001;
      const closing = (e.vx * dx + e.vy * dy + e.vz * dz) / dist;   // m/s toward the trainer
      let front = partnerFrontMemo.get(e.id) ?? false;
      if (closing > 1.1 && dist > 3.5) front = true;                // clearly chasing from behind
      else if (closing < 0.35 || dist < 2.2) front = false;         // arrived / idling / swimming along
      partnerFrontMemo.set(e.id, front);
      return !front;
    };
    // The Lapras ferry sails away from the trainer: while it's moving off, show its back.
    const ferryShowsBack = (e: (typeof eco.alive)[number]) => {
      if (e.state !== 'ferryVoyage') return false;
      const p = eco.player;
      return (e.vx * (e.x - p.x) + e.vz * (e.z - p.z)) > 0;   // heading away from the camera
    };
    // the species' drawn clip for this moment (its sheet key), or null when the idle loop shows — and clipT / clipDur,
    // seconds into it and its length. The CAST_CLIP from castAt wins; then the IDLE_CLIP on the hunt clock (a snap every
    // HUNT_BITE_PERIOD[state] seconds of a chase, by the entity's time in the state), else on the idle beat (once every
    // 5–6 s by the entity's phase).
    // SEAMLESS CLIPS (2026-12-19): every drawn clip starts and ends on the Showdown loop's rest pose (frame 0 of the normal
    // sheet; SHINY_REST_FRAME of a shiny's). The idle-beat clip is therefore booked for the loop's NEXT pass through that
    // frame rather than cut in at once, and when any clip ends the loop's phase is shifted (ClipMemo.shift) so it resumes
    // from that same frame — no pop either way. Hunt-clock bites and casts still cut in at once (violent actions).
    let clipT = 0, clipDur = 0;
    /** Primal Kyogre's sheet key while it wears the form and the sheet is in (else null: the base form shows). */
    const primalKey = (e: (typeof eco.alive)[number]): string | null => {
      if (e.primal?.state !== 'primal') return null;
      const k = sheetKey(e.species.id, e.isShiny ? 'primalshiny' : 'primal');
      return session.sheets.has(k) ? k : null;
    };
    const loopSheet = (e: (typeof eco.alive)[number]) =>
      session.sheets.get(primalKey(e) ?? (e.isShiny && session.sheets.has(sheetKey(e.species.id, 'shiny')) ? sheetKey(e.species.id, 'shiny') : e.species.id));
    /** The loop's length and the time into it of the rest pose. */
    const loopRest = (e: (typeof eco.alive)[number]): [number, number] => {
      const sh = loopSheet(e);
      if (!sh) return [0, 0];
      return [sh.frames * sh.frameTime, (e.isShiny ? SHINY_REST_FRAME[primalKey(e) ? `${e.species.id}:primal` : e.species.id] ?? 0 : 0) * sh.frameTime];
    };
    const pickClip = (e: (typeof eco.alive)[number], now: number, m: ClipMemo): string | null => {
      const id = e.species.id, cv = CAST_CLIP[id];
      // a shiny's clips are cut from its shiny sheet; Primal Kyogre's from the Primal sheets (the form is another sprite)
      const primal = e.primal?.state === 'primal';
      if (primal && !primalKey(e)) return null;   // the Primal sheet is still on its way: the base form shows, and no clip
      const idleV = primal ? (e.isShiny ? 'primalshinyidle' : 'primalidle') : e.isShiny ? 'shinyidle' : 'idle';
      if (cv && e.castAt > 0 && now >= e.castAt) {
        const k = sheetKey(id, cv === 'idle' ? idleV : e.isShiny ? 'shinystrike' : 'strike'), sh = session.sheets.get(k);
        if (sh) { clipDur = sh.frames * sh.frameTime; clipT = now - e.castAt; if (clipT < clipDur) return k; }
      }
      if (!IDLE_CLIP[id]) return null;
      const k = sheetKey(id, idleV), sh = session.sheets.get(k);
      if (!sh) return null;
      clipDur = sh.frames * sh.frameTime;
      const period = HUNT_BITE_PERIOD[e.state];
      if (period !== undefined) { m.start = -1; clipT = e.stateT % period; return clipT < clipDur ? k : null; }
      if (NO_IDLE_BITE.has(e.state)) { m.start = -1; return null; }
      const w = eco.bossesActive ? e.whale : undefined;
      if (e.isBoss) {
        // never as the dark silhouette in its lair, while reverting, or while Wailord leaps, bounces or sounds
        if (!eco.bossesActive || e.primal?.state === 'reverting' || (w && WHALE_NO_CLIP.has(w.mode))) { m.start = -1; m.cue = ''; return null; }
        if (CHARGE_BITE.has(id)) {
          // the bite on a charge: Wailord as it lands from a breach (the jaws are open through its charge at the team) and as
          // a gulp charge starts; a boss of the usual charge a moment before its lunge launches. One bite per cue, cut in at once
          // …and Wailord's Maw on the reef (the Terror of the Reef): the sim opens its jaws on the wilds in its draught at
          // whale.snapAt and bites SNAP_LEAD s later — the clip's own snap moment — so that cue cuts in even over a beat clip
          const snap = !!w && now >= w.snapAt && now - w.snapAt < FLOAT_WHALE.SNAP_LEAD;
          const cue = w ? (w.mode === 'recover' || w.mode === 'rush' || w.mode === 'gulp' ? w.mode : snap ? `snap${w.snapAt}` : '')
            : e.state === 'charging' && e.stateT >= COMBAT.CHARGE_TELEGRAPH - CHARGE_BITE_LEAD ? 'charge' : '';
          const playing = m.start >= 0 && time >= m.start && time - m.start < clipDur;
          if (cue && cue !== m.cue && (!playing || (snap && cue.startsWith('snap') && time - m.start > 0.4))) m.start = time - (snap ? Math.min(0.2, now - w!.snapAt) : 0);
          m.cue = cue;
        }
      }
      if (m.start < 0) {
        if (time < m.due) return null;
        // in its fight Wailord's beat clip starts only if it is over before the next run for the surface (no jaws agape mid-leap)
        if (w && now + clipDur > w.bigAt + COMBAT.CHARGE_TELEGRAPH) return null;
        const [L, rest] = loopRest(e);
        const lt = time + e.phase * 10 + m.shift;   // the loop's clock (the shader's uTime + aPhase)
        m.start = L > 0 ? time + (((rest - lt % L) % L) + L) % L : time;   // its next pass through the rest frame
      }
      if (time < m.start) return null;
      clipT = time - m.start;
      return clipT < clipDur ? k : null;
    };
    const clipKey = (e: (typeof eco.alive)[number], now: number): string | null => {
      const idle = IDLE_BITE_PERIOD[0] + (IDLE_BITE_PERIOD[1] - IDLE_BITE_PERIOD[0]) * ((e.phase * 1.618) % 1);
      let m = clipMemo.get(e.id);
      if (!m) { m = { shift: 0, due: time + idle * ((e.phase * 2.718) % 1), start: -1, playing: -1, dur: 0, cue: '' }; clipMemo.set(e.id, m); }
      const k = pickClip(e, now, m);
      if (k) {
        // a surge clip (IDLE_SURGE) moves the fish too: the sim's boost runs for the clip's length (Ecosystem)
        if (m.playing < 0 && IDLE_SURGE[e.species.id]) e.boostT = Math.max(e.boostT, clipDur - clipT);
        m.playing = time - clipT; m.dur = clipDur;
      } else if (m.playing >= 0) {
        // the clip just ended on the rest pose: shift the loop onto its rest frame from that moment, re-arm the beat
        const end = m.playing + m.dur, [L, rest] = loopRest(e);
        if (L > 0) m.shift = rest - ((end + e.phase * 10) % L);
        m.playing = -1; m.start = -1; m.due = Math.max(m.due, end + idle);
      }
      return k;
    };
    const keyOf = (e: (typeof eco.alive)[number]) => {
      const back = (e.role === 'partner' && partnerShowsBack(e)) || ferryShowsBack(e);
      // a drawn clip (IDLE_CLIP / CAST_CLIP): its sheet while clipKey says it plays, then the idle loop again — never
      // while the back shows (USER FEEDBACK 2026-12-18: a companion turned to face the trainer for its bite, then back).
      // Form-aware: Primal Kyogre's clip is its own cut (pickClip)
      if (!back) { const k = clipKey(e, eco.time); if (k) return k; }
      // Primal Kyogre (PRIMAL): its true form's sheet, once it has taken it (a late sheet falls through to the base form)
      { const k = primalKey(e); if (k) return k; }
      if (e.isShiny) {
        if (back && session.sheets.has(sheetKey(e.species.id, 'shinyback'))) return sheetKey(e.species.id, 'shinyback');
        if (session.sheets.has(sheetKey(e.species.id, 'shiny'))) return sheetKey(e.species.id, 'shiny');
      }
      if (back && session.sheets.has(sheetKey(e.species.id, 'back'))) return sheetKey(e.species.id, 'back');
      return e.species.id;
    };
    // each entity's sheet key (and its clip clock) is worked out ONCE a frame and reused by the draw pass below
    const counts = frameCounts; counts.clear();
    const alive = eco.alive, keys = frameKeys, clipTs = frameClipT, clipDs = frameClipDur;
    for (let n = 0; n < alive.length; n++) { const k = keyOf(alive[n]); keys[n] = k; clipTs[n] = clipT; clipDs[n] = clipDur; counts.set(k, (counts.get(k) ?? 0) + 1); }
    // Ensure batches exist with capacity
    for (const [sid, n] of counts) {
      let b = batches.current.get(sid);
      const sheet = session.sheets.get(sid);
      if (!sheet) continue;
      if (!b || b.capacity < n || b.sheet !== sheet) { // (a sheet released and loaded again — a boss on a second dive with this layer still mounted — is a new texture: the old batch would draw nothing)
        if (b) { g.remove(b.mesh); b.mesh.geometry.dispose(); b.mat.dispose(); }
        b = makeBatch(sheet, n + CAPACITY_PAD);
        batches.current.set(sid, b);
        g.add(b.mesh);
      }
      b.mesh.count = 0;
    }
    for (const [sid, b] of batches.current) if (!counts.has(sid)) b.mesh.count = 0;

    let haloN = 0;
    for (let n = 0; n < alive.length; n++) {
      const e = alive[n];
      const bk = keys[n], bb = batches.current.get(bk);
      clipT = clipTs[n]; clipDur = clipDs[n];
      const b = bb ?? batches.current.get(e.species.id);
      if (!b || b.mesh.count >= b.capacity) continue;
      // on a drawn clip (its batch is up): the clip's own frame clock below; a drawn CAST replaces the release tilt too
      const onClip = !!bb && (bk.endsWith('idle') || bk.endsWith('strike'));   // ':idle' / ':shinyidle' / ':strike' / ':shinystrike'
      const drawnCast = onClip && bk.endsWith('strike');
      const i = b.mesh.count++;
      // facing: flip based on velocity projected on camera right; hysteresis to avoid flicker
      const dot = e.vx * camRight.x + e.vz * camRight.z;
      let f = facingMemo.get(e.id) ?? 1;
      if (dot > 0.25) f = -1; else if (dot < -0.25) f = 1;
      facingMemo.set(e.id, f);
      // species choreography: the cast flourish through the wind-up, the STRIKE through the release, the FAINT
      // through a knock-out (personality.ts) — all continuous transforms on the one sprite
      const fl = e.state === 'ko' ? faintPose(e, f, camRight.x, camRight.z)
        : flourishPose(e, eco.time, f, castingOf) ?? strikePose(e, eco.time, f, camRight.x, camRight.z, onClip);
      let alpha = 1, scale = drawnScale(e), y = e.y;
      // a clip cut on a taller canvas (a rig's pad: rows above, equal columns both sides) draws its quad taller by the
      // same ratio, so every pixel keeps its size and the feet their place — the figure never shrinks or shifts (2026-12-19)
      if (onClip) { const cs = session.sheets.get(bk), ls = loopSheet(e); if (cs && ls) scale *= (cs.height / cs.rows) / (ls.height / ls.rows); }
      // Kyogre's Primal Reversion (PRIMAL): through the telegraph it shudders in place — rocking at shifting angles
      // (three incommensurate frequencies, so the angle never settles) and jittering off its anchor, growing toward
      // the end — and glows with Chinchou's bioluminescent pulse, climbing as it gathers; the true form keeps a steadier
      // version of that pulse on its markings
      const prK = e.primal?.state === 'reverting' ? 1 - Math.max(0, e.primal.t) / PRIMAL.REVERT_T : -1;
      let shX = 0, shY = 0, shZ = 0, shTilt = 0, primalGlow = 0;
      if (prK >= 0) {
        const a = 0.12 * (0.4 + 0.6 * prK), tt = time * 1.0;
        shTilt = 0.05 * Math.sin(tt * 23) + 0.035 * Math.sin(tt * 37 + 1.3) + 0.02 * Math.sin(tt * 61);
        shX = a * Math.sin(tt * 29 + 0.7); shY = a * Math.sin(tt * 41 + 2.1) * 0.7; shZ = a * Math.sin(tt * 53 + 4.2);
        primalGlow = (0.55 + 0.45 * Math.sin(time * 2 + e.phase * 9)) * (0.6 + 0.6 * prK);
      } else if (e.primal?.state === 'primal') primalGlow = 0.35 + 0.15 * Math.sin(time * 2 + e.phase * 9);
      if (e.shelterT > 0 && !e.whale) alpha = 0; // Tatsugiri inside Dondozo's mouth: unseen (a sounding Wailord is a shadow on the sand instead)
      if (e.state === 'ko') { alpha = fl?.alpha ?? 1; }
      else if (e.state === 'caught') { const k = Math.max(0, 1 - e.animT / 0.45); scale *= k; alpha = k; }
      else if (e.state === 'captureAttempt') { scale *= 0.96 + Math.sin(e.stateT * 30) * 0.03; }
      // a bottom dweller in its hole or tunnelling (COMBAT.BOTTOM): sinks out of sight over the dig time, pops back out
      if (e.state === 'burrow' || e.state === 'ambush') { const k = Math.min(1, e.stateT / COMBAT.BOTTOM.BURROW.DIG); alpha *= 1 - k; y -= e.species.size * 0.9 * k; }
      else if (e.burrow.emergeT > 0) { const k = Math.min(1, e.burrow.emergeT / COMBAT.BOTTOM.BURROW.DIG); alpha *= 1 - k * 0.85; y -= e.species.size * 0.9 * k; }
      // mid-Dive (DIVE): gone into the entry pool over the plunge, unseen under, back as it bursts up through the exit pool
      let diveK = 0; // how far through the burst (the body pitches up out of the pool)
      if (e.dive.t > 0) {
        const dv = e.dive, into = dv.dur - dv.t;
        if (dv.phase === 1) alpha *= Math.max(0, 1 - into / DIVE.DOWN);
        else if (dv.phase === 2) alpha = 0;
        else { diveK = Math.min(1, Math.max(0, (DIVE.UP - dv.t) / DIVE.UP)); alpha *= Math.min(1, diveK * 1.6); }
      }
      // smokescreen: vanish into the cloud fast, re-emerge gradually as the smoke thins
      if (e.concealT > 0) {
        const into = Math.max(e.concealDur, 0.001) - e.concealT;
        const hide = Math.min(1, into / 0.3);
        const back = Math.max(0, 1 - e.concealT / 0.9);
        alpha *= Math.max(0.05, 1 - hide * (1 - back));
      }
      // gentle idle bob so even resting Pokémon breathe
      y += Math.sin(time * 1.3 + e.phase * 7) * 0.06 * Math.min(1.5, e.species.size);
      tmpM.makeTranslation(e.x + (fl?.dx ?? 0) + shX, y + scale * 0.5 - e.species.size * 0.5 + (fl?.dy ?? 0) + shY, e.z + (fl?.dz ?? 0) + shZ);
      b.mesh.setMatrixAt(i, tmpM);
      // the clip plays ONCE per cast or hunt snap: the phase is set so the shader's frame clock reads the time into the clip,
      // held on the last frame (the sheet's frame = floor((uTime + aPhase) / frameTime)); the idle loop keeps its per-fish phase
      b.data[i * INST + I_PHASE] = onClip ? Math.min(clipT, clipDur - 0.001) - time : e.phase * 10 + (clipMemo.get(e.id)?.shift ?? 0);
      b.data[i * INST + I_FLIP] = f;
      b.data[i * INST + I_ALPHA] = alpha;
      b.data[i * INST + I_FLASH] = Math.max(e.flashT > 0 ? Math.min(1, e.flashT * 2.5) * 0.8 : 0, fl?.flash ?? 0);
      // partners keep their TRUE colors — their presence is marked by a golden halo, not a tint
      const shinyGlow = e.isShiny && SHINY_HALO_PULSE ? 0.22 + 0.12 * Math.sin(time * 3.5 + e.phase * 5) : 0;   // the halo is off (SHINY_HALO_PULSE, USER RULING 2026-12-18)
      const glow = Math.max(shinyGlow, fl?.glow ?? 0, primalGlow, e.isBoss ? 0.18 + night * 0.3 + (e.state === 'charging' ? 0.5 : 0)
        : e.species.bioluminescent ? night * (0.55 + 0.45 * Math.sin(time * 2 + e.phase * 9))
        : e.species.id === 'finneon' || e.species.id === 'lumineon' ? night * 0.25 : 0);

      // a boss waiting in its lair is a black glowing shadow until the trainer reaches it
      const shadow = e.isBoss && (!eco.bossesActive || e.whale?.mode === 'sound'); // …and Wailord sounding (FLOAT_WHALE): the same silhouette, sliding over the sand
      b.data[i * INST + I_GLOW] = shadow ? 0.7 + 0.3 * Math.sin(time * 1.7 + e.phase * 5) : glow;
      b.data[i * INST + I_SIZE] = scale;
      b.data[i * INST + I_STATUS] = shadow ? 4 : fl && fl.grey > 0 ? 5 + Math.min(0.999, fl.grey) : e.stunT > 0 ? 3 : e.blindT > 0 ? 2 : e.slowT > 0 ? 1 : 0;
      // grazing posture: feeding schools pitch nose-down with a peck bob — but only once
      // they've actually REACHED the bottom (no mid-water somersaults during the descent);
      // passive drifters stay level — their happy surface swirl is the tell
      const atBottom = e.state === 'feed' && e.y - floorY(e.x, e.z) < GAME.FEED_TILT_FLOOR_DIST + e.species.size * 0.5;
      // chase burst (L3/L4 hunters): nose tipped forward into the surge, eased in over the first half second
      // and eased out as the burst fades, so it reads as lunging at the trainer rather than snapping
      const surgeTilt = e.hunter && e.boostT > 0 ? f * 0.3 * Math.min(1, e.boostT / 0.5) : 0;   // hunters only: a surge clip (IDLE_SURGE) keeps the drawn posture
      const tiltTarget = (atBottom && e.species.primary !== 'passive'
        ? f * (0.5 + Math.sin(time * 2 + e.phase * 11) * 0.14)
        : 0) + surgeTilt;
      // Wailord's leap, Bounce, gulp charge and ram (FLOAT_WHALE): the body follows its path — nose up as it climbs, down as it falls
      let whaleTilt = 0;
      if (e.whale && e.whale.mode !== 'brawl' && e.whale.mode !== 'windup' && e.whale.mode !== 'recover' && e.whale.mode !== 'sound') {
        const pitch = Math.atan2(e.vy, Math.max(2, Math.hypot(e.vx, e.vz)));
        whaleTilt = -f * Math.max(-1.25, Math.min(1.25, pitch));
      }
      const tPrev = tiltMemo.get(e.id) ?? 0;
      const tNow = tPrev + (tiltTarget - tPrev) * 0.06;
      tiltMemo.set(e.id, tNow);
      // cast anticipation: rear BACK through the wind-up, then whip FORWARD at release —
      // unsmoothed on purpose, the snap is the point (force visibly launches the move)
      let castTilt = 0;
      if (e.castAt > 0 && eco.time < e.castAt + 0.3) {
        if (eco.time < e.castAt) {
          const wind = Math.min(1, (eco.time - e.castFrom) / Math.max(e.castAt - e.castFrom, 0.001));
          // Water Spout (WATER_SPOUT): the nose dips through the wind-up so the back and the blowhole rise toward the surface
          castTilt = castingOf(e.id) === 'waterSpout' ? f * 0.4 * wind : -f * 0.55 * wind * wind;
        } else {
          castTilt = f * 0.6 * (1 - (eco.time - e.castAt) / 0.3);
        }
      }
      // whirled (WHIRLPOOL): rolled over on itself once per spin of the funnel, on top of whatever else it is doing
      const whirl = (e.trap.t > 0 ? (1 - e.trap.t / e.trap.dur) * e.trap.turns * Math.PI * 2 : 0)
        + (diveK > 0 ? -f * 0.7 * (1 - diveK) * (1 - diveK) : 0); // bursting out of the exit pool nose-up, levelling as it clears
      if (fl) {
        if (!fl.keepCastTilt && eco.time < e.castAt) castTilt = 0;  // the flourish IS the anticipation
        if (eco.time >= e.castAt && e.state !== 'ko') castTilt = 0;  // the strike IS the release
        b.data[i * INST + I_SIZE] = scale * fl.scale;
        b.data[i * INST + I_TILT] = tNow + castTilt + fl.tilt + whirl + shTilt;
      } else {
        b.data[i * INST + I_TILT] = tNow + (drawnCast ? 0 : castTilt) + whirl + shTilt + whaleTilt;   // the drawn cast IS the release
      }
      if ((glow > 0.05 || shadow) && haloN < halo.cap) {
        tmpM.makeTranslation(e.x + (fl?.dx ?? 0) + shX, y + (fl?.dy ?? 0) + shY, e.z + (fl?.dz ?? 0) + shZ);
        halo.mesh.setMatrixAt(haloN, tmpM);
        halo.aSize.array[haloN] = e.species.size * e.scaleMul * 3.5 + 1.5;
        const c3 = haloN * 3;
        if (shadow) {
          // the shadow's aura: a deep violet breath around the silhouette
          halo.aAlpha.array[haloN] = 0.22 + 0.1 * Math.sin(time * 1.7 + e.phase * 5);
          halo.aColor.array[c3] = 0.3; halo.aColor.array[c3 + 1] = 0.08; halo.aColor.array[c3 + 2] = 0.55;
        } else {
          halo.aAlpha.array[haloN] = glow * 0.55;
          if (festive && e.species.secondary.includes('bioluminescent')) {
            // Reef Festival: the Chinchou and Lanturn lights come in red, green and gold — the reef's fairy lights
            const k = e.id % 3;
            halo.aColor.array[c3] = k === 1 ? 0.3 : 1.0; halo.aColor.array[c3 + 1] = k === 0 ? 0.25 : k === 1 ? 1.0 : 0.85; halo.aColor.array[c3 + 2] = k === 0 ? 0.2 : k === 1 ? 0.45 : 0.35;
          } else {
            halo.aColor.array[c3] = 0.45; halo.aColor.array[c3 + 1] = 0.95; halo.aColor.array[c3 + 2] = 1.0;
          }
        }
        haloN++;
      }
      // Basculegion's soul wisps: the fallen it wears, circling it — one fewer every time a soul is spent
      if (e.souls > 0 && !shadow) {
        const R = e.species.size * 0.75 + 0.9;
        for (let k = 0; k < e.souls && haloN < halo.cap; k++) {
          const a = time * 1.25 + (k / e.souls) * Math.PI * 2;
          tmpM.makeTranslation(e.x + Math.cos(a) * R, y + e.species.size * 0.25 + Math.sin(time * 2.1 + k * 1.7) * 0.5, e.z + Math.sin(a) * R);
          halo.mesh.setMatrixAt(haloN, tmpM);
          halo.aSize.array[haloN] = 1.25 + 0.25 * Math.sin(time * 3.3 + k);
          halo.aAlpha.array[haloN] = 0.75;
          const c3 = haloN * 3;
          halo.aColor.array[c3] = 0.72; halo.aColor.array[c3 + 1] = 0.66; halo.aColor.array[c3 + 2] = 1.0;
          haloN++;
        }
      }
    }
    halo.mesh.count = haloN;
    halo.mesh.instanceMatrix.needsUpdate = true; halo.aSize.needsUpdate = true; halo.aAlpha.needsUpdate = true; halo.aColor.needsUpdate = true;
    for (const b of batches.current.values()) {
      b.mesh.visible = b.mesh.count > 0;   // an empty batch is not handed to the renderer at all
      if (b.mesh.count === 0) continue;
      // only the instances in use go to the GPU: two uploads per live batch
      const n = b.mesh.count;
      b.mesh.instanceMatrix.clearUpdateRanges(); b.mesh.instanceMatrix.addUpdateRange(0, n * 16); b.mesh.instanceMatrix.needsUpdate = true;
      b.buffer.clearUpdateRanges(); b.buffer.addUpdateRange(0, n * INST); b.buffer.needsUpdate = true;
      b.mat.uniforms.uTime.value = time;
      b.mat.uniforms.uFogColor.value.copy(light.sky);
      b.mat.uniforms.uFogDensity.value = light.fogDensity;
      b.mat.uniforms.uLight.value = 0.45 + light.ambient * 0.9;
    }
  });

  return <group ref={group} />;
}
