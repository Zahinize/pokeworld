/**
 * Applies a TrainerStyle (src/data/trainerStyles.ts) to a loaded base model: hair, brow and skin through the toon
 * materials' own colour factors; the iris and the garments by re-toning their textures on a canvas, which keeps
 * every painted fold, rib and seam of the original garment and changes only its colours.
 */
import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import type { TrainerStyle } from '@/data/trainerStyles';

type ToonLike = THREE.Material & { color?: THREE.Color; shadeColorFactor?: THREE.Color; map?: THREE.Texture | null; shadeMultiplyTexture?: THREE.Texture | null };
type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/** A pixel's new colour from its old one (0–255 each); x and y run 0–1 across the texture. Returns alpha too. */
type PixelOp = (r: number, g: number, b: number, a: number, x: number, y: number, out: Uint8ClampedArray, i: number) => void;

/** Builds the pixel rule once it can see the texture's own pixels (to measure a garment's typical luminance). */
type OpMaker = (d: Uint8ClampedArray) => PixelOp;

function retexture(src: THREE.Texture, make: OpMaker): THREE.CanvasTexture {
  const img = src.image as ImageBitmap | HTMLImageElement | HTMLCanvasElement;
  const w = img.width, h = img.height;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c = cv.getContext('2d', { willReadFrequently: true })!;
  c.drawImage(img, 0, 0);
  const id = c.getImageData(0, 0, w, h), d = id.data;
  const op = make(d);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) op(d[i], d[i + 1], d[i + 2], d[i + 3], x / w, y / h, d, i);
  c.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.flipY = src.flipY; t.colorSpace = src.colorSpace; t.wrapS = src.wrapS; t.wrapT = src.wrapT;
  t.minFilter = src.minFilter; t.magFilter = src.magFilter; t.anisotropy = src.anisotropy; t.name = src.name;
  return t;
}

const lum = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const sat = (r: number, g: number, b: number) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; };

/** The mean luminance of the pixels `pick` accepts (every 16th pixel is enough). */
function meanLum(d: Uint8ClampedArray, pick: (r: number, g: number, b: number, a: number) => boolean): number {
  let sum = 0, n = 0;
  for (let i = 0; i < d.length; i += 64) if (pick(d[i], d[i + 1], d[i + 2], d[i + 3])) { sum += lum(d[i], d[i + 1], d[i + 2]); n++; }
  return n ? Math.max(0.02, sum / n) : 0.2;
}

/** One cloth colour in place of a dark garment's: the garment's own light and dark (its folds) scale the new colour
 *  around `ref`, the garment's typical luminance; its brightest details (buttons, a buckle) go toward white. */
function tone(target: RGB, ref: number): PixelOp {
  return (r, g, b, _a, _x, _y, out, i) => {
    const f = Math.min(2.6, Math.max(0.38, lum(r, g, b) / ref));
    const lift = f > 1.25 ? Math.min(0.75, (f - 1.25) * 0.55) : 0;
    const k = Math.min(f, 1.25);
    out[i] = target[0] * k + (255 - target[0] * k) * lift;
    out[i + 1] = target[1] * k + (255 - target[1] * k) * lift;
    out[i + 2] = target[2] * k + (255 - target[2] * k) * lift;
  };
}

function hsl(r: number, g: number, b: number): RGB {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d === 0) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function fromHsl(h: number, s: number, l: number, out: Uint8ClampedArray, i: number) {
  const c = (1 - Math.abs(2 * l - 1)) * s, hp = (((h % 360) + 360) % 360) / 60, x = c * (1 - Math.abs((hp % 2) - 1)), m = l - c / 2;
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  out[i] = (r + m) * 255; out[i + 1] = (g + m) * 255; out[i + 2] = (b + m) * 255;
}

export function applyTrainerStyle(vrm: VRM, style: TrainerStyle): THREE.Texture[] {
  const made: THREE.Texture[] = [];
  const mats = new Set<ToonLike>();
  vrm.scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) for (const x of Array.isArray(m) ? m : [m]) mats.add(x as ToonLike); });
  const named = (part: string) => [...mats].filter((m) => m.name.includes(part));
  /** Swap a texture for a re-toned copy on every material that carries it (the outline twins included). */
  const swap = (part: string, op: OpMaker) => {
    const done = new Map<THREE.Texture, THREE.Texture>();
    for (const m of named(part)) {
      for (const key of ['map', 'shadeMultiplyTexture'] as const) {
        const t = m[key]; if (!t) continue;
        let n = done.get(t); if (!n) { n = retexture(t, op); done.set(t, n); made.push(n); }
        m[key] = n;
      }
      m.needsUpdate = true;
    }
  };
  const tint = (part: string, color: string, shade: string) => { for (const m of named(part)) { m.color?.set(color); m.shadeColorFactor?.set(shade); } };

  tint('HAIR', style.hair.color, style.hair.shade);
  for (const part of ['FaceBrow', 'FaceEyelash', 'FaceEyeline']) tint(part, style.brow, style.brow);
  if (style.skin) tint('SKIN', style.skin.color, style.skin.shade);

  swap('EyeIris', () => (r, g, b, a, _x, _y, out, i) => {
    if (a === 0) return;
    const [, s, l] = hsl(r, g, b);
    fromHsl(style.iris.hue, Math.min(1, s * style.iris.sat), Math.min(1, l * style.iris.light), out, i);
  });

  // the top: the dark, greyish knit takes the vest colour; the bright shirt runs from its shadow tint to its light
  const sh = rgb(style.top.shirtShade), lt = rgb(style.top.shirt);
  const isKnit = (r: number, g: number, b: number) => lum(r, g, b) < 0.3 && sat(r, g, b) < 0.62;
  swap('Tops', (d) => {
    const knit = tone(rgb(style.top.knit), meanLum(d, isKnit) * 1.12);
    return (r, g, b, a, x, y, out, i) => {
      if (isKnit(r, g, b)) { knit(r, g, b, a, x, y, out, i); return; }
      const t = Math.min(1, Math.max(0, (lum(r, g, b) - 0.22) / 0.6)), e = t * t * (3 - 2 * t);
      out[i] = sh[0] + (lt[0] - sh[0]) * e; out[i + 1] = sh[1] + (lt[1] - sh[1]) * e; out[i + 2] = sh[2] + (lt[2] - sh[2]) * e;
    };
  });

  const opaque = (_r: number, _g: number, _b: number, a: number) => a > 128;
  const neck = style.neck;
  if (neck) swap('AccessoryNeck', (d) => tone(rgb(neck), meanLum(d, opaque) * 1.1));
  else vrm.scene.traverse((o) => { const m = (o as THREE.Mesh).material as ToonLike | ToonLike[] | undefined; if (m && (Array.isArray(m) ? m : [m]).some((x) => x.name.includes('AccessoryNeck'))) o.visible = false; });

  const B = style.bottoms, cuff = B.cuff ? rgb(B.cuff) : null;
  swap('Bottoms', (d) => {
    const cloth = tone(rgb(B.color), meanLum(d, (r, g, b, a) => a > 128 && lum(r, g, b) > 0.03 && lum(r, g, b) < 0.5) * 1.15);
    return (r, g, b, a, x, y, out, i) => {
      if (B.cutBelow !== undefined && y > B.cutBelow) { out[i + 3] = 0; return; }
      if (cuff && B.cutBelow !== undefined && y > B.cutBelow - 0.035) { out[i] = cuff[0]; out[i + 1] = cuff[1]; out[i + 2] = cuff[2]; return; }
      cloth(r, g, b, a, x, y, out, i);
    };
  });
  swap('Shoes', (d) => tone(rgb(style.shoes), meanLum(d, opaque) * 1.1));
  return made;
}
