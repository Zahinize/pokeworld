/**
 * Loads each species' animated GIF, decodes it in a Worker (gifuct-js) and bakes all frames into a single
 * palette-indexed spritesheet → one small index texture + a colour table per species, animated in the
 * shader via per-instance frame index. Zero texture uploads per frame.
 *
 * Memory: GIFs are palette art, so a sheet stores 1 byte per texel (2 for the few sheets with more than
 * 256 colours) instead of 4 — pixel-identical, 4× smaller on the GPU. The shader resolves the colour and
 * blends the four nearest texels itself (SHEET_GLSL), which is exactly what LinearFilter did on the RGBA
 * sheet. The CPU copy of every sheet is dropped the moment it reaches the GPU.
 */
import * as THREE from 'three';
import { SPECIES } from '@/data/species';
import { bakeIndexed, LUT_W, type BakedSheet } from './spriteBake';
import type { BakeRequest, BakeResponse } from './spriteWorker';

export interface SpriteSheet {
  speciesId: string;
  /** The index sheet (R8 / RG8, nearest) — or a plain RGBA texture when `indexMode` is 0 (the fallback). */
  texture: THREE.Texture;
  /** The colour table: LUT_W × lutRows RGBA. */
  lut: THREE.Texture;
  /** 0 = plain RGBA sheet, 1 = one-byte index, 2 = two-byte index. */
  indexMode: 0 | 1 | 2;
  width: number;
  height: number;
  lutRows: number;
  cols: number;
  rows: number;
  frames: number;
  /** Seconds per frame. */
  frameTime: number;
  /** width / height of a single frame. */
  aspect: number;
  /** Fraction of the frame that is non-transparent (for hit feel). */
  fill: number;
  fallback: boolean;
}

export type SpriteVariant = 'front' | 'back' | 'shiny' | 'shinyback' | 'gulping' | 'primal' | 'primalshiny' | 'strike' | 'idle' | 'shinystrike' | 'shinyidle' | 'primalidle' | 'primalshinyidle';

const cache = new Map<string, Promise<SpriteSheet>>();

export function sheetKey(speciesId: string, variant: SpriteVariant = 'front') {
  return variant === 'front' ? speciesId : `${speciesId}:${variant}`;
}

// ------------------------------------------------------------------ shader side

/**
 * GLSL for every material that draws a sheet: declares the sheet uniforms and `sampleSheet(uv)`, which
 * returns what `texture2D(sheet, uv)` returned on the old RGBA sheet — a bilinear blend of the four
 * nearest texels — by looking each texel's palette index up in the colour table.
 */
export const SHEET_GLSL = /* glsl */ `
uniform sampler2D uMap, uLut;
uniform vec2 uMapSize;
uniform float uLutRows, uIndexMode;
float sheetIndex(vec2 tc) {
  vec4 s = texture2D(uMap, tc);
  float i = floor(s.r * 255.0 + 0.5);
  if (uIndexMode > 1.5) i += floor(s.g * 255.0 + 0.5) * 256.0;
  return i;
}
vec4 sheetColor(float i) {
  float row = floor(i / 256.0);
  return texture2D(uLut, vec2((i - row * 256.0 + 0.5) / 256.0, (row + 0.5) / uLutRows));
}
vec4 sampleSheet(vec2 uv) {
  if (uIndexMode < 0.5) return texture2D(uMap, uv);
  vec2 p = uv * uMapSize - 0.5;
  vec2 f = fract(p);
  vec2 b = (floor(p) + 0.5) / uMapSize;
  vec2 d = 1.0 / uMapSize;
  float i00 = sheetIndex(b), i10 = sheetIndex(b + vec2(d.x, 0.0)), i01 = sheetIndex(b + vec2(0.0, d.y)), i11 = sheetIndex(b + d);
  // all four texels are index 0, the transparent one (colour table entry 0 is 0,0,0,0): the blend is exactly zero,
  // so the four colour look-ups are skipped — most of a sprite's quad is this (performance pass, 2026-12-24)
  if (i00 + i10 + i01 + i11 < 0.5) return vec4(0.0);
  vec4 c00 = sheetColor(i00), c10 = sheetColor(i10), c01 = sheetColor(i01), c11 = sheetColor(i11);
  return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}
`;

/** The uniforms SHEET_GLSL reads, for a material drawing `sheet`. */
export function sheetUniforms(sheet: SpriteSheet): Record<string, THREE.IUniform> {
  return {
    uMap: { value: sheet.texture }, uLut: { value: sheet.lut }, uMapSize: { value: new THREE.Vector2(sheet.width, sheet.height) },
    uLutRows: { value: sheet.lutRows }, uIndexMode: { value: sheet.indexMode },
  };
}

// ------------------------------------------------------------------ textures

let dummyLut: THREE.DataTexture | null = null;
function noLut(): THREE.DataTexture {
  if (!dummyLut) { dummyLut = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType); dummyLut.needsUpdate = true; }
  return dummyLut;
}

function makeFallback(speciesId: string): SpriteSheet {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  const hue = (speciesId.split('').reduce((n, ch) => n + ch.charCodeAt(0), 0) * 37) % 360;
  g.fillStyle = `hsl(${hue} 70% 60%)`;
  g.beginPath(); g.ellipse(64, 64, 50, 32, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = `hsl(${hue} 70% 40%)`;
  g.beginPath(); g.moveTo(14, 64); g.lineTo(-4, 40); g.lineTo(-4, 88); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(92, 56, 7, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#111'; g.beginPath(); g.arc(94, 56, 3.5, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  return { speciesId, texture: tex, lut: noLut(), indexMode: 0, width: 128, height: 128, lutRows: 1, cols: 1, rows: 1, frames: 1, frameTime: 1, aspect: 1, fill: 0.5, fallback: true };
}

const VARIANT_PATH: Record<SpriteVariant, string> = {
  front: '/sprites/pokemon/', back: '/sprites/pokemon/back/', shiny: '/sprites/pokemon/shiny/', shinyback: '/sprites/pokemon/back/shiny/',
  // Cramorant's Gulping form: the bird with an Arrokuda in its beak (Showdown form sprite)
  gulping: '/sprites/pokemon/gulping/',
  // Kyogre's Primal Reversion (PRIMAL): the primal form's sheets (PokeAPI showdown 10077), loaded only on a fated dive
  primal: '/sprites/pokemon/primal/', primalshiny: '/sprites/pokemon/primal/shiny/',
  // a species' STRIKE clip (personality.ts STRIKE_CLIP): a short one-shot GIF cut from its own idle frame by scripts/partsRig.mjs
  strike: '/sprites/pokemon/strike/',
  idle: '/sprites/pokemon/idle/',   // the behaviour clip (IDLE_CLIP): a bite, a peek — partsRig.mjs
  shinyidle: '/sprites/pokemon/idle/shiny/', shinystrike: '/sprites/pokemon/strike/shiny/',   // the same clips cut from the shiny sheet (partsRig.mjs <rig> shiny)
  // Primal Kyogre's own behaviour clip (2026-12-24): cut from the Primal sheets, since the form is another sprite
  primalidle: '/sprites/pokemon/idle/primal/', primalshinyidle: '/sprites/pokemon/idle/primal/shiny/',
};

const EMPTY = new Uint8Array(0);

function indexTexture(b: BakedSheet): THREE.DataTexture {
  const tex = new THREE.DataTexture(b.index, b.width, b.height, b.channels === 1 ? THREE.RedFormat : THREE.RGFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;   // R8 / RG8 rows are not 4-byte aligned
  tex.flipY = false;         // the baker writes the bottom row first
  tex.needsUpdate = true;
  return tex;
}

function lutTexture(b: BakedSheet): THREE.DataTexture {
  const tex = new THREE.DataTexture(b.lut, LUT_W, b.lutRows, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;   // decoded to linear on sampling, so the shader blends in linear light like LinearFilter did
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------ decoding (Worker pool)

interface Pending { resolve: (s: BakedSheet) => void; reject: (e: Error) => void }
const pending = new Map<number, Pending>();
let workers: Worker[] | null = null;
let nextId = 0, nextWorker = 0;

/**
 * The workers go home when the decoding is done (MEMORY PASS 2026-12-24). A level's sheets are decoded in one burst
 * while it loads; after that the pool sat idle for the whole dive, each worker holding the heap that burst grew.
 * A few seconds after the last sheet comes back the pool is shut down, and the next request (a new level, a
 * legendary arriving) starts a fresh one. What a worker returns is the same either way.
 */
const WORKER_REST_MS = 6000;
let restTimer: ReturnType<typeof setTimeout> | null = null;
function restWorkers() {
  if (restTimer) clearTimeout(restTimer);
  restTimer = setTimeout(() => {
    restTimer = null;
    if (pending.size > 0 || !workers) return;
    for (const w of workers) w.terminate();
    workers = null;
  }, WORKER_REST_MS);
}

function pool(): Worker[] | null {
  if (restTimer) { clearTimeout(restTimer); restTimer = null; }
  if (workers) return workers;
  if (typeof Worker === 'undefined') return null;
  try {
    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency ?? 4) - 1));
    workers = Array.from({ length: n }, () => {
      const w = new Worker(new URL('./spriteWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (ev: MessageEvent<BakeResponse>) => {
        const p = pending.get(ev.data.id); if (!p) return;
        pending.delete(ev.data.id);
        if (pending.size === 0) restWorkers();
        if ('sheet' in ev.data) p.resolve(ev.data.sheet); else p.reject(new Error(ev.data.error));
      };
      return w;
    });
  } catch { workers = null; }
  return workers;
}

// DEV: a hot reload of this module starts a new pool — the old one's workers would stay alive, three more with every
// reload, for as long as the tab is open (MEMORY PASS 2026-12-24: part of why a long-lived dev tab grows).
(import.meta as { hot?: { dispose(cb: () => void): void } }).hot?.dispose(() => {
  if (restTimer) clearTimeout(restTimer);
  for (const w of workers ?? []) w.terminate();
  workers = null;
});

/** Decode + bake a GIF off the main thread (synchronously on it when Workers are unavailable). */
function bakeAsync(buf: ArrayBuffer): Promise<BakedSheet> {
  const ws = pool();
  if (!ws) return new Promise((res, rej) => { try { res(bakeIndexed(buf)); } catch (e) { rej(e as Error); } });
  const id = nextId++;
  const w = ws[nextWorker++ % ws.length];
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ id, buf } satisfies BakeRequest);   // the buffer is copied: `sources` keeps the original for rebakes
  });
}

// ------------------------------------------------------------------ cache + GPU residency

interface Source { buf: ArrayBuffer; sheet: SpriteSheet; bytes: number }
/**
 * The compressed GIF behind each live sheet. A few KB each — kept so a sheet can be rebuilt if the
 * GPU context is lost, which lets us throw its decoded pixels away the moment they're uploaded.
 */
const sources = new Map<string, Source>();

/**
 * Uploads a texture to the GPU immediately (renderer.initTexture). Without it, sheets that aren't
 * drawn yet — bosses, reserve companions — keep their CPU pixels until they first appear.
 */
let uploader: ((t: THREE.Texture) => void) | null = null;

function cpuBytes(tex: THREE.Texture): number {
  const img = tex.image as { data?: ArrayBufferView; width?: number; height?: number } | undefined;
  if (!img) return 0;
  if (img.data) return img.data.byteLength;
  return (img.width ?? 0) > 1 ? (img.width ?? 0) * (img.height ?? 0) * 4 : 0;
}

/** Drop a texture's CPU pixels (after its upload); the GPU holds the only copy until a rebake. */
function releasePixels(tex: THREE.Texture) {
  const img = tex.image as { data?: ArrayBufferView } | undefined;
  if (img && 'data' in img && img.data) img.data = EMPTY;
}

/** A sheet whose pixels were released and whose GPU copy a NEW renderer does not hold: rebuild it first. */
async function rebake(key: string, src: Source) {
  const b = await bakeAsync(src.buf);
  if (sources.get(key) !== src) return;   // released while decoding
  const sh = src.sheet;
  (sh.texture.image as { data: ArrayBufferView }).data = b.index; sh.texture.needsUpdate = true;
  (sh.lut.image as { data: ArrayBufferView }).data = b.lut; sh.lut.needsUpdate = true;
  uploader?.(sh.texture); uploader?.(sh.lut);
}

export function bindTextureUploader(fn: ((t: THREE.Texture) => void) | null) {
  uploader = fn;
  if (!fn) return;
  for (const [key, src] of sources) {
    // A newly bound renderer (the Scene remounting between screens — menu reef → dojo, say) holds
    // none of the GPU copies, and a sheet whose pixels were released after its first upload can
    // only offer an empty buffer: rebake it from its GIF first, or every such sprite draws invisible.
    if (cpuBytes(src.sheet.texture) === 0) { void rebake(key, src); continue; }
    fn(src.sheet.texture); fn(src.sheet.lut);
  }
}

/** Sprite memory right now: GPU-resident sheet bytes and any CPU pixels not yet released. */
export function spriteMemoryStats() {
  let gpu = 0, cpu = 0;
  for (const src of sources.values()) { gpu += src.bytes; cpu += cpuBytes(src.sheet.texture) + cpuBytes(src.sheet.lut); }
  return { sheets: sources.size, gpuMB: +(gpu / 1048576).toFixed(1), cpuMB: +(cpu / 1048576).toFixed(1) };
}

/**
 * After the first GPU upload the typed array is a redundant second copy of every texel (the texture
 * lives on the GPU). Releasing it drops the CPU side of sprite memory to nothing, with no visual cost.
 */
function releaseOnUpload(tex: THREE.Texture) {
  tex.onUpdate = () => releasePixels(tex);
}

async function decode(speciesId: string, variant: SpriteVariant = 'front'): Promise<SpriteSheet> {
  const front = SPECIES[speciesId].sprite;
  const url = front.replace('/sprites/pokemon/', VARIANT_PATH[variant]);
  // The HTTP cache is trusted first (force-cache), but never blindly: a sheet that was missing when first
  // asked for leaves a cached miss behind (a 404, or the dev server's page served as 200) that would keep
  // the sprite plain for good. If the cached body is not OK or does not decode, fetch past the cache once.
  const fetchGif = async (mode: RequestCache) => {
    const res = await fetch(url, { cache: mode });
    if (!res.ok) throw new Error(`sprite ${speciesId} HTTP ${res.status}`);
    return res.arrayBuffer();
  };
  // The drawn clips (idle / strike, and their shiny cuts) are re-cut often while the rigs are tuned, and the Showdown
  // sheets never change: a clip revalidates against the server (a conditional GET, a 304 when unchanged) instead of
  // trusting a stale copy — a browser that held the old cut kept playing it through every reload (USER REPORT
  // 2026-12-18: Sharpedo still showed the dropped bite)
  const isClip = variant === 'idle' || variant === 'strike' || variant === 'shinyidle' || variant === 'shinystrike' || variant === 'primalidle' || variant === 'primalshinyidle';
  let buf: ArrayBuffer = await fetchGif(isClip ? 'no-cache' : 'force-cache').catch(() => new ArrayBuffer(0));
  let b: BakedSheet | null = null;
  if (buf.byteLength) { try { b = await bakeAsync(buf); } catch { b = null; } }
  if (!b) { buf = await fetchGif('reload'); b = await bakeAsync(buf); }
  const tex = indexTexture(b), lut = lutTexture(b);
  releaseOnUpload(tex);
  const sheet: SpriteSheet = {
    speciesId, texture: tex, lut, indexMode: b.channels, width: b.width, height: b.height, lutRows: b.lutRows,
    cols: b.cols, rows: b.rows, frames: b.frames, frameTime: b.frameTime, aspect: b.aspect, fill: b.fill, fallback: false,
  };
  sources.set(sheetKey(speciesId, variant), { buf, sheet, bytes: b.index.byteLength + b.lut.byteLength });
  if (uploader) { uploader(tex); uploader(lut); }
  return sheet;
}

/** Rebuild every live sheet from its GIF after a WebGL context loss wiped the GPU copies. */
export function rebakeAllSheets() {
  for (const [key, src] of sources) void rebake(key, src);
}

export function loadSpriteSheet(speciesId: string, variant: SpriteVariant = 'front'): Promise<SpriteSheet> {
  const key = sheetKey(speciesId, variant);
  let p = cache.get(key);
  if (!p) {
    p = decode(speciesId, variant).catch((err) => {
      console.warn('[sprites] fallback for', key, err);
      // missing variant → fall back toward the plain front sheet — but never pin the failure: the next
      // dive asks again (a sheet that lands on disk later, or a flaky fetch, must not stay plain for the session)
      cache.delete(key);
      return variant !== 'front' ? loadSpriteSheet(speciesId, variant === 'shinyback' || variant === 'shinyidle' || variant === 'shinystrike' ? 'shiny' : variant === 'primalidle' ? 'primal' : variant === 'primalshinyidle' ? 'primalshiny' : 'front') : makeFallback(speciesId);
    });
    cache.set(key, p);
  }
  return p;
}

export async function preloadSprites(ids: string[], onProgress?: (done: number, total: number) => void): Promise<Map<string, SpriteSheet>> {
  let done = 0;
  const out = new Map<string, SpriteSheet>();
  await Promise.all(ids.map(async (id) => { out.set(id, await loadSpriteSheet(id)); done++; onProgress?.(done, ids.length); }));
  return out;
}

function disposeSheet(sheet: SpriteSheet) {
  sheet.texture.dispose();
  if (sheet.lut !== dummyLut) sheet.lut.dispose();
  releasePixels(sheet.texture);
  const img = sheet.texture.image as HTMLCanvasElement | undefined;
  if (sheet.indexMode === 0 && img && 'width' in img) { img.width = 1; img.height = 1; } // drop the canvas pixels too
}

/** Release one cached sheet (a legendary that has left the sky, say) — GPU texture and CPU pixels both. */
export function releaseSheet(key: string): boolean {
  const p = cache.get(key);
  if (!p) return false;
  cache.delete(key);
  sources.delete(key);
  p.then(disposeSheet).catch(() => {});
  return true;
}

/**
 * Release every cached sheet whose key is not in `keep`, freeing both the GPU texture and the
 * backing pixels. Called on each level transition — without it the cache grows to the entire
 * roster (front + back + shiny + shinyback) and never shrinks.
 */
export function disposeSheetsExcept(keep: Set<string>): number {
  let freed = 0;
  for (const key of [...cache.keys()]) { if (keep.has(key)) continue; if (releaseSheet(key)) freed++; }
  return freed;
}
