/**
 * How each of PokeWorld's trainers is styled on its base model (2026-12-21). The bases are VRoid's CC0 sample
 * avatars; a style gives a trainer its own identity on top: hair, brow, eye and skin colours, and an original
 * outfit made by re-toning the base's garments (src/render/player/trainerStyle.ts applies it at load).
 * Colours are sRGB hex; hues are degrees.
 */
export interface TrainerStyle {
  /** Height multiplier on the base model (the bases differ in height; friends should stand eye to eye). */
  scale: number;
  /** The lit and the shaded hair colour. */
  hair: { color: string; shade: string };
  brow: string;
  /** The iris, re-hued: hue in degrees, saturation and lightness multipliers. */
  iris: { hue: number; sat: number; light: number };
  /** A skin tone other than the base's (multiplied over the skin textures), or null to keep it. */
  skin: { color: string; shade: string } | null;
  /** The top: the knit layer's colour, and the shirt under it from shadow to light. */
  top: { knit: string; shirtShade: string; shirt: string };
  /** The tie or bow at the collar re-toned, or null to take it off. */
  neck: string | null;
  /** Trousers or skirt. `cutBelow` (0–1 down the garment) trims the legs there into shorts, with a `cuff` band. */
  bottoms: { color: string; cutBelow?: number; cuff?: string };
  shoes: string;
  /** Dive gear: the mask's frame and strap, the fins, the tank. */
  gear: { frame: string; strap: string; fins: string; tank: string };
}

export const TRAINER_STYLES: Record<string, TrainerStyle> = {
  // Kai: sun-bleached hair, sea-green eyes; a coral knit vest over a white tee, slate shorts, coral trainers
  kai: {
    scale: 0.875,
    hair: { color: '#f4d58c', shade: '#b8813f' }, brow: '#7a5330',
    iris: { hue: 158, sat: 1.05, light: 1.05 }, skin: null,
    top: { knit: '#ee5a3c', shirtShade: '#9fd3d6', shirt: '#ffffff' },
    neck: null,
    bottoms: { color: '#3d5563', cutBelow: 0.54, cuff: '#e9eef2' },
    shoes: '#ee5a3c',
    gear: { frame: '#19b5a5', strap: '#19b5a5', fins: '#ffd23f', tank: '#c9d1dc' },
  },
  // Marin: long teal hair, violet eyes; a violet vest, a mint bow, a deep-sea pleated skirt, white shoes
  marin: {
    scale: 1,
    hair: { color: '#39a3b3', shade: '#17505f' }, brow: '#1c5563',
    iris: { hue: 268, sat: 1.1, light: 1.08 }, skin: null,
    top: { knit: '#7c5cd6', shirtShade: '#c3b6ee', shirt: '#ffffff' },
    neck: '#7fe3c6',
    bottoms: { color: '#235a70' },
    shoes: '#f2f0fa',
    gear: { frame: '#f6f3ff', strap: '#ff7eb6', fins: '#7fe3c6', tank: '#d7d2e8' },
  },
  // Juno: a chestnut bob, amber eyes, sun-browned skin; a mustard vest, a navy skirt, amber shoes
  juno: {
    scale: 0.985,
    hair: { color: '#8a5a3c', shade: '#3f2418' }, brow: '#4a2c1c',
    iris: { hue: 36, sat: 1.15, light: 1.1 }, skin: { color: '#d9a67e', shade: '#b97a5c' },
    top: { knit: '#f0a52a', shirtShade: '#b9c6e6', shirt: '#ffffff' },
    neck: '#27407a',
    bottoms: { color: '#27407a' },
    shoes: '#f0a52a',
    gear: { frame: '#27407a', strap: '#f0a52a', fins: '#ff7a1a', tank: '#b9c3cf' },
  },
};
