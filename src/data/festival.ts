/**
 * Reef Festival tuning beyond the landing page (src/data/season.ts gates it all; src/data/demo.ts FESTIVE
 * holds the menu reef's own night). Blizzards and ice floes run in real dives while the season lasts.
 */
export const FESTIVAL = {
  /** Harsh blizzards during DAYTIME and EVENING snow (never deep night, never the menu reef): gusts come and go
   *  every GUST_PERIOD_S, only while the snow band clears SNOW_MIN and the dark stays under NIGHT_MAX, and
   *  rise over RAMP of the gust wave. A blizzard thickens the snowfall itself (SNOW_BOOST of its strength). The wind veers slowly (VEER_RAD_S) so each blizzard blows from a new quarter. */
  BLIZZARD: {
    GUST_PERIOD_S: 48,
    SNOW_MIN: 0.3,
    /** …and blows at full strength once the band reaches this (daytime bands peak at 0.55, see festivalSnow). */
    SNOW_FULL: 0.5,
    NIGHT_MAX: 0.6,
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
  /** Ice floes on the swell for the ice crew to haul out on. */
  FLOE: {
    COUNT: 5,
    RADIUS: [2.6, 4.2] as [number, number],
    /** Placed this far from a crew member's spawn (or the start when no crew lives on the level). */
    OFFSET_M: [8, 20] as [number, number],
    MIN_GAP_M: 9,
    /** Deck height above the waterline a sitter's belly rests on (FloeLayer draws the slab to match). */
    DECK: 0.45,
    /** How many rest on one floe at once. */
    SEATS: 3,
    /** A free-roaming crew member within REACH_M of a floe hauls out about once per CALL_PERIOD_S… */
    REACH_M: 45,
    CALL_PERIOD_S: 110,
    /** …climbs for at most CLIMB_MAX_S, and rests for REST_S before slipping back in. */
    CLIMB_MAX_S: 25,
    REST_S: [14, 32] as [number, number],
  },
} as const;
