/**
 * The Reef Festival's sky (src/data/season.ts): the menu reef's pinned moon (`festivalSky`) and every dive's occasional snow flurry (`festivalSnow`).
 * The menu reef's night: `lightingAt` puts the moon opposite the
 * sun and 40–55° high after dusk — abeam of the opening shot and above its frame — so the festival pins it low
 * over the horizon ahead-right of the camera, where the island sits, and cools the horizon and the far sea
 * toward ice. A post-process of the LightingState, so lighting.ts's palettes stay the reef's own.
 */
import * as THREE from 'three';
import { DEMO } from '@/data/demo';
import type { LightingState } from './lighting';

const ICE_HORIZON = new THREE.Color(DEMO.FESTIVE.HORIZON);
const ICE_SEA = new THREE.Color(DEMO.FESTIVE.SEA_FAR);

/** Dress `L` in place for a camera looking along `yaw` (the player's yaw convention: see heroPose/demoPose). */
export function festivalSky(L: LightingState, yaw: number): LightingState {
  const a = yaw - DEMO.FESTIVE.MOON_YAW_OFF; // positive yaw turns left (forward = (-sin, 0, -cos)), so the moon sits right of centre
  const e = DEMO.FESTIVE.MOON_ELEV;
  const flat = Math.sqrt(Math.max(0, 1 - e * e));
  // the player's forward vector is (-sin yaw, 0, -cos yaw) — see PlayerController.forward()
  L.moonDir.set(-Math.sin(a) * flat, e, -Math.cos(a) * flat).normalize();
  L.skyHorizon.lerp(ICE_HORIZON, 0.6);
  L.seaFar.lerp(ICE_SEA, 0.5);
  // a moonlit night under a snow-bright sky: a little more light than the reef's own midnight
  L.ambient = Math.max(L.ambient, DEMO.FESTIVE.AMBIENT_MIN);
  L.sunIntensity *= DEMO.FESTIVE.MOON_LIGHT;
  return L;
}

/* ---- snowfall over a real dive ---- */
/** Flurries (USER RULING 2026-12-08: the earlier weather bands — a third of the day, most of the night — cost the trainer
 *  visibility on the surface and in the reef; snow is now an OCCASIONAL event): one flurry per PERIOD_S window, placed
 *  at random inside it (never in the window's first LEAD_S), DUR_S long with RAMP_S edges, light by day and only a
 *  little heavier at night — about two flurries per day cycle, a few per play session, snowing under a sixth of the time. */
const FLURRY = { PERIOD_S: 360, LEAD_S: 60, DUR_S: [40, 70], RAMP_S: 8, DAY_CAP: 0.5, NIGHT_CAP: 0.7 } as const;

const hash01 = (c: number, phase: number, k: number) => { const x = Math.sin(c * 127.1 + phase * 311.7 + k * 74.7) * 43758.5453; return x - Math.floor(x); };
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** How hard it snows `t` seconds into a festival dive, 0..1 — pure (sim-testable), `phase` from the level seed. */
export function festivalSnow(t: number, nightness: number, phase: number): number {
  const F = FLURRY;
  const c = Math.floor(t / F.PERIOD_S);
  const dur = F.DUR_S[0] + hash01(c, phase, 1) * (F.DUR_S[1] - F.DUR_S[0]);
  const start = c * F.PERIOD_S + F.LEAD_S + hash01(c, phase, 2) * (F.PERIOD_S - F.LEAD_S - dur);
  const x = t - start;
  if (x < 0 || x > dur) return 0;
  const k = clamp01(Math.min(x, dur - x) / F.RAMP_S);
  return k * k * (3 - 2 * k) * (F.DAY_CAP + (F.NIGHT_CAP - F.DAY_CAP) * clamp01(nightness));
}
