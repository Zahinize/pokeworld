#!/usr/bin/env node
/**
 * loopRemap — a drawn clip cut from a Showdown LOOP by re-timing it (2026-12-19, Gyarados's serpent surge).
 *
 * The Showdown GIF already animates the whole body (Gyarados's loop is a full serpentine wave); a behaviour clip can be
 * that same loop played with a speed profile — a slow coil, a fast surge, an ease-out — so every frame IS a drawn frame
 * and the clip starts and ends exactly on frame 0, where the game's loop resumes (PokemonLayer aligns clips to the loop).
 *
 *   node scripts/loopRemap.mjs spec.json [shiny]
 *
 *   spec = { "src": "public/sprites/pokemon/130.gif", "out": "public/sprites/pokemon/idle/130.gif", "delay": 3,
 *            "segments": [ { "seconds": 0.45, "speed": 0.5 }, { "seconds": 1.05, "speed": 2.6 },
 *                          { "seconds": 0.45, "speed": [2.6, 1] } ],     // a [from, to] speed eases linearly
 *            "cycles": 2,                                                 // whole loops the clip covers (default: nearest)
 *            "variants": { "shiny": { "src": "...", "out": "...", "frame": 10 } } }   // frame: the rip's rest frame
 *
 * The profile is integrated per output frame (delay in 10 ms GIF units) into loop-time, then scaled so the total is
 * exactly `cycles` loops; each output frame samples the nearest composited source frame. No canvas padding, so the
 * figure keeps its size and place in the game (the renderer scales clip quads by frame height; pads only ever add rows
 * above and equal columns at both sides).
 */
import { parseGIF, decompressFrames } from 'gifuct-js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { encodeGif } from './lib/gif.mjs';

const [specPath, variantName] = process.argv.slice(2);
if (!specPath) { console.error('usage: node scripts/loopRemap.mjs spec.json [shiny]'); process.exit(1); }
const spec0 = JSON.parse(readFileSync(specPath, 'utf8'));
const spec = variantName ? { ...spec0, ...(spec0.variants?.[variantName] ?? (() => { throw new Error(`no variant ${variantName}`); })()) } : spec0;

// composite the source loop into full frames (Showdown GIFs use partial patches and disposal)
const gif = parseGIF(readFileSync(spec.src));
const W = gif.lsd.width, H = gif.lsd.height;
const srcFrames = [];
const delays = [];
let canvas = new Uint8ClampedArray(W * H * 4), prev = null;
for (const f of decompressFrames(gif, true)) {
  // disposal as the game composites it (spriteBake.ts): a frame's disposal 2 clears ITS OWN rect once it has shown,
  // i.e. before the next frame draws — not the next frame's rect (2026-12-19)
  if (prev && prev.disposalType === 2) { const d = prev.dims; for (let y = 0; y < d.height; y++) canvas.fill(0, ((d.top + y) * W + d.left) * 4, ((d.top + y) * W + d.left + d.width) * 4); }
  prev = f;
  const { left, top, width, height } = f.dims;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const si = (y * width + x) * 4, di = ((top + y) * W + left + x) * 4;
    if (f.patch[si + 3] > 0) { canvas[di] = f.patch[si]; canvas[di + 1] = f.patch[si + 1]; canvas[di + 2] = f.patch[si + 2]; canvas[di + 3] = f.patch[si + 3]; }
  }
  srcFrames.push(canvas.slice());
  delays.push((f.delay || 30) / 1000);
}
const loopSeconds = delays.reduce((a, b) => a + b, 0);
const starts = delays.map((_, i) => delays.slice(0, i).reduce((a, b) => a + b, 0));

// integrate the speed profile: loop-time advanced per output frame
const outDelay = (spec.delay ?? 4) / 100;   // seconds
const totalSeconds = spec.segments.reduce((a, s) => a + s.seconds, 0);
const nOut = Math.round(totalSeconds / outDelay);
const speedAt = (t) => {
  let acc = 0;
  for (const s of spec.segments) {
    if (t < acc + s.seconds || s === spec.segments[spec.segments.length - 1]) {
      const u = Math.min(1, Math.max(0, (t - acc) / s.seconds));
      return Array.isArray(s.speed) ? s.speed[0] + (s.speed[1] - s.speed[0]) * u : s.speed;
    }
    acc += s.seconds;
  }
  return 1;
};
const loopT = [0];
for (let i = 1; i <= nOut; i++) loopT.push(loopT[i - 1] + speedAt((i - 0.5) * outDelay) * outDelay);
const covered = loopT[nOut] / loopSeconds;
const cycles = spec.cycles ?? Math.max(1, Math.round(covered));
const k = (cycles * loopSeconds) / loopT[nOut];
const frames = [];
for (let i = 0; i < nOut; i++) {
  const t = ((loopT[i] * k) % loopSeconds + loopSeconds) % loopSeconds;
  let fi = 0;
  for (let j = 0; j < starts.length; j++) if (starts[j] <= t + 1e-9) fi = j;
  // `frame`: the source frame the clip starts (and the loop resumes) on — a shiny rip's rest frame (SHINY_REST_FRAME)
  frames.push(srcFrames[(fi + (spec.frame ?? 0)) % srcFrames.length]);
}
mkdirSync(dirname(spec.out), { recursive: true });
writeFileSync(spec.out, encodeGif(W, H, frames, spec.delay ?? 4).buf);
console.log(`${spec.src}: ${srcFrames.length} frames, loop ${loopSeconds.toFixed(2)} s → ${spec.out}: ${nOut} frames × ${outDelay * 1000} ms (${(nOut * outDelay).toFixed(2)} s), profile covered ${covered.toFixed(2)} loops, scaled ×${k.toFixed(3)} to ${cycles} whole loops`);
