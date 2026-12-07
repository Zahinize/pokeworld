/**
 * Attract mode (the living menu background): the real reef engine runs a slow cinematic
 * loop behind the home screens — schools, feeding, guardians, the surface and the sky —
 * selling the game the way a trailer would, except it's live. The reef is PEACEFUL towards the camera
 * (Ecosystem.peaceful / SkyLife.peaceful, USER RULING 2026-11-22): predators hunt fish and guardians
 * stand off, but nothing turns on the trainer when they drift close — the menu must not read as a game
 * that only bites.
 */
import type { LevelConfig } from './levels/types';
import { LEVEL_1 } from './levels/level1';

export const DEMO = {
  CRUISE: 0.4,         // m/s the camera drifts at — museum-slow, nobody gets seasick
  MIN_LOOP_S: 90,      // one lap never rushes…
  MAX_LOOP_S: 1200,    // …and big reefs may take their time (clamp is a safety net only)
  TIME_OF_DAY: 0.745,  // golden evening at boot: the wordmark reads against a warm, darker sea (landing page, 2026-12-07)
  /** The opening shot behind the landing page: before the lap begins, the camera glides just above the
   *  waves for HERO_S seconds, circling the reef's shallowest school (seen through the water below) on
   *  an arc of HERO_ARC radians while pushing in from HERO_R to HERO_R_END. It faces across the setting
   *  sun (HERO_AZIMUTH = SUN_AZIMUTH in lighting.ts), which keeps the warm sky behind the wordmark and the
   *  horizon island on the right, and holds the school left of centre (HERO_OFF radians of yaw) where the
   *  page's text sits. The last HERO_BLEND_S seconds ease — a dive — into the lap's first pose. */
  HERO_S: 48,
  HERO_BLEND_S: 7,
  HERO_R: 14,
  HERO_R_END: 12,
  HERO_ARC: 0.5,
  HERO_OFF: -0.25,
  HERO_AZIMUTH: Math.PI * 0.35,
  DAY_DRIFT: 0.25,     // the day advances at quarter speed while the menu idles
  SURFACE_Y: 1.7,      // eye height while gliding along the waves
  /** Menu drama: predators' rest between hunts ticks down this much faster than in a
   *  real dive, so chases, scattering schools and guardian stand-offs are a constant
   *  sight. Predators near the camera are hungrier still, putting the action where the
   *  viewer is looking. Reinforcements keep the reef populated however hard they hunt. */
  HUNT_HASTE: 3,
  HUNT_HASTE_NEAR: 8,
  HUNT_NEAR_R: 60,
} as const;

/**
 * The menu reef is a SHOWCASE, not a mission: level 1's sunlit shallows packed with
 * roughly triple the population — five schools, drifter pods, curious explorers,
 * bottom dwellers, defensive fish, a full hunting pack of predators and extra ambient
 * life — so there are Pokémon in view wherever the camera happens to be looking.
 */
export const DEMO_LEVEL: LevelConfig = {
  ...LEVEL_1,
  spawn: {
    schools: 5,
    passiveGroups: 3,
    curious: 6,
    predators: 7,
    bottom: 5,
    defensive: 3,
    ambient: { schools: 3, drifters: 3, giants: 2, legendaryChance: 0.1 },
  },
  mission: {
    schoolGroups: Array.from({ length: 5 }, () => ({ members: 6, guardian: true })),
    passiveGroups: Array.from({ length: 3 }, () => ({ members: 5, guardian: true })),
    curious: 6,
    bottom: 5,
    defensive: 3,
  },
};
