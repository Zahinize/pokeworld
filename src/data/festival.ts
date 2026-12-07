/**
 * Reef Festival tuning beyond the landing page (src/data/season.ts gates it all; src/data/demo.ts FESTIVE
 * holds the menu reef's own night). Blizzards and ice floes run in real dives while the season lasts.
 */
export const FESTIVAL = {
  /** Harsh blizzards whenever it snows hard, day, evening or night — in real dives only: the landing page keeps its
   *  serene night so the live reef shows (USER RULING 2026-12-07). Gusts come and go every GUST_PERIOD_S, only while
   *  the snow band clears SNOW_MIN, and rise over RAMP of the gust wave past THRESHOLD. A blizzard thickens the
   *  snowfall itself (SNOW_BOOST of its strength). The wind veers slowly (VEER_RAD_S) so each blizzard blows from a new quarter. */
  BLIZZARD: {
    GUST_PERIOD_S: 48,
    SNOW_MIN: 0.3,
    /** …and blows at full strength once the band reaches this (daytime bands peak at 0.55, see festivalSnow). */
    SNOW_FULL: 0.5,
    THRESHOLD: 0.55,
    RAMP: 0.3,
    VEER_RAD_S: 0.012,
    /** Wind speed at full blizzard (m/s) — what the sky flock is carried by, downwind of its usual flight. */
    WIND_MS: 9,
    /** The sky slides downwind no further than this (the flock's 5.5–7 m/s could never beat the wind back, and past
     *  the 280 m horizon ring it would despawn) and eases back onto its usual flight at RETURN_RATE/s once the wind drops. */
    MAX_DRIFT_M: 45,
    RETURN_RATE: 0.08,
    SNOW_BOOST: 0.6,
    /** HP the wind strips off a flying sky Pokémon per second at full blizzard, as a share of its max HP… */
    CHIP_PER_S: 0.015,
    /** …never below this share: a blizzard weakens a bird for the trainer's balls, it never kills one. */
    HP_FLOOR: 0.25,
    /** Whiteout: air fog thickens by up to this factor, the sky and far sea wash toward snow-grey. */
    FOG_MULT: 5,
    /** The HUD calls it a blizzard from here. */
    HUD_MIN: 0.3,
  },
  /** Two large slabs of sea ice on the swell for the ice crew to haul out on together — one scene, not five. */
  FLOE: {
    COUNT: 2,
    RADIUS: [6.5, 9] as [number, number],
    /** Placed this far from a crew member's spawn (or the start when no crew lives on the level). */
    OFFSET_M: [10, 24] as [number, number],
    MIN_GAP_M: 22,
    /** Deck height above the waterline a sitter's belly rests on (FloeLayer draws the slab to match)… */
    DECK: 0.45,
    /** …and the slab's thickness below the deck. A slab is SOLID (floeSolid): wild Pokémon, companions, paddling sky
     *  Pokémon and the trainer go round it or under it, never through — like any block of ice (USER RULING 2026-12-07). */
    THICK: 0.7,
    /** How many rest on one floe at once. */
    SEATS: 8,
    /** Sitters spread over this share of the slab's radius. */
    SPREAD: 0.7,
    /** A sitter worn down to this share of its HP slips back into the water (a sky raid, see RAID). */
    LEAVE_HP: 0.4,
    /** A free-roaming crew member within REACH_M of a floe hauls out about once per CALL_PERIOD_S… */
    REACH_M: 45,
    CALL_PERIOD_S: 110,
    /** …climbs for at most CLIMB_MAX_S beyond the swim there, and rests for REST_S before slipping back in. */
    CLIMB_MAX_S: 25,
    REST_S: [14, 32] as [number, number],
  },
  /** Sky raids on the slabs: a diving flock member within RANGE_M of a sitter goes for IT instead of the shallows
   *  (CHANCE of its dives), harries it from HOVER_M above the deck for HOLD_S, striking every STRIKE_GAP_S for
   *  STRIKE_FRAC of its max HP; the sitter bites back on BITE_CHANCE of the strikes for BITE_FRAC of the bird's.
   *  The bird breaks off when its own HP falls under FLEE_HP. A fight the trainer can watch from the water. */
  RAID: {
    CHANCE: 0.5,
    /** At least this long between raids: one fight on the ice at a time, not a siege. */
    GAP_S: 25,
    RANGE_M: 90,
    HOVER_M: 1.3,
    HOLD_S: [4, 7] as [number, number],
    STRIKE_GAP_S: 1.2,
    STRIKE_FRAC: 0.07,
    BITE_CHANCE: 0.6,
    BITE_FRAC: 0.12,
    FLEE_HP: 0.35,
    /** A toast about the fight when the trainer is near the surface and within this of the slab, at most once per TOAST_GAP_S. */
    TOAST_R: 90,
    TOAST_GAP_S: 45,
  },
  /** Thick ice stored on the slabs: builds through a blizzard (full in BUILD_S at full strength), melts only in
   *  sunshine (sun elevation over MELT_SUN and no blizzard blowing), gone after MELT_S of it — the same day, or the
   *  day after. Drawn CAP_H tall at full thickness; sitters ride on top. */
  ICE: {
    BUILD_S: 50,
    MELT_S: 240,
    MELT_SUN: 0.15,
    CAP_H: 0.6,
  },
} as const;
