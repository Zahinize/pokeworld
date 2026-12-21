/**
 * The trainer in the water (third-person view, 2026-12-21): the picked trainer's authored model, placed on the
 * player every frame and swum by src/engine/player/trainerAnim.ts — hanging and sculling when still, stretched out
 * and kicking when under way, banking into turns, throwing, pointing the team at a quarry, curling at a hit.
 * Render-only: the simulation still knows the player as a point. Hidden in first-person view, on a bird's back,
 * in the dojo and on the menu reef.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { useStore } from '@/state/store';
import { GAME } from '@/data/gameConfig';
import { TRAINERS } from '@/data/trainers';
import { divePose, kickRate, newPose, newSwimBody, standPose, swimPose } from '@/engine/player/trainerAnim';
import { loadTrainerBody, type TrainerBody } from './trainerVrm';
import { HandWeapon } from './WeaponView';

/** Where the player point sits on the body: this far up the spine from the hips (about the chest). */
const CHEST = 0.34;

export function TrainerAvatar() {
  const trainerId = useStore((s) => s.save.trainer?.id) ?? TRAINERS[0].id;
  const [body, setBody] = useState<TrainerBody | null>(null);
  useEffect(() => {
    let live = true, made: TrainerBody | null = null;
    void loadTrainerBody(trainerId).then((b) => {
      if (!live) { b.dispose(); return; }
      made = b; setBody(b); session.trainerBodyReady = true;
      if (import.meta.env.DEV) { const w = window as unknown as { pwTrainerBody?: TrainerBody; pwAvatar?: unknown }; w.pwTrainerBody = b; w.pwAvatar = st.current; }   // dev: inspect the swimmer and its animation state
    }).catch(() => { /* no model: first-person still plays */ });
    return () => { live = false; made?.dispose(); setBody(null); session.trainerBodyReady = false; };
  }, [trainerId]);

  const pose = useMemo(() => newPose(), []);
  const st = useRef({ t: 0, kick: 0, speed: 0, strafe: 0, rise: 0, yaw: 0, yawRate: 0, out: 0, koT: 0, armed: 0, primed: false });
  const swim = useMemo(() => newSwimBody(), []);
  const v = useMemo(() => ({ e: new THREE.Euler(0, 0, 0, 'YXZ'), up: new THREE.Vector3() }), []);

  useFrame((_, frameDt) => {
    if (!body) return;
    const root = body.root;
    // the arrival scene: this body is the diver — on deck, through the air, down to where the dive begins
    const arr = session.phase === 'arrival' ? session.arrival : null;
    if (arr) {
      const d = arr.frame.diver, dt = Math.min(0.05, frameDt), s = st.current;
      root.visible = true; s.t += dt; s.primed = false;
      if (!d.free) {
        standPose(pose, s.t, { seed: 0, wave: d.wave, proud: d.talk });
        if (d.talk > 0.5) pose.mood = 1;
        pose.gear = 1; pose.maskDown = d.mask; pose.regulator = d.regulator;
        v.e.set(0, d.yaw, 0); root.quaternion.setFromEuler(v.e);
        root.position.set(d.x, d.y + body.hipsHeight, d.z);
      } else {
        if (d.swim > 0 || d.air <= 0) { s.kick += kickRate(d.swim) * dt; swimPose(pose, { t: s.t, kick: s.kick, speed: d.swim, strafe: 0, rise: 0, yawRate: 0, throwT: 9, hurtT: 9, orderT: 9, out: 0 }, swim); }
        else divePose(pose, d.air);
        v.e.set(-d.tilt, d.yaw, 0); root.quaternion.setFromEuler(v.e);
        v.up.set(0, 1, 0).applyQuaternion(root.quaternion);
        root.position.set(d.x - v.up.x * CHEST, d.y - v.up.y * CHEST, d.z - v.up.z * CHEST);
      }
      body.apply(pose, dt);
      return;
    }
    const show = session.viewMode === 'third' && useStore.getState().screen === 'play' && session.aimNear - GAME.THIRD.NEAR > 1.15;
    root.visible = show;
    if (!show) { st.current.primed = false; return; }
    const dt = Math.min(0.05, frameDt), p = session.player, s = st.current;
    const paused = session.phase === 'paused';
    if (!paused) s.t += dt;
    // the swimmer's motion in their own frame, eased so the body never twitches
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), k = 1 - Math.exp(-dt * 7);
    if (!s.primed) { s.yaw = p.yaw; s.speed = 0; s.strafe = 0; s.rise = 0; s.yawRate = 0; s.primed = true; }
    s.speed += (p.speed / GAME.SWIM_SPEED - s.speed) * k;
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
    swimPose(pose, { t: s.t, kick: s.kick, speed: s.speed, strafe: Math.max(-1, Math.min(1, s.strafe)), rise: Math.max(-1, Math.min(1, s.rise)), yawRate: s.yawRate, throwT: f.throwT, hurtT: f.hurtT, orderT: f.orderT, hurtSide: f.hurtSide, armed: s.armed, out: s.out, koT: s.koT }, swim);
    // the body follows the look direction: fully when stretched out, a little when hanging upright
    const go = Math.min(1, s.speed / 0.75);
    v.e.set(-swim.tilt + p.pitch * (0.3 + 0.7 * go) * (1 - s.out), p.yaw + swim.turn, swim.roll);
    root.quaternion.setFromEuler(v.e);
    v.up.set(0, 1, 0).applyQuaternion(root.quaternion);
    // a blow knocks the body back and aside for a moment; a faint lets it sink a little (the player point stays put)
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    root.position.set(
      p.x - v.up.x * CHEST - fx * swim.pushBack + rx * swim.pushSide,
      p.y - v.up.y * CHEST - 0.12 - swim.sink,
      p.z - v.up.z * CHEST - fz * swim.pushBack + rz * swim.pushSide,
    );
    body.apply(pose, paused ? 0 : dt);
  });

  // the weapon in hand shows with the swimmer, in a dive (not in the arrival scene, where the hands are free)
  const weaponShown = () => !!body && body.root.visible && session.phase !== 'arrival';
  return body ? <><primitive object={body.root} /><HandWeapon hand={body.hand} shown={weaponShown} /></> : null;
}
