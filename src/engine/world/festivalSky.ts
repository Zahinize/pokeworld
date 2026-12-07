/**
 * The Reef Festival's night sky (menu reef only, src/data/season.ts). `lightingAt` puts the moon opposite the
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
