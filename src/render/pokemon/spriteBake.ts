/**
 * Pure (DOM-free) GIF → palette-indexed spritesheet baker. Runs in a Worker or on the main thread.
 *
 * Every GIF frame is composited (honouring disposal) at native resolution into one sheet, exactly as
 * the old canvas baker did — but instead of 4 bytes of RGBA per texel the sheet stores a palette INDEX
 * (1 byte, or 2 when a sheet holds more than 256 colours) and a small colour table beside it. GIFs are
 * palette art, so the image is pixel-identical and the texture is 4× (or 2×) smaller; the shader
 * resolves the colour and does the bilinear blend itself (see SHEET_GLSL in sprites.ts).
 */
import { parseGIF, decompressFrames } from 'gifuct-js';

/**
 * Every GIF frame is baked at native resolution: Showdown sprites animate at 33 fps and are
 * pixel art, so dropping frames makes them stutter and downscaling makes them soft. The only
 * reason to ever sample frames is a sheet that would exceed a mobile GPU's texture limit.
 */
export const MAX_SHEET_EDGE = 4096;
/** The colour table is a 256-wide RGBA strip; sheets with more colours take more rows. */
export const LUT_W = 256;

export interface BakedSheet {
  /** Palette indices, row-major, BOTTOM row first (GL order, so the texture needs no flip) — `channels` bytes per texel (lo, then hi). */
  index: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  channels: 1 | 2;
  /** RGBA colour table, LUT_W × lutRows; index 0 is the transparent texel. */
  lut: Uint8Array<ArrayBuffer>;
  lutRows: number;
  colors: number;
  cols: number;
  rows: number;
  frames: number;
  /** Seconds per frame. */
  frameTime: number;
  /** width / height of a single frame. */
  aspect: number;
  /** Fraction of the first frame that is non-transparent (for hit feel). */
  fill: number;
}

/** Composite every GIF frame (honouring disposal) into one native-resolution, palette-indexed sheet. */
export function bakeIndexed(buf: ArrayBuffer): BakedSheet {
  const gif = parseGIF(buf);
  const all = decompressFrames(gif, true);
  if (!all.length) throw new Error('no frames');
  const W = gif.lsd.width, H = gif.lsd.height;
  const fits = (k: number) => { const c = Math.ceil(Math.sqrt(k)); return c * W <= MAX_SHEET_EDGE && Math.ceil(k / c) * H <= MAX_SHEET_EDGE; };
  let n = all.length;
  while (n > 1 && !fits(n)) n--;
  const pick = n === all.length ? null : new Set(Array.from({ length: n }, (_, i) => Math.floor((i / n) * all.length)));
  const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
  const SW = cols * W, SH = rows * H;
  // the working frame holds a palette index per pixel (0 = transparent), like the old canvas held RGBA
  const work = new Uint16Array(W * H);
  const sheet = new Uint16Array(SW * SH);
  const palette = new Map<number, number>();   // packed 0xRRGGBB → index (1-based; 0 is transparent)
  const lutRGB: number[] = [0];
  let prevDisposal = 0, prevDims: { left: number; top: number; width: number; height: number } | null = null;
  let totalDelay = 0, fill = 0, baked = 0;
  for (let i = 0; i < all.length; i++) {
    const f = all[i];
    if (prevDisposal === 2 && prevDims) {
      for (let y = 0; y < prevDims.height; y++) work.fill(0, (prevDims.top + y) * W + prevDims.left, (prevDims.top + y) * W + prevDims.left + prevDims.width);
    }
    const d = f.dims, p = f.patch;
    for (let y = 0; y < d.height; y++) {
      const sy = d.top + y; if (sy < 0 || sy >= H) continue;
      for (let x = 0; x < d.width; x++) {
        const sx = d.left + x; if (sx < 0 || sx >= W) continue;
        const s = (y * d.width + x) * 4;
        if (p[s + 3] === 0) continue;   // GIF transparency: the pixel below shows through
        const rgb = (p[s] << 16) | (p[s + 1] << 8) | p[s + 2];
        let idx = palette.get(rgb);
        if (idx === undefined) { idx = lutRGB.length; lutRGB.push(rgb); palette.set(rgb, idx); }
        work[sy * W + sx] = idx;
      }
    }
    totalDelay += f.delay || 80;
    if (!pick || pick.has(i)) {
      const ox = (baked % cols) * W, oy = Math.floor(baked / cols) * H;
      for (let y = 0; y < H; y++) sheet.set(work.subarray(y * W, y * W + W), (SH - 1 - (oy + y)) * SW + ox);
      if (baked === 0) { let k = 0; for (let j = 0; j < work.length; j++) if (work[j]) k++; fill = k / (W * H); }
      baked++;
    }
    prevDisposal = f.disposalType; prevDims = d;
  }
  const colors = lutRGB.length;
  const channels: 1 | 2 = colors <= 256 ? 1 : 2;
  const index = new Uint8Array(SW * SH * channels);
  if (channels === 1) for (let i = 0; i < sheet.length; i++) index[i] = sheet[i];
  else for (let i = 0; i < sheet.length; i++) { index[i * 2] = sheet[i] & 255; index[i * 2 + 1] = sheet[i] >> 8; }
  const lutRows = Math.max(1, Math.ceil(colors / LUT_W));
  const lut = new Uint8Array(LUT_W * lutRows * 4);
  for (let i = 1; i < colors; i++) { const c = lutRGB[i]; lut[i * 4] = c >> 16; lut[i * 4 + 1] = (c >> 8) & 255; lut[i * 4 + 2] = c & 255; lut[i * 4 + 3] = 255; }
  // Whole-clip duration over the frames we show: identical to native playback when nothing is sampled.
  return { index, width: SW, height: SH, channels, lut, lutRows, colors, cols, rows, frames: n, frameTime: Math.max(0.03, totalDelay / n / 1000), aspect: W / H, fill };
}
