/**
 * A parts rig for one Showdown sprite, after BR0DE0's "Pokemon Black and White Style Animation Tutorial" (2014):
 * take ONE frame of the idle GIF, cut it into body parts, then pose the parts a little differently per frame
 * (rotations about a pivot, nudges) and write the frames back out as a short GIF the game's sprite baker eats
 * like any other sheet. The parts cut and the joint fills are the hand-work; they live in a rig JSON.
 *
 *   node scripts/partsRig.mjs art/rigs/carvanha-bite.json      (clips land under public/sprites/pokemon/idle/ or strike/)
 *
 * Rig JSON:
 *   { "src": "public/sprites/pokemon/318.gif", "frame": 0, "out": "public/sprites/pokemon/strike/318.gif", "delay": 4,
 *     "variants": { "shiny": { "src": "public/sprites/pokemon/shiny/318.gif", "frame": 0, "out": ".../idle/shiny/318.gif",
 *                              "fills": [...], "paints": {...} } },   // optional: `node partsRig.mjs rig.json shiny`
 *     "loop": { "track": [x0, y0, x1, y1], "range": 5, "rot": 5, "parts": ["jaw"] },   // optional: pose over the LIVE loop
 *                                              //   frames (the body keeps swimming) — see "loop mode" below
 *     "pad": [sides, top],                    // optional: a taller / wider canvas for a lunge past the sprite's own edge —
 *                                              //   `sides` columns at BOTH left and right, `top` rows above, never below:
 *                                              //   the game anchors the quad at the feet and centres it, and scales a clip
 *                                              //   quad by its frame height, so only this shape keeps the figure in place
 *                                             // (every coordinate below stays in the SOURCE frame's pixels)
 *     "parts": [ { "name": "head", "rect": [x0, y0, x1, y1] | "poly": [[x,y]...] | "spans": [[y, x0, x1]...],
 *                  "pivot": [px, py], "under": true, "backfill": { "color": "#hex", "rect": [x0, y0, x1, y1] } }, ... ],
 *       // spans: the part's exact pixels row by row (traced from a hex dump) · backfill (2026-12-19): paints the static
 *       // layer with `color` wherever this part was cut from it (within rect, if given) — the body that was hidden behind
 *       // the part, so moving the part shows a flank, not a hole (Poliwrath's far glove over its shoulder)
 *     "fills": [ { "between": ["head", "jaw"], "cols": [x0, x1], "color": "#5d3233" | "below" | "above", "edge": "#282727",
 *                  "maxGap": 4, "teeth": { "color": "#fbf1b2", "every": 3, "len": 2 }, "plug": 6 } ],   // plug: fill bounded holes ±n rows
 *     "paints": { "smile": [[x, y, "#hex"], ...] },
 *     "frames": [ { "head": { "rot": deg, "dx": 0, "dy": 0 }, "jaw": {...}, "shift": [dx, dy], "paint": "smile" }, ... ] }
 * A paint recolours base pixels for that frame before the parts are cut out of it, so it rides on whichever part owns
 * them (a smile drawn on the head turns with the head).
 * Pixels claimed by no part stay static. Parts are listed in draw order (first = bottom); later parts claim
 * pixels first when regions overlap. A part marked "under" is drawn BENEATH the static pixels — a lower jaw that
 * closes behind the upper lip (Sharpedo). A fill paints the transparent gap between two parts, column by column.
 */
import { parseGIF, decompressFrames } from 'gifuct-js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { encodeGif } from './lib/gif.mjs';

const rigPath = process.argv[2];
if (!rigPath) { console.error('usage: node scripts/partsRig.mjs <rig.json>'); process.exit(2); }
const rig = JSON.parse(readFileSync(rigPath, 'utf8'));
// `node partsRig.mjs rig.json shiny` renders rig.variants.shiny: its src / frame / out, and its own fills / paints where
// given (the shiny sheet is another rip, so the pose may sit at another frame, and the lip, mouth and eye colours differ)
const variantName = process.argv[3];
if (variantName) {
  const v = rig.variants?.[variantName];
  if (!v) { console.error(`no variant "${variantName}" in ${rigPath}`); process.exit(1); }
  Object.assign(rig, v);
}

// ---------- the base frame ----------
const buf = readFileSync(rig.src);
const gif = parseGIF(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const frames = decompressFrames(gif, true);
if (rig.pad && rig.pad.length !== 2) throw new Error('pad must be [sides, top] (2026-12-19): equal columns both sides, rows above only — a bottom or one-sided pad shifts the figure in the game');
const [PL, PT, PR, PB] = rig.pad ? [rig.pad[0], rig.pad[1], rig.pad[0], 0] : [0, 0, 0, 0];
const W = gif.lsd.width + PL + PR, H = gif.lsd.height + PT + PB;
// every source frame composited onto the padded canvas (the loop mode below poses over the LIVE loop frames)
const allFrames = [];
{
  const cur = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i], { top, left, width, height } = f.dims;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const si = (y * width + x) * 4, di = ((PT + top + y) * W + PL + left + x) * 4;
      if (f.patch[si + 3]) { cur[di] = f.patch[si]; cur[di + 1] = f.patch[si + 1]; cur[di + 2] = f.patch[si + 2]; cur[di + 3] = 255; }
    }
    allFrames.push(cur.slice());
    if (f.disposalType === 2) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) cur[((PT + top + y) * W + PL + left + x) * 4 + 3] = 0;
  }
}
const base0 = allFrames[rig.frame ?? 0];
let base = base0;   // the frame's source pixels: base0 (or the live loop frame), or a painted copy
// the rig's coordinates are the source frame's: move them onto the padded canvas
for (const part of rig.parts) {
  if (part.rect) part.rect = [part.rect[0] + PL, part.rect[1] + PT, part.rect[2] + PL, part.rect[3] + PT];
  if (part.poly) part.poly = part.poly.map(([x, y]) => [x + PL, y + PT]);
  if (part.spans) part.spans = part.spans.map(([y, x0, x1]) => [y + PT, x0 + PL, x1 + PL]);
  if (part.backfill) {   // one { color, rect? } or a list of them: the first rect holding a pixel gives its colour; a pixel in none is removed
    part.backfill = (Array.isArray(part.backfill) ? part.backfill : [part.backfill]).map((b) => ({ ...b, rect: b.rect && [b.rect[0] + PL, b.rect[1] + PT, b.rect[2] + PL, b.rect[3] + PT] }));
  }
  part.pivot = [part.pivot[0] + PL, part.pivot[1] + PT];
}
for (const fl of rig.fills ?? []) fl.cols = [fl.cols[0] + PL, fl.cols[1] + PL];
for (const k of Object.keys(rig.paints ?? {})) rig.paints[k] = rig.paints[k].map(([x, y, c]) => [x + PL, y + PT, c]);

// ---------- the cut ----------
const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const owner = new Int8Array(W * H).fill(-1);   // part index per pixel, -1 = static (refilled per frame in loop mode)
// backfill parts (2026-12-19): the part is cut from a SNAPSHOT of the sprite and its own mask, and the sprite itself keeps
// those pixels recoloured as the body behind it (within rect; outside it they are simply removed) — so the torso or the
// static layer owns a flank there and moving the part uncovers a flank, not a hole
const partSrc = new Map(), partMask = new Map();
rig.parts.forEach((part, p) => {
  if (!part.backfill) return;
  // "#hex", or "@x,y" to take the sprite's own colour there (a flank colour that differs per variant)
  const colourOf = (h) => h[0] === '@' ? (() => { const [sx, sy] = h.slice(1).split(',').map(Number); const i = ((sy + PT) * W + sx + PL) * 4; return [base[i], base[i + 1], base[i + 2]]; })()
    : [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const fills = part.backfill.map((b) => ({ rect: b.rect, fill: colourOf(b.color) }));
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (!base[i + 3]) continue;
    const inside = part.rect ? x >= part.rect[0] && y >= part.rect[1] && x <= part.rect[2] && y <= part.rect[3]
      : part.spans ? part.spans.some(([sy, x0, x1]) => sy === y && x >= x0 && x <= x1) : inPoly(part.poly, x + 0.5, y + 0.5);
    if (!inside) continue;
    mask[y * W + x] = 1;
  }
  partSrc.set(p, base.slice()); partMask.set(p, mask);
  for (let k = 0; k < W * H; k++) if (mask[k]) {
    const x = k % W, y = (k - x) / W, i = k * 4;
    const b = fills.find((f) => !f.rect || (x >= f.rect[0] && y >= f.rect[1] && x <= f.rect[2] && y <= f.rect[3]));
    if (!b) base[i + 3] = 0; else { base[i] = b.fill[0]; base[i + 1] = b.fill[1]; base[i + 2] = b.fill[2]; }
  }
});
/** Which part owns each opaque pixel of `img` under this parts geometry (-1 = static). */
function cutOwner(img, parts) {
  const own = new Int8Array(W * H).fill(-1);
  for (let p = parts.length - 1; p >= 0; p--) {
    const part = parts[p];
    if (part.backfill) continue;   // cut above, from its snapshot
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!img[(y * W + x) * 4 + 3] || own[y * W + x] >= 0) continue;
      const inside = part.rect ? x >= part.rect[0] && y >= part.rect[1] && x <= part.rect[2] && y <= part.rect[3]
        : part.spans ? part.spans.some(([sy, x0, x1]) => sy === y && x >= x0 && x <= x1) : inPoly(part.poly, x + 0.5, y + 0.5);
      if (inside) own[y * W + x] = p;
    }
  }
  return own;
}
owner.set(cutOwner(base, rig.parts));
let curParts = rig.parts;   // the geometry in force for the frame being rendered (loop mode re-aims tracked parts per frame)

// ---------- loop mode (2026-12-19) ----------
// "loop": { "track": [x0, y0, x1, y1], "range": 5, "rot": 5, "parts": ["jaw"] } — output frame i is posed over LIVE loop
// frame (frame + i) mod n instead of the one still frame, so the body keeps swimming (a spinning tail, sweeping fins)
// while the listed parts act. Those parts' geometry (poly + pivot) is re-aimed per frame by registering the track
// region (a rigid piece of the body, e.g. the head without its fins) against the rig frame — the best translation
// within ±range px and rotation within ±rot degrees of the alpha mask. The clip should be a whole number of loops long.
const loopMode = rig.loop ?? null;
const registrations = new Map();
function register(k) {
  if (registrations.has(k)) return registrations.get(k);
  const [x0, y0, x1, y1] = [loopMode.track[0] + PL, loopMode.track[1] + PT, loopMode.track[2] + PL, loopMode.track[3] + PT];
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, R = loopMode.range ?? 5, ROT = loopMode.rot ?? 5, f = allFrames[k];
  let best = { dx: 0, dy: 0, th: 0, miss: Infinity };
  for (let t = -ROT; t <= ROT; t++) {
    const th = (t * Math.PI) / 180, cs = Math.cos(th), sn = Math.sin(th);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      let miss = 0;
      for (let y = y0; y <= y1 && miss < best.miss; y++) for (let x = x0; x <= x1; x++) {
        const ux = x + 0.5 - cx, uy = y + 0.5 - cy;
        const sx = Math.floor(cx + ux * cs - uy * sn + dx), sy = Math.floor(cy + ux * sn + uy * cs + dy);
        const a = base0[(y * W + x) * 4 + 3] > 0, b = sx >= 0 && sy >= 0 && sx < W && sy < H && f[(sy * W + sx) * 4 + 3] > 0;
        if (a !== b) miss++;
      }
      if (miss < best.miss) best = { dx, dy, th, miss };
    }
  }
  best.cx = cx; best.cy = cy;
  registrations.set(k, best);
  return best;
}
/** The parts list with the tracked parts' poly and pivot moved onto loop frame k. */
function trackedParts(k) {
  const T = register(k), cs = Math.cos(T.th), sn = Math.sin(T.th);
  const map = ([x, y]) => { const ux = x - T.cx, uy = y - T.cy; return [T.cx + ux * cs - uy * sn + T.dx, T.cy + ux * sn + uy * cs + T.dy]; };
  return rig.parts.map((part) => {
    if (!loopMode.parts.includes(part.name)) return part;
    if (!part.poly) throw new Error(`loop-tracked part ${part.name} must be a poly`);
    return { ...part, poly: part.poly.map(map), pivot: map(part.pivot) };
  });
}
const counts = rig.parts.map((p, i) => `${p.name}:${partMask.has(i) ? partMask.get(i).reduce((a, b) => a + b, 0) : owner.filter((o) => o === i).length}`);
console.log(`cut ${W}×${H}: ${counts.join(' ')} static:${owner.filter((o, i) => o < 0 && base[i * 4 + 3]).length}`);

// ---------- posing ----------
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const put = (img, x, y, r, g, b) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; img[i] = r; img[i + 1] = g; img[i + 2] = b; img[i + 3] = 255; };
function renderPart(img, p, pose, shift) {
  const part = curParts[p], th = ((pose?.rot ?? 0) * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
  const [px, py] = part.pivot, ox = (pose?.dx ?? 0) + shift[0], oy = (pose?.dy ?? 0) + shift[1];
  // inverse mapping, nearest: every destination pixel asks which source pixel lands on it — no holes
  const pad = 24;
  for (let y = -pad; y < H + pad; y++) for (let x = -pad; x < W + pad; x++) {
    const dx = x - ox - px + 0.5, dy = y - oy - py + 0.5;
    const sx = Math.floor(px + dx * c + dy * s), sy = Math.floor(py - dx * s + dy * c);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
    const mine = partMask.get(p);
    if (mine ? !mine[sy * W + sx] : owner[sy * W + sx] !== p) continue;
    const src = partSrc.get(p) ?? base, i = (sy * W + sx) * 4;
    put(img, x, y, src[i], src[i + 1], src[i + 2]);
  }
}
const partIndex = Object.fromEntries(rig.parts.map((p, i) => [p.name, i]));
function renderFrame(fr, fi) {
  const img = new Uint8ClampedArray(W * H * 4), shift = fr.shift ?? [0, 0];
  let frameBase = base0;
  if (loopMode) {
    const k = ((rig.frame ?? 0) + fi) % allFrames.length;
    frameBase = allFrames[k];
    curParts = trackedParts(k);
    owner.set(cutOwner(frameBase, curParts));
  }
  base = frameBase;
  if (fr.paint) {
    base = new Uint8ClampedArray(frameBase);
    for (const [x, y, color] of rig.paints[fr.paint]) {
      // "@x,y" copies the base pixel there (a skin colour that differs per variant); "#hex" is literal
      const [r, g, b] = color[0] === '@' ? (() => { const [sx, sy] = color.slice(1).split(',').map(Number); const i = ((sy + PT) * W + sx + PL) * 4; return [base0[i], base0[i + 1], base0[i + 2]]; })() : hex(color);
      put(base, x, y, r, g, b);
    }
  }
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
  const x0 = fl.cols[0] + shift[0], x1 = fl.cols[1] + shift[0];
  // the lower part's top and bottom per column; a column the rotated part skips (a thin sliver turned past a
  // column) borrows its nearest neighbour's, so the mouth never shows a transparent stripe
  const his = [], bottoms = [];
  for (let x = x0; x <= x1; x++) {
    let hi = -1, bottom = -1;
    for (let y = 0; y < H; y++) if (lb[(y * W + x) * 4 + 3]) { hi = y; break; }
    for (let y = H - 1; y >= 0; y--) if (lb[(y * W + x) * 4 + 3]) { bottom = y; break; }
    his.push(hi); bottoms.push(bottom);
  }
  for (let i = 0; i < his.length; i++) if (his[i] < 0) for (const j of [i - 1, i + 1, i - 2, i + 2]) if (his[j] >= 0) { his[i] = his[j]; bottoms[i] = bottoms[j]; break; }
  for (let x = x0; x <= x1; x++) {
    const hi = his[x - x0], lbBottom = bottoms[x - x0];
    let lo = -1;
    // the upper part's lowest pixel ABOVE the lower part's top — a lip pixel swung below it must not void the column
    for (let y = (hi < 0 ? H : hi) - 1; y >= 0; y--) if (ua[(y * W + x) * 4 + 3]) { lo = y; break; }
    if (lo < 0 || hi < 0 || hi <= lo + 1 || (fl.maxGap !== undefined && hi - lo - 1 > fl.maxGap)) continue;
    if (sampled) { const src = fl.color === 'below' ? lb : ua, i = ((fl.color === 'below' ? hi : lo) * W + x) * 4; cr = er = src[i]; cg = eg = src[i + 1]; cb = eb = src[i + 2]; }
    for (let y = lo + 1; y < hi; y++) { if (img[(y * W + x) * 4 + 3]) continue; const edge = y === lo + 1 || y === hi - 1; put(img, x, y, edge ? er : cr, edge ? eg : cg, edge ? eb : cb); }
    // teeth: once the mouth is wide enough, a fang hangs from the top lip and stands on the bottom one every few columns
    const t = fl.teeth;
    if (t && hi - lo - 2 >= 2 * t.len + 2 && (x - fl.cols[0] - shift[0]) % t.every === 0) {
      const [tr, tg, tb] = hex(t.color);
      for (let k = 0; k < t.len; k++) { put(img, x, lo + 2 + k, tr, tg, tb); put(img, x + 1, hi - 2 - k, tr, tg, tb); }
    }
    // plug: the sprite's own see-through specks between the teeth (Sharpedo's mouth is drawn agape) read as holes
    // once the jaw moves — any transparent pixel inside the mouth zone that has paint above AND below it is filled
    if (fl.plug) {
      const top = Math.max(0, lo - fl.plug), bottom = Math.min(H - 1, Math.max(lbBottom, hi) + fl.plug);
      for (let y = top; y <= bottom; y++) {
        if (img[(y * W + x) * 4 + 3]) continue;
        let above = false, below = false;
        for (let yy = y - 1; yy >= top && !above; yy--) above = !!img[(yy * W + x) * 4 + 3];
        for (let yy = y + 1; yy <= bottom && !below; yy++) below = !!img[(yy * W + x) * 4 + 3];
        if (above && below) put(img, x, y, cr, cg, cb);
      }
    }
  }
}
const outFrames = rig.frames.map((fr, i) => renderFrame(fr, i));
if (loopMode) {
  const regs = [...registrations.entries()].sort((a, b) => a[0] - b[0]);
  console.log(`loop mode over ${allFrames.length} source frames, tracked ${loopMode.parts.join('+')}: ` + regs.map(([k, r]) => `${k}:${r.dx},${r.dy},${Math.round(r.th * 180 / Math.PI)}°(${r.miss})`).join(' '));
}

// ---------- GIF ----------
const { buf: gifBuf, colours } = encodeGif(W, H, outFrames, rig.delay ?? 4);
mkdirSync(dirname(rig.out), { recursive: true });
writeFileSync(rig.out, gifBuf);
console.log(`wrote ${rig.out}: ${outFrames.length} frames × ${(rig.delay ?? 4) * 10} ms, ${colours} colours, ${gifBuf.length} bytes`);
