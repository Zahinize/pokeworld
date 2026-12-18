/**
 * A parts rig for one Showdown sprite, after BR0DE0's "Pokemon Black and White Style Animation Tutorial" (2014):
 * take ONE frame of the idle GIF, cut it into body parts, then pose the parts a little differently per frame
 * (rotations about a pivot, nudges) and write the frames back out as a short GIF the game's sprite baker eats
 * like any other sheet. The parts cut and the joint fills are the hand-work; they live in a rig JSON.
 *
 *   node scripts/partsRig.mjs art/rigs/carvanha-bite.json
 *
 * Rig JSON:
 *   { "src": "public/sprites/pokemon/318.gif", "frame": 0, "out": "public/sprites/pokemon/strike/318.gif", "delay": 4,
 *     "parts": [ { "name": "head", "rect": [x0, y0, x1, y1] | "poly": [[x,y]...], "pivot": [px, py], "under": true }, ... ],
 *     "fills": [ { "between": ["head", "jaw"], "cols": [x0, x1], "color": "#5d3233" | "below" | "above", "edge": "#282727",
 *                  "maxGap": 4, "teeth": { "color": "#fbf1b2", "every": 3, "len": 2 } } ],
 *     "frames": [ { "head": { "rot": deg, "dx": 0, "dy": 0 }, "jaw": {...}, "shift": [dx, dy] }, ... ] }
 * Pixels claimed by no part stay static. Parts are listed in draw order (first = bottom); later parts claim
 * pixels first when regions overlap. A part marked "under" is drawn BENEATH the static pixels — a lower jaw that
 * closes behind the upper lip (Sharpedo). A fill paints the transparent gap between two parts, column by column.
 */
import { parseGIF, decompressFrames } from 'gifuct-js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const rigPath = process.argv[2];
if (!rigPath) { console.error('usage: node scripts/partsRig.mjs <rig.json>'); process.exit(2); }
const rig = JSON.parse(readFileSync(rigPath, 'utf8'));

// ---------- the base frame ----------
const buf = readFileSync(rig.src);
const gif = parseGIF(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const frames = decompressFrames(gif, true);
const W = gif.lsd.width, H = gif.lsd.height;
const base = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i <= (rig.frame ?? 0); i++) {
  const f = frames[i], { top, left, width, height } = f.dims;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const si = (y * width + x) * 4, di = ((top + y) * W + left + x) * 4;
    if (f.patch[si + 3]) { base[di] = f.patch[si]; base[di + 1] = f.patch[si + 1]; base[di + 2] = f.patch[si + 2]; base[di + 3] = 255; }
  }
  if (f.disposalType === 2 && i < (rig.frame ?? 0)) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) base[((top + y) * W + left + x) * 4 + 3] = 0;
}

// ---------- the cut ----------
const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const owner = new Int8Array(W * H).fill(-1);   // part index per pixel, -1 = static
for (let p = rig.parts.length - 1; p >= 0; p--) {
  const part = rig.parts[p];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!base[(y * W + x) * 4 + 3] || owner[y * W + x] >= 0) continue;
    const inside = part.rect ? x >= part.rect[0] && y >= part.rect[1] && x <= part.rect[2] && y <= part.rect[3] : inPoly(part.poly, x + 0.5, y + 0.5);
    if (inside) owner[y * W + x] = p;
  }
}
const counts = rig.parts.map((p, i) => `${p.name}:${owner.filter((o) => o === i).length}`);
console.log(`cut ${W}×${H}: ${counts.join(' ')} static:${owner.filter((o, i) => o < 0 && base[i * 4 + 3]).length}`);

// ---------- posing ----------
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const put = (img, x, y, r, g, b) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; img[i] = r; img[i + 1] = g; img[i + 2] = b; img[i + 3] = 255; };
function renderPart(img, p, pose, shift) {
  const part = rig.parts[p], th = ((pose?.rot ?? 0) * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
  const [px, py] = part.pivot, ox = (pose?.dx ?? 0) + shift[0], oy = (pose?.dy ?? 0) + shift[1];
  // inverse mapping, nearest: every destination pixel asks which source pixel lands on it — no holes
  const pad = 24;
  for (let y = -pad; y < H + pad; y++) for (let x = -pad; x < W + pad; x++) {
    const dx = x - ox - px + 0.5, dy = y - oy - py + 0.5;
    const sx = Math.floor(px + dx * c + dy * s), sy = Math.floor(py - dx * s + dy * c);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H || owner[sy * W + sx] !== p) continue;
    const i = (sy * W + sx) * 4;
    put(img, x, y, base[i], base[i + 1], base[i + 2]);
  }
}
const partIndex = Object.fromEntries(rig.parts.map((p, i) => [p.name, i]));
function renderFrame(fr) {
  const img = new Uint8ClampedArray(W * H * 4), shift = fr.shift ?? [0, 0];
  const partImgs = new Map(), painted = new Set();
  const drawPart = (p) => {
    const pi = new Uint8ClampedArray(W * H * 4);
    renderPart(pi, p, fr[rig.parts[p].name], shift);
    partImgs.set(p, pi);
    // fills paint once the two parts they sit between are rendered — but UNDER the later-drawn one
    for (const fl of rig.fills ?? []) if (!painted.has(fl) && fl.between.every((n) => partImgs.has(partIndex[n]))) { painted.add(fl); paintFill(img, fl, partImgs, shift); }
    for (let i = 0; i < pi.length; i += 4) if (pi[i + 3]) { img[i] = pi[i]; img[i + 1] = pi[i + 1]; img[i + 2] = pi[i + 2]; img[i + 3] = 255; }
  };
  // "under" parts first, then the static pixels (shifted with the body) OVER them, then the rest on top
  rig.parts.forEach((part, p) => { if (part.under) drawPart(p); });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (base[i + 3] && owner[y * W + x] < 0) put(img, x + shift[0], y + shift[1], base[i], base[i + 1], base[i + 2]); }
  rig.parts.forEach((part, p) => { if (!part.under) drawPart(p); });
  return img;
}
/** The mouth: for each column in range, the transparent run between the upper part's lowest pixel and the lower
 *  part's highest pixel is painted `color`, its top and bottom rows `edge` (the lip line). A color of "below" /
 *  "above" takes, per column, the colour of the lower part's top pixel / the upper part's bottom pixel — a neck
 *  seam that keeps its own shading and outline columns (edge defaults to the same). `maxGap` skips runs longer than
 *  that many pixels — a seam fill must not bridge a concavity of the body (the chin over the neck, a fin over the tail). */
function paintFill(img, fl, partImgs, shift) {
  const [ua, lb] = fl.between.map((n) => partImgs.get(partIndex[n]));
  const sampled = fl.color === 'below' || fl.color === 'above';
  let [cr, cg, cb] = sampled ? [0, 0, 0] : hex(fl.color), [er, eg, eb] = sampled || !fl.edge ? [cr, cg, cb] : hex(fl.edge);
  for (let x = fl.cols[0] + shift[0]; x <= fl.cols[1] + shift[0]; x++) {
    let lo = -1, hi = -1;
    for (let y = H - 1; y >= 0; y--) if (ua[(y * W + x) * 4 + 3]) { lo = y; break; }
    for (let y = 0; y < H; y++) if (lb[(y * W + x) * 4 + 3]) { hi = y; break; }
    if (lo < 0 || hi < 0 || hi <= lo + 1 || (fl.maxGap !== undefined && hi - lo - 1 > fl.maxGap)) continue;
    if (sampled) { const src = fl.color === 'below' ? lb : ua, i = ((fl.color === 'below' ? hi : lo) * W + x) * 4; cr = er = src[i]; cg = eg = src[i + 1]; cb = eb = src[i + 2]; }
    for (let y = lo + 1; y < hi; y++) { if (img[(y * W + x) * 4 + 3]) continue; const edge = y === lo + 1 || y === hi - 1; put(img, x, y, edge ? er : cr, edge ? eg : cg, edge ? eb : cb); }
    // teeth: once the mouth is wide enough, a fang hangs from the top lip and stands on the bottom one every few columns
    const t = fl.teeth;
    if (t && hi - lo - 2 >= 2 * t.len + 2 && (x - fl.cols[0] - shift[0]) % t.every === 0) {
      const [tr, tg, tb] = hex(t.color);
      for (let k = 0; k < t.len; k++) { put(img, x, lo + 2 + k, tr, tg, tb); put(img, x + 1, hi - 2 - k, tr, tg, tb); }
    }
  }
}
const outFrames = rig.frames.map(renderFrame);

// ---------- GIF (palette, LZW) ----------
const colors = new Map([[-1, 0]]);
const indexed = outFrames.map((img) => { const idx = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) { if (!img[i * 4 + 3]) continue; const key = (img[i * 4] << 16) | (img[i * 4 + 1] << 8) | img[i * 4 + 2]; let k = colors.get(key); if (k === undefined) { k = colors.size; colors.set(key, k); } idx[i] = k; } return idx; });
if (colors.size > 256) throw new Error(`${colors.size} colours`);
let exp = 1; while ((1 << (exp + 1)) < colors.size) exp++;
const tableN = 1 << (exp + 1), minCode = Math.max(2, exp + 1);
const bytes = []; const u16 = (v) => bytes.push(v & 255, (v >> 8) & 255);
bytes.push(...Buffer.from('GIF89a', 'latin1')); u16(W); u16(H); bytes.push(0x80 | (7 << 4) | exp, 0, 0);
const table = new Array(tableN * 3).fill(0);
for (const [key, k] of colors) if (key >= 0) { table[k * 3] = key >> 16; table[k * 3 + 1] = (key >> 8) & 255; table[k * 3 + 2] = key & 255; }
bytes.push(...table);
bytes.push(0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0', 'latin1'), 0x03, 0x01, 0, 0, 0);
function lzw(pixels) {
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, next = eoi + 1, dict = new Map(), acc = 0, nbits = 0;
  const out = [];
  const emit = (code) => { acc |= code << nbits; nbits += size; while (nbits >= 8) { out.push(acc & 255); acc >>>= 8; nbits -= 8; } };
  emit(clear);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i], key = (prefix << 8) | k, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { emit(clear); dict = new Map(); next = eoi + 1; size = minCode + 1; }
    prefix = k;
  }
  emit(prefix); emit(eoi);
  if (nbits > 0) out.push(acc & 255);
  return out;
}
for (const f of indexed) {
  bytes.push(0x21, 0xf9, 0x04, (2 << 2) | 1); u16(rig.delay ?? 4); bytes.push(0, 0);
  bytes.push(0x2c); u16(0); u16(0); u16(W); u16(H); bytes.push(0);
  bytes.push(minCode);
  const data = lzw(f);
  for (let i = 0; i < data.length; i += 255) { const part = data.slice(i, i + 255); bytes.push(part.length, ...part); }
  bytes.push(0);
}
bytes.push(0x3b);
mkdirSync(dirname(rig.out), { recursive: true });
writeFileSync(rig.out, Buffer.from(bytes));
console.log(`wrote ${rig.out}: ${outFrames.length} frames × ${(rig.delay ?? 4) * 10} ms, ${colors.size - 1} colours, ${bytes.length} bytes`);
