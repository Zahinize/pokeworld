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
 *       // "lip": { "colors": ["@x,y" | "#hex", ...], "search": 3 } (2026-12-24, Kyogre's bite): the part's TOP edge is snapped,
 *       // per column and per frame, to the sprite's own lip — the part begins on the row after the lowest pixel of one of
 *       // those colours within ±search rows of the polygon's top there. A loop whose head pitches (not just bobs) leaves a
 *       // re-aimed rigid polygon a pixel off on some frames, which would split the lip line between the two parts
 *       // spans: the part's exact pixels row by row (traced from a hex dump) · backfill (2026-12-19): paints the static
 *       // layer with `color` wherever this part was cut from it (within rect, if given) — the body that was hidden behind
 *       // the part, so moving the part shows a flank, not a hole (Poliwrath's far glove over its shoulder)
 *     "fills": [ { "between": ["head", "jaw"], "cols": [x0, x1], "color": "#5d3233" | "below" | "above", "edge": "#282727",
 *                  "maxGap": 4, "teeth": { "color": "#fbf1b2", "every": 3, "len": 2, "width": 1, "fit": true }, "plug": 6 } ],   // plug: fill bounded holes ±n rows; teeth: fangs `len` long, `width` wide at the base, `fit` shortens them to a narrow gap
 *     "paints": { "smile": [[x, y, "#hex"], ...], "glare": { "part": "head", "pixels": [[x, y, "@sx,sy"], ...] } },
 *                                              //   a { part, pixels } paint rides on that part in loop mode; a pose's
 *                                              //   "paint" may be one name or a list; a { recolor: [["@x,y" | "#from", "#to"], ...] }
 *                                              //   paint swaps exact colours over the whole frame (an eye colour no other
 *                                              //   pixel shares needs no tracking at all: Kyogre's eye flare, 2026-12-24)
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
for (const fl of rig.fills ?? []) { if (fl.cols) fl.cols = [fl.cols[0] + PL, fl.cols[1] + PL]; if (fl.rows) fl.rows = [fl.rows[0] + PT, fl.rows[1] + PT]; }
for (const k of Object.keys(rig.paints ?? {})) {
  const pt = rig.paints[k], off = ([x, y, c]) => [x + PL, y + PT, c];
  rig.paints[k] = Array.isArray(pt) ? pt.map(off) : pt.recolor ? pt : { ...pt, pixels: pt.pixels.map(off) };
}

// ---------- the cut ----------
const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
const owner = new Int8Array(W * H).fill(-1);   // part index per pixel, -1 = static (refilled per frame in loop mode)
// backfill parts (2026-12-19): the part is cut from a SNAPSHOT of the sprite and its own mask, and the sprite itself keeps
// those pixels recoloured as the body behind it (within rect; outside it they are simply removed) — so the torso or the
// static layer owns a flank there and moving the part uncovers a flank, not a hole
const partSrc = new Map(), partMask = new Map();
/** Cut every backfill part of `parts` out of `img` (a snapshot keeps its pixels; the pixels under it are recoloured within
 *  the backfill rects and removed elsewhere, so the static/lower parts own a flank there). Loop mode calls this per frame
 *  on a copy of the live loop frame with the tracked geometry; a still rig once, on the rig frame. */
function applyBackfills(img, parts) {
  const claimed = new Uint8Array(W * H);   // a pixel an earlier part cut is not a later part's — its recoloured pixel stays opaque (2026-12-19)
  parts.forEach((part, p) => {
    if (!part.backfill) return;
    // "#hex", or "@x,y" to take the sprite's own colour there (a flank colour that differs per variant)
    const fills = part.backfill.map((b) => ({ rect: b.rect, fill: hex(b.color) }));   // "@x,y" samples the RIG frame, not the live one
    const mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (!img[i + 3] || claimed[y * W + x]) continue;
      const inside = part.rect ? x >= part.rect[0] && y >= part.rect[1] && x <= part.rect[2] && y <= part.rect[3]
        : part.spans ? part.spans.some(([sy, x0, x1]) => sy === y && x >= x0 && x <= x1) : inPoly(part.poly, x + 0.5, y + 0.5);
      if (!inside) continue;
      mask[y * W + x] = 1; claimed[y * W + x] = 1;
    }
    partSrc.set(p, img.slice()); partMask.set(p, mask);
    for (let k = 0; k < W * H; k++) if (mask[k]) {
      const x = k % W, y = (k - x) / W, i = k * 4;
      const b = fills.find((f) => !f.rect || (x >= f.rect[0] && y >= f.rect[1] && x <= f.rect[2] && y <= f.rect[3]));
      if (!b) img[i + 3] = 0; else { img[i] = b.fill[0]; img[i + 1] = b.fill[1]; img[i + 2] = b.fill[2]; }
    }

  });
}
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
    if (part.lip && part.lipCols) {
      // the top edge snapped to the sprite's own lip, column by column (see "lip" above)
      const N = part.lip.search ?? 3;
      const isLip = (x, y) => { const i = (y * W + x) * 4; return img[i + 3] && part.lipCols.some((c) => c[0] === img[i] && c[1] === img[i + 1] && c[2] === img[i + 2]); };
      for (let x = 0; x < W; x++) {
        let t = -1; for (let y = 0; y < H; y++) if (inPoly(part.poly, x + 0.5, y + 0.5)) { t = y; break; }
        if (t < 0) continue;
        let r = -1; for (let y = Math.min(H - 1, t + N); y >= Math.max(0, t - N); y--) if (isLip(x, y)) { r = y; break; }
        if (r < 0) continue;
        for (let y = Math.max(0, t - N); y <= Math.min(H - 1, t + N); y++) {
          const k = y * W + x; if (!img[k * 4 + 3]) continue;
          if (y <= r) { if (own[k] === p) own[k] = -1; } else if (own[k] < 0) own[k] = p;
        }
      }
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
// "cycles": n (2026-12-24, Kyogre: "move the fins and tail… more lively") — the clip covers n whole loops in its own
// length, so the live body moves n× as fast on average: it leaves and rejoins the loop at the loop's own pace and runs
// fastest in the middle (2n−1 ×), every frame still a drawn loop frame, the last one the loop frame before rest.
const loopMode = rig.loop ?? null;
/** The live loop frame under output frame i (see "cycles"). */
function loopFrame(i) {
  const n = allFrames.length, F = rig.frames.length, cyc = loopMode.cycles ?? 0;
  if (!cyc || F < 2) return ((rig.frame ?? 0) + i) % n;
  const T = cyc * n - 1, u = i / (F - 1), A = (F - 1 - T) / (2 * Math.PI);
  return ((rig.frame ?? 0) + Math.round(T * u + A * Math.sin(2 * Math.PI * u))) % n;
}
const registrations = new Map();
function register(k) {
  if (registrations.has(k)) return registrations.get(k);
  const [x0, y0, x1, y1] = [loopMode.track[0] + PL, loopMode.track[1] + PT, loopMode.track[2] + PL, loopMode.track[3] + PT];
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, R = loopMode.range ?? 5, ROT = loopMode.rot ?? 5, f = allFrames[k];
  let best = { dx: 0, dy: 0, th: 0, miss: Infinity };
  // candidates from the smallest move outward: a tie (a 3° turn of a small region samples the same pixels) keeps the smaller move
  const span = (n) => Array.from({ length: 2 * n + 1 }, (_, i) => i - n).sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  for (const t of span(ROT)) {
    const th = (t * Math.PI) / 180, cs = Math.cos(th), sn = Math.sin(th);
    for (const dy of span(R)) for (const dx of span(R)) {
      let miss = 0;
      for (let y = y0; y <= y1 && miss < best.miss; y++) for (let x = x0; x <= x1; x++) {
        const ux = x + 0.5 - cx, uy = y + 0.5 - cy;
        const sx = Math.floor(cx + ux * cs - uy * sn + dx), sy = Math.floor(cy + ux * sn + uy * cs + dy);
        const i = (y * W + x) * 4, j = (sy * W + sx) * 4;
        const a = base0[i + 3] > 0, b = sx >= 0 && sy >= 0 && sx < W && sy < H && f[j + 3] > 0;
        // alpha AND colour: a region inside the body (an eye, an outline) has no silhouette of its own to match
        if (a !== b || (a && (base0[i] !== f[j] || base0[i + 1] !== f[j + 1] || base0[i + 2] !== f[j + 2]))) miss++;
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

// ---------- posing ----------
/** "#hex", or "@x,y" for the sprite's own colour at that source pixel (a shiny recolours itself; the palette stays ≤ 256). */
const hex = (s) => s[0] === '@' ? (() => { const [sx, sy] = s.slice(1).split(',').map(Number); const i = ((sy + PT) * W + sx + PL) * 4; return [base0[i], base0[i + 1], base0[i + 2]]; })()
  : [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
for (const part of rig.parts) if (part.lip) part.lipCols = part.lip.colors.map(hex);   // "@x,y" samples the RIG frame, so a shiny variant snaps to its own lip colours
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
  // every frame is built from a pristine copy of its source frame: paints first (a painted part keeps its paint), then
  // the backfill parts are cut and their flanks recoloured, then the ownership cut — in loop mode the source frame is
  // the live loop frame and the tracked parts' geometry has been re-aimed
  const k = loopMode ? loopFrame(fi) : (rig.frame ?? 0);
  const frameBase = allFrames[k].slice();
  curParts = loopMode ? trackedParts(k) : rig.parts;
  base = frameBase;
  // one paint or a list of them; a paint may be { part, pixels } — its pixels ride on that tracked part (loop mode)
  const paintNames = fr.paint ? (Array.isArray(fr.paint) ? fr.paint : [fr.paint]) : [];
  if (paintNames.length) {
    for (const name of paintNames) {
      const pt = rig.paints[name];
      if (!Array.isArray(pt) && pt.recolor) {
        for (const [from, to] of pt.recolor) { const a = hex(from), b = hex(to); for (let i = 0; i < W * H * 4; i += 4) if (base[i + 3] && base[i] === a[0] && base[i + 1] === a[1] && base[i + 2] === a[2]) { base[i] = b[0]; base[i + 1] = b[1]; base[i + 2] = b[2]; } }
        continue;
      }
      const pixels = Array.isArray(pt) ? pt : pt.pixels;
      const T = !Array.isArray(pt) && pt.part && loopMode ? register(loopFrame(fi)) : null;
      const cs = T ? Math.cos(T.th) : 1, sn = T ? Math.sin(T.th) : 0;
      for (const [x, y, color] of pixels) {
        // "@x,y" copies the base pixel there (a skin colour that differs per variant); "#hex" is literal
        const [r, g, b] = color[0] === '@' ? (() => { const [sx, sy] = color.slice(1).split(',').map(Number); const i = ((sy + PT) * W + sx + PL) * 4; return [base0[i], base0[i + 1], base0[i + 2]]; })() : hex(color);
        if (!T) { put(base, x, y, r, g, b); continue; }
        const ux = x + 0.5 - T.cx, uy = y + 0.5 - T.cy;
        put(base, Math.floor(T.cx + ux * cs - uy * sn + T.dx), Math.floor(T.cy + ux * sn + uy * cs + T.dy), r, g, b);
      }
    }
  }
  applyBackfills(base, curParts);
  owner.set(cutOwner(base, curParts));
  if (fi === 0) {
    const counts = rig.parts.map((p, i) => `${p.name}:${partMask.has(i) ? partMask.get(i).reduce((a, b) => a + b, 0) : owner.filter((o) => o === i).length}`);
    console.log(`cut ${W}×${H}: ${counts.join(' ')} static:${owner.filter((o, i) => o < 0 && base[i * 4 + 3]).length}`);
  }
  const partImgs = new Map(), painted = new Set();
  const drawPart = (p) => {
    const pi = new Uint8ClampedArray(W * H * 4);
    renderPart(pi, p, fr[rig.parts[p].name], shift);
    partImgs.set(p, pi);
    // fills paint once the two parts they sit between are rendered — but UNDER the later-drawn one
    for (const fl of rig.fills ?? []) if (!painted.has(fl) && fl.between.flat().every((n) => partImgs.has(partIndex[n]))) { painted.add(fl); paintFill(img, fl, partImgs, shift); }
    for (let i = 0; i < pi.length; i += 4) if (pi[i + 3]) { img[i] = pi[i]; img[i + 1] = pi[i + 1]; img[i + 2] = pi[i + 2]; img[i + 3] = 255; }
  };
  // "under" parts first, then the static pixels (shifted with the body) OVER them, then the rest on top. A pose may
  // set "under" itself (a limb that is in front at rest but slides in BEHIND the shell as it withdraws: Blastoise)
  const under = (part) => fr[part.name]?.under ?? part.under;
  rig.parts.forEach((part, p) => { if (under(part)) drawPart(p); });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (base[i + 3] && owner[y * W + x] < 0) put(img, x + shift[0], y + shift[1], base[i], base[i + 1], base[i + 2]); }
  rig.parts.forEach((part, p) => { if (!under(part)) drawPart(p); });
  return img;
}
/** The mouth: for each column in range, the transparent run between the upper part's lowest pixel and the lower
 *  part's highest pixel is painted `color`, its top and bottom rows `edge` (the lip line). A color of "below" /
 *  "above" takes, per column, the colour of the lower part's top pixel / the upper part's bottom pixel — a neck
 *  seam that keeps its own shading and outline columns (edge defaults to the same). `maxGap` skips runs longer than
 *  that many pixels — a seam fill must not bridge a concavity of the body (the chin over the neck, a fin over the tail). */
function paintFill(img, fl, partImgs, shift) {
  if (fl.rows) return paintRowFill(img, fl, partImgs, shift);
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
    // (2026-12-19, USER FEEDBACK: the jaw must be FULL of teeth) a fang is `width` columns wide at its base and one at
    // its tip, up to `len` long, and shortened to fit a narrow part of the mouth (both rows of fangs with a row
    // between) instead of skipped when `fit` is set — so teeth run the whole gape, long at the tip and short at the hinge (the older rigs keep the skip)
    const t = fl.teeth;
    if (t && (x - fl.cols[0] - shift[0]) % t.every === 0 && (t.fit || hi - lo - 2 >= 2 * t.len + 2)) {
      const L = Math.min(t.len, Math.floor((hi - lo - 4) / 2)), w = t.width ?? 1;
      if (L >= 1) {
        const [tr, tg, tb] = hex(t.color);
        for (let k = 0; k < L; k++) {
          const ww = k === L - 1 ? 1 : w;
          for (let j = 0; j < ww; j++) { put(img, x + j, lo + 2 + k, tr, tg, tb); put(img, x + 1 + j, hi - 2 - k, tr, tg, tb); }
        }
      }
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
/** A neck (2026-12-19, Drednaw's lunge): for each ROW in `rows`, the transparent run between the LEFT part's rightmost
 *  pixel and the RIGHT part's leftmost pixel is painted. Either side of `between` may be a list of parts (the head AND
 *  the dropped jaw on the left). `color` "left" / "right" samples the pixel `inset` px inside that end per row (the skin
 *  behind the outline), "#hex" / "@x,y" is flat. `edge` then outlines the painted band where it borders open water
 *  above or below (the neck's top and bottom lines). `maxGap` skips runs longer than that (a gap at rest stays open). */
function paintRowFill(img, fl, partImgs, shift) {
  const side = (n) => { const names = Array.isArray(n) ? n : [n], imgs = names.map((m) => partImgs.get(partIndex[m])); return (i) => imgs.some((im) => im[i]); };
  const la = side(fl.between[0]), rb = side(fl.between[1]);
  const laImgs = (Array.isArray(fl.between[0]) ? fl.between[0] : [fl.between[0]]).map((m) => partImgs.get(partIndex[m]));
  const rbImgs = (Array.isArray(fl.between[1]) ? fl.between[1] : [fl.between[1]]).map((m) => partImgs.get(partIndex[m]));
  const sampled = fl.color === 'left' || fl.color === 'right', inset = fl.inset ?? 0;
  let [cr, cg, cb] = sampled ? [0, 0, 0] : hex(fl.color);
  const y0 = fl.rows[0] + shift[1], y1 = fl.rows[1] + shift[1], done = new Uint8Array(W * H);
  for (let y = y0; y <= y1; y++) {
    let right = -1, left = -1;
    for (let x = W - 1; x >= 0; x--) if (la((y * W + x) * 4 + 3)) { right = x; break; }
    for (let x = (right < 0 ? 0 : right + 1); x < W; x++) if (rb((y * W + x) * 4 + 3)) { left = x; break; }
    if (right < 0 || left < 0 || left <= right + 1 || (fl.maxGap !== undefined && left - right - 1 > fl.maxGap)) continue;
    if (sampled) {
      const imgs = fl.color === 'left' ? laImgs : rbImgs, sx = fl.color === 'left' ? right - inset : left + inset;
      const im = imgs.find((m) => m[(y * W + sx) * 4 + 3]) ?? imgs.find((m) => m[(y * W + (fl.color === 'left' ? right : left)) * 4 + 3]);
      const i = (y * W + (im && im[(y * W + sx) * 4 + 3] ? sx : fl.color === 'left' ? right : left)) * 4;
      cr = im[i]; cg = im[i + 1]; cb = im[i + 2];
    }
    for (let x = right + 1; x < left; x++) { if (img[(y * W + x) * 4 + 3]) continue; put(img, x, y, cr, cg, cb); done[y * W + x] = 1; }
  }
  if (fl.edge) {
    const [er, eg, eb] = hex(fl.edge);
    for (let k = 0; k < W * H; k++) if (done[k]) { const x = k % W, y = (k - x) / W; if (y === 0 || y === H - 1 || !img[((y - 1) * W + x) * 4 + 3] || !img[((y + 1) * W + x) * 4 + 3]) put(img, x, y, er, eg, eb); }
  }
}
const outFrames = rig.frames.map((fr, i) => renderFrame(fr, i));
if (loopMode) {
  const regs = [...registrations.entries()].sort((a, b) => a[0] - b[0]);
  console.log(`loop mode over ${allFrames.length} source frames, tracked ${loopMode.parts.join('+')}: ` + regs.map(([k, r]) => `${k}:${r.dx},${r.dy},${Math.round(r.th * 180 / Math.PI)}°(${r.miss})`).join(' '));
}

// ---------- GIF ----------
// A loop-mode clip carries every colour of the whole Showdown loop (Drednaw's uses 255), and a rotated part or a fill
// can push it past the GIF's 255 + transparent: the rarest colours are merged into their nearest until it fits, so the
// sheet also stays a one-byte palette texture in the game (2026-12-19)
function squeezePalette(frames, max = 255) {
  const count = new Map();
  for (const img of frames) for (let i = 0; i < W * H; i++) if (img[i * 4 + 3]) { const k = (img[i * 4] << 16) | (img[i * 4 + 1] << 8) | img[i * 4 + 2]; count.set(k, (count.get(k) ?? 0) + 1); }
  if (count.size <= max) return;
  const merged = new Map();
  while (count.size > max) {
    let rare = null; for (const [k, n] of count) if (rare === null || n < count.get(rare)) rare = k;
    let best = null, bd = Infinity;
    for (const k of count.keys()) { if (k === rare) continue; const dr = (k >> 16) - (rare >> 16), dg = ((k >> 8) & 255) - ((rare >> 8) & 255), db = (k & 255) - (rare & 255), d = dr * dr + dg * dg + db * db; if (d < bd) { bd = d; best = k; } }
    count.set(best, count.get(best) + count.get(rare)); count.delete(rare); merged.set(rare, best);
  }
  const resolve = (k) => { while (merged.has(k)) k = merged.get(k); return k; };
  for (const img of frames) for (let i = 0; i < W * H; i++) if (img[i * 4 + 3]) { const k = (img[i * 4] << 16) | (img[i * 4 + 1] << 8) | img[i * 4 + 2], m = resolve(k); if (m !== k) { img[i * 4] = m >> 16; img[i * 4 + 1] = (m >> 8) & 255; img[i * 4 + 2] = m & 255; } }
  console.log(`palette squeezed: ${merged.size} rare colour(s) merged into their nearest`);
}
squeezePalette(outFrames);
const { buf: gifBuf, colours } = encodeGif(W, H, outFrames, rig.delay ?? 4);
mkdirSync(dirname(rig.out), { recursive: true });
writeFileSync(rig.out, gifBuf);
console.log(`wrote ${rig.out}: ${outFrames.length} frames × ${(rig.delay ?? 4) * 10} ms, ${colours} colours, ${gifBuf.length} bytes`);
