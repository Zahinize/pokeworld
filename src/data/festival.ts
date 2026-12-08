/**
 * Reef Festival tuning beyond the landing page (src/data/season.ts gates it all; src/data/demo.ts FESTIVE
 * holds the menu reef's own night). The ice floes and the sky's raids on them run in real dives while the season lasts.
 */
export const FESTIVAL = {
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
    /** A free-roaming crew member within REACH_M of a floe hauls out about once per CALL_PERIOD_S (often: the slabs are
     *  the festival's stage, so somebody is nearly always up on them)… */
    REACH_M: 60,
    CALL_PERIOD_S: 40,
    /** …climbs for at most CLIMB_MAX_S beyond the swim there, and rests for REST_S before slipping back in. */
    CLIMB_MAX_S: 25,
    REST_S: [25, 50] as [number, number],
  },
  /** Sky raids on the slabs: a diving flock member within RANGE_M of a sitter goes for IT instead of the shallows
   *  (CHANCE of its dives), harries it from HOVER_M above the deck for HOLD_S, striking every STRIKE_GAP_S for
   *  STRIKE_FRAC of its max HP. The sitter — and every other sitter within JOIN_M on the slab — FIGHTS BACK WITH ITS
   *  MOVES from the deck for FIGHT_S after each strike (the raider's SkyCombat stand-in is its target); a sitter with no
   *  damage move bites instead (BITE_CHANCE for BITE_FRAC of the bird's HP). The bird breaks off under FLEE_HP. */
  RAID: {
    CHANCE: 0.5,
    /** At least this long between raids: one fight on the ice at a time, not a siege. */
    GAP_S: 25,
    RANGE_M: 90,
    HOVER_M: 1.3,
    HOLD_S: [4, 7] as [number, number],
    STRIKE_GAP_S: 1.2,
    STRIKE_FRAC: 0.07,
    JOIN_M: 10,
    FIGHT_S: 6,
    BITE_CHANCE: 0.6,
    BITE_FRAC: 0.12,
    FLEE_HP: 0.35,
    /** A toast about the fight when the trainer is near the surface and within this of the slab, at most once per TOAST_GAP_S. */
    TOAST_R: 90,
    TOAST_GAP_S: 45,
  },
} as const;
