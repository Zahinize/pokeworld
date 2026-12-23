/**
 * The trainer in the water (third-person view, 2026-12-21): the picked trainer's authored model, placed on the
 * player every frame and swum by src/engine/player/trainerAnim.ts — hanging and sculling when still, stretched out
 * and kicking when under way, banking into turns, throwing, pointing the team at a quarry, curling at a hit.
 * Render-only: the simulation still knows the player as a point. Hidden in first-person view, on a bird's back,
 * in the dojo and on the menu reef.
 */
import { DEV_HOOKS } from '@/devHooks';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { useStore } from '@/state/store';
import { GAME } from '@/data/gameConfig';
import { TRAINERS } from '@/data/trainers';
import { climbPose, divePose, kickRate, newPose, newSwimBody, standPose, swimPose } from '@/engine/player/trainerAnim';
import { BERRY_RULES } from '@/data/berries';
import { CLIMB_STEPS, handshakePoint } from '@/engine/cinematic/finale';
import { CHEST as CHEST_RULES } from '@/data/chest';
import { loadTrainerBody, subscribeTrainerEpoch, trainerEpoch, type TrainerBody } from './trainerVrm';
import { HandWeapon } from './WeaponView';

/** Where the player point sits on the body: this far up the spine from the hips (about the chest). */
const CHEST = 0.34;
/** The regulator's bubbles: the pool, and the seconds between two breaths out. */
const BUBBLES = 48, BREATH_EVERY = 3.1;
/** How long the faint plays before the knocked-out trainer fades from the water, and how long the fade takes. */
const FAINT_SECONDS = 2.4, FADE_SECONDS = 1.1;
/** A hand goes out for a berry or a held item from this far beyond the distance at which it is picked up
 *  (USER REQUEST 2026-12-22: the trainer grabs it from two or three metres away), and the grab plays this long. */
const REACH_AHEAD = 3.2, GRAB_SECONDS = 0.6;

export function TrainerAvatar() {
  const trainerId = useStore((s) => s.save.trainer?.id) ?? TRAINERS[0].id;
  const [body, setBody] = useState<TrainerBody | null>(null);
  const epoch = useSyncExternalStore(subscribeTrainerEpoch, trainerEpoch);   // a restored GPU context: load the body afresh
  useEffect(() => {
    let live = true, made: TrainerBody | null = null;
    void loadTrainerBody(trainerId).then((b) => {
      if (!live) { b.dispose(); return; }
      made = b; setBody(b); session.trainerBodyReady = true;
      if (DEV_HOOKS) { const w = window as unknown as { pwTrainerBody?: TrainerBody; pwAvatar?: unknown }; w.pwTrainerBody = b; w.pwAvatar = st.current; }   // dev: inspect the swimmer and its animation state
    }).catch(() => { /* no model: first-person still plays */ });
    return () => { live = false; made?.dispose(); setBody(null); session.trainerBodyReady = false; };
  }, [trainerId, epoch]);

  const pose = useMemo(() => newPose(), []);
  const st = useRef({ t: 0, kick: 0, speed: 0, fwd: 0, strafe: 0, rise: 0, yaw: 0, yawRate: 0, out: 0, koT: 0, gone: 0, armed: 0, primed: false, breath: 1.2, puff: 0, lastHurt: 9 });
  // the reach for a pickup: the item's place, the hand, how far out it is, and the grab once the item is taken
  const reach = useMemo(() => ({ w: 0, side: 1, x: 0, y: 0, z: -1, grip: 0, on: false, grabT: 9, tx: 0, ty: 0, tz: 0, near: 9 }), []);
  // the regulator's bubbles: a small pool, each rising and wobbling until it reaches the surface or fades
  const bubbles = useRef<THREE.InstancedMesh>(null);
  const pool = useMemo(() => Array.from({ length: BUBBLES }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0.03, ph: 0 })), []);
  const bubbleMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#e4f7ff', transparent: true, opacity: 0.5, depthWrite: false }), []);
  useEffect(() => () => bubbleMat.dispose(), [bubbleMat]);
  const swim = useMemo(() => newSwimBody(), []);
  const v = useMemo(() => ({ e: new THREE.Euler(0, 0, 0, 'YXZ'), up: new THREE.Vector3(), mouth: new THREE.Vector3(), m: new THREE.Matrix4(), s: new THREE.Vector3(), q: new THREE.Quaternion(), d: new THREE.Vector3(), sh: new THREE.Vector3() }), []);
  const shoulders = useMemo(() => (body ? { L: body.vrm.humanoid.getNormalizedBoneNode('leftUpperArm'), R: body.vrm.humanoid.getNormalizedBoneNode('rightUpperArm') } : null), [body]);

  /** A berry, a dropped held item or the open chest's loot coming within reach: the hand on its side goes out
   *  for it, and as it is taken the fingers close and the arm draws back in. Works on last frame's skeleton. */
  const reachOut = (dt: number, busy: boolean) => {
    const r = reach, p = session.player, s = st.current;
    // the nearest thing that can be picked up, and how far beyond its pick-up distance it is
    let best = REACH_AHEAD, bx = 0, by = 0, bz = 0, found = false;
    const consider = (x: number, y: number, z: number, pick: number) => {
      const over = Math.hypot(x - p.x, y - p.y, z - p.z) - pick;
      if (over < best) { best = over; bx = x; by = y; bz = z; found = true; }
    };
    if (!busy) {
      for (const b of session.berries.floor) consider(b.x, b.y, b.z, BERRY_RULES.PICKUP_RADIUS);
      const d = session.chest.drop; if (d?.floor) consider(d.floor.x, d.floor.y, d.floor.z, BERRY_RULES.PICKUP_RADIUS);
      const c = session.chest; if (c.pos && c.state === 'open') consider(c.pos.x, c.pos.y, c.pos.z, CHEST_RULES.PICKUP_R);
    }
    if (found) {
      // a new item: the hand on its side (the left when the right holds a weapon)
      if (!r.on) { v.d.set(bx - p.x, 0, bz - p.z); r.side = s.armed > 0.5 ? -1 : v.d.x * Math.cos(p.yaw) - v.d.z * Math.sin(p.yaw) >= 0 ? 1 : -1; }
      r.on = true; r.tx = bx; r.ty = by; r.tz = bz; r.near = best; r.grabT = 9;
    } else if (r.on) { r.on = false; r.grabT = r.near < 0.9 && !busy ? 0 : 9; }       // it went while the hand was nearly on it: taken
    if (!r.on && r.grabT < 9) r.grabT += dt;
    const grabbing = r.grabT < GRAB_SECONDS;
    const want = r.on ? Math.min(1, (REACH_AHEAD - r.near) / 1.2) : grabbing ? 1 - Math.max(0, (r.grabT - GRAB_SECONDS + 0.25) / 0.25) : 0;
    r.w += (want - r.w) * (1 - Math.exp(-dt * (want > r.w ? 9 : 7)));
    if (r.w < 0.004 && !r.on && !grabbing) { r.w = 0; r.grip = 0; return; }
    r.grip += ((grabbing ? 1 : 0) - r.grip) * (1 - Math.exp(-dt * 14));
    // the way to the item from the shoulder, in the frame the upper arm hangs in
    const sh = r.side > 0 ? shoulders?.R : shoulders?.L, par = sh?.parent;
    if (sh && par && body) {
      sh.getWorldPosition(v.sh); par.getWorldQuaternion(v.q).invert();
      v.d.set(r.tx - v.sh.x, r.ty - v.sh.y, r.tz - v.sh.z).normalize().applyQuaternion(v.q);
      const k = 1 - Math.exp(-dt * 12);
      r.x += (v.d.x - r.x) * k; r.y += (v.d.y - r.y) * k; r.z += (v.d.z - r.z) * k;
    }
  };

  /** Let `n` bubbles go from a point, spread by `spread` metres. */
  const puff = (x: number, y: number, z: number, n: number, spread: number) => {
    for (const b of pool) {
      if (n <= 0) break;
      if (b.life > 0) continue;
      b.life = b.max = 1.8 + Math.random() * 1.2; b.ph = Math.random() * 6.28; b.r = 0.022 + Math.random() * 0.034;
      b.x = x + (Math.random() - 0.5) * spread; b.y = y + (Math.random() - 0.5) * spread; b.z = z + (Math.random() - 0.5) * spread;
      b.vx = (Math.random() - 0.5) * 0.25; b.vz = (Math.random() - 0.5) * 0.25; b.vy = 0.75 + Math.random() * 0.6;
      n--;
    }
  };
  /** The trainer breathes: every few seconds a string of bubbles leaves the regulator (USER REQUEST 2026-12-21);
   *  a blow knocks a few out at once. Then every live bubble rises. */
  const breathe = (dt: number, breathing: boolean, hurtT: number) => {
    const s = st.current, mesh = bubbles.current; if (!mesh || !body) return;
    // the mouth: just in front of and below the middle of the head
    const h = body.head.matrixWorld.elements;
    body.headCenter.getWorldPosition(v.mouth);
    v.mouth.x += -h[8] * 0.12 - h[4] * 0.07; v.mouth.y += -h[9] * 0.12 - h[5] * 0.07; v.mouth.z += -h[10] * 0.12 - h[6] * 0.07;
    const under = v.mouth.y < -0.35;
    if (breathing && under) {
      s.breath -= dt;
      if (s.breath <= 0) { s.breath = BREATH_EVERY + Math.random() * 0.8; s.puff = 0.75; }         // breathe out
      if (s.puff > 0) { const was = Math.floor(s.puff / 0.085); s.puff -= dt; if (Math.floor(Math.max(0, s.puff) / 0.085) !== was) puff(v.mouth.x, v.mouth.y, v.mouth.z, 1, 0.05); }
      if (hurtT < s.lastHurt) puff(v.mouth.x, v.mouth.y, v.mouth.z, 7, 0.16);
    }
    s.lastHurt = hurtT;
    let n = 0;
    for (const b of pool) {
      if (b.life <= 0) continue;
      b.life -= dt; b.ph += dt * 5;
      b.x += (b.vx + Math.sin(b.ph) * 0.12) * dt; b.z += (b.vz + Math.cos(b.ph * 0.8) * 0.12) * dt; b.y += b.vy * dt;
      b.vx *= 1 - dt * 1.5; b.vz *= 1 - dt * 1.5;
      if (b.y > -0.06) b.life = 0;                                    // it reached the surface
      if (b.life <= 0) continue;
      const age = 1 - b.life / b.max, r = b.r * (0.6 + age * 0.9) * Math.min(1, b.life / 0.3);
      v.s.set(r, r * (1 + Math.sin(b.ph * 1.7) * 0.12), r);
      mesh.setMatrixAt(n++, v.m.compose(v.mouth.set(b.x, b.y, b.z), v.q.identity(), v.s));
    }
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; mesh.visible = n > 0;
  };

  // dev: step the reach by hand (the game pauses itself whenever the preview pane is hidden)
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as { pwReach?: unknown }).pwReach = { state: reach, step: reachOut }; });

  useFrame((_, frameDt) => {
    if (!body) return;
    const root = body.root;
    // a boat scene (the arrival, the finale): this body is its trainer — on deck, through the air, in the water
    const arr = session.cine;
    if (arr) {
      const d = arr.frame.diver, dt = Math.min(0.05, frameDt), s = st.current;
      root.visible = true; s.t += dt; s.primed = false; s.gone = 0; reach.w = 0; reach.on = false;
      body.setOpacity(1);
      if (d.climb >= 0) {
        climbPose(pose, d.climb, CLIMB_STEPS);
        v.e.set(0, d.yaw, 0); root.quaternion.setFromEuler(v.e);
        root.position.set(d.x, d.y + body.hipsHeight, d.z);
      } else if (!d.free) {
        // a handshake: the palm goes to the point shared with whichever friend has a hand out
        const fr = arr.frame.crew[0].shake >= arr.frame.crew[1].shake ? arr.frame.crew[0] : arr.frame.crew[1];
        const arm = d.shake > 0.02 ? body.armTo(v.d.copy(handshakePoint(v.d, d, fr, arr.t))) : body.armTo(null);
        standPose(pose, s.t, { seed: 0, wave: d.wave, proud: d.talk * (1 - d.thumb), thumb: d.thumb, point: d.point, shake: d.shake, beat: arr.t, shakeArm: arm });
        if (d.talk > 0.5 || d.cheer > 0.5) pose.mood = 1;
        v.e.set(0, d.yaw, 0); root.quaternion.setFromEuler(v.e);
        root.position.set(d.x, d.y + body.hipsHeight, d.z);
      } else {
        if (d.swim > 0 || d.air <= 0) { s.kick += kickRate(d.swim) * dt; swimPose(pose, { t: s.t, kick: s.kick, speed: d.swim, strafe: 0, rise: 0, yawRate: 0, throwT: 9, hurtT: 9, orderT: 9, out: 0, thumbsUp: d.thumb, wave: d.wave }, swim); }
        else divePose(pose, d.air);
        if (d.cheer > 0.5) pose.mood = 1;
        v.e.set(-d.tilt, d.yaw, 0); root.quaternion.setFromEuler(v.e);
        v.up.set(0, 1, 0).applyQuaternion(root.quaternion);
        root.position.set(d.x - v.up.x * CHEST, d.y - v.up.y * CHEST, d.z - v.up.z * CHEST);
      }
      pose.gear = 1; pose.maskDown = d.mask; pose.regulator = d.regulator;
      body.apply(pose, dt);
      breathe(dt, d.free && d.air <= 0 && d.regulator > 0.5, 9);
      return;
    }
    const show = session.viewMode === 'third' && useStore.getState().screen === 'play' && session.aimNear - GAME.THIRD.NEAR > 1.15;
    root.visible = show;
    if (!show) { st.current.primed = false; reach.w = 0; reach.on = false; breathe(Math.min(0.05, frameDt), false, 9); return; }
    const dt = Math.min(0.05, frameDt), p = session.player, s = st.current;
    const paused = session.phase === 'paused';
    if (!paused) s.t += dt;
    // the swimmer's motion in their own frame, eased so the body never twitches
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), k = 1 - Math.exp(-dt * 7);
    if (!s.primed) { s.yaw = p.yaw; s.speed = 0; s.fwd = 0; s.strafe = 0; s.rise = 0; s.yawRate = 0; s.primed = true; }
    s.speed += (p.speed / GAME.SWIM_SPEED - s.speed) * k;
    { const [ax, ay, az] = p.forward(); s.fwd += ((p.vx * ax + p.vy * ay + p.vz * az) / GAME.SWIM_SPEED - s.fwd) * k; }   // signed: backing away is negative
    s.strafe += ((p.vx * rx + p.vz * rz) / GAME.SWIM_SPEED - s.strafe) * k;
    s.rise += (p.vy / GAME.SWIM_SPEED - s.rise) * k;
    let dy = p.yaw - s.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    s.yawRate += ((dt > 0 ? dy / dt : 0) - s.yawRate) * k; s.yaw = p.yaw;
    const ko = session.recoveringT > 0;
    s.out += ((ko ? 1 : 0) - s.out) * (1 - Math.exp(-dt * (ko ? 6 : 3)));
    s.koT = ko ? s.koT + (paused ? 0 : dt) : 0;
    s.armed += ((session.chest.weapon !== 'hands' ? 1 : 0) - s.armed) * (1 - Math.exp(-dt * 9));
    const f = session.trainerFx;
    if (!paused) s.kick += kickRate(s.speed) * dt;
    if (!paused) reachOut(dt, ko || f.throwT < GAME.THIRD.WINDUP + 0.5);
    swimPose(pose, { reach: reach.w > 0 ? reach : undefined, t: s.t, kick: s.kick, speed: s.speed, fwd: s.fwd, strafe: Math.max(-1, Math.min(1, s.strafe)), rise: Math.max(-1, Math.min(1, s.rise)), yawRate: s.yawRate, throwT: f.throwT, hurtT: f.hurtT, orderT: f.orderT, hurtSide: f.hurtSide, armed: s.armed, out: s.out, koT: s.koT }, swim);
    // the body follows the look direction: fully when stretched out, a little when hanging upright
    const go = Math.min(1, s.speed / 0.75);
    // at the surface a swimmer lies on the water: looking UP there no longer tips the body up out of it (looking down
    // still does — that is the dive). Below about a metre the body follows the look freely again
    const atSurface = Math.max(0, Math.min(1, (p.y + 1.0) / 0.8)), lookUp = Math.max(0, p.pitch);
    const pitch = p.pitch - lookUp * atSurface * atSurface * (3 - 2 * atSurface);
    v.e.set(-swim.tilt + pitch * (0.3 + 0.7 * go) * (1 - s.out), p.yaw + swim.turn, swim.roll);
    root.quaternion.setFromEuler(v.e);
    v.up.set(0, 1, 0).applyQuaternion(root.quaternion);
    // a blow knocks the body back and aside for a moment; a faint lets it sink a little (the player point stays put)
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    root.position.set(
      p.x - v.up.x * CHEST - fx * swim.pushBack + rx * swim.pushSide,
      p.y - v.up.y * CHEST - 0.12 - swim.sink,
      p.z - v.up.z * CHEST - fz * swim.pushBack + rz * swim.pushSide,
    );
    // knocked out: once the faint has played the body fades out of the water, turning see-through the way a fainted
    // wild Pokémon does (USER FEEDBACK 2026-12-22: no shrinking), in a few last bubbles; it is back the moment the
    // trainer comes round
    const wasGone = s.gone;
    s.gone = ko ? Math.min(1, s.gone + (s.koT > FAINT_SECONDS && !paused ? dt / FADE_SECONDS : 0)) : Math.max(0, s.gone - dt / 0.35);
    if (wasGone === 0 && s.gone > 0 && ko) puff(root.position.x, root.position.y + 0.3, root.position.z, 10, 0.7);
    body.setOpacity(1 - s.gone * s.gone * (3 - 2 * s.gone));
    if (s.gone >= 1) root.visible = false;
    body.apply(pose, paused ? 0 : dt);
    breathe(paused ? 0 : dt, !ko, f.hurtT);
  });

  // the weapon in hand shows with the swimmer, in a dive (not in the arrival scene, where the hands are free)
  const weaponShown = () => !!body && body.root.visible && !session.cine && st.current.gone < 0.2;
  return body ? (
    <>
      <primitive object={body.root} />
      <HandWeapon hand={body.hand} shown={weaponShown} />
      <instancedMesh ref={bubbles} args={[undefined, bubbleMat, BUBBLES]} frustumCulled={false} visible={false} renderOrder={7}><sphereGeometry args={[1, 8, 6]} /></instancedMesh>
    </>
  ) : null;
}
