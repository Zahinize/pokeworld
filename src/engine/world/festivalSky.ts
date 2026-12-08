/**
 * The Reef Festival's sky (src/data/season.ts): the menu reef's pinned moon (`festivalSky`) and every dive's snowfall (`festivalSnow`).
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
/** Weather-band periods (s) and thresholds for `festivalSnow`: two slow sines make bands that come and go a few
 *  times per day cycle; the threshold the band must clear drops with the dark, so it snows about a third of the
 *  day and most of the evening and night, and the night's falls are the heavy ones. */
const SNOW = { PERIOD_A: 170, PERIOD_B: 61, THRESHOLD_DAY: 0.62, THRESHOLD_DROP: 0.4, RAMP: 0.18, DAY_CAP: 0.55 } as const;

/** How hard it snows `t` seconds into a festival dive, 0..1 — pure (sim-testable), `phase` from the level seed. */
export function festivalSnow(t: number, nightness: number, phase: number): number {
  const w = 0.5 + 0.3 * Math.sin((t * Math.PI * 2) / SNOW.PERIOD_A + phase) + 0.2 * Math.sin((t * Math.PI * 2) / SNOW.PERIOD_B + phase * 2.3);
  const n = Math.max(0, Math.min(1, nightness));
  const th = SNOW.THRESHOLD_DAY - SNOW.THRESHOLD_DROP * n;
  const k = Math.max(0, Math.min(1, (w - th) / SNOW.RAMP));
  return k * k * (3 - 2 * k) * (SNOW.DAY_CAP + (1 - SNOW.DAY_CAP) * n);
}

