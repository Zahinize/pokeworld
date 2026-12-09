/**
 * Cuts one facing out of an 8-direction walk sheet (PMD / SpriteCollab layout: one row per direction, one
 * column per frame) and writes it as a looping, transparent GIF the game's sprite baker (gifuct-js) eats
 * like any Showdown sprite. No image library: the PNG is read through node:zlib and the GIF is written
 * with its own LZW encoder.
 *
 *   node scripts/walkSheetToGif.mjs <sheet.png> <out.gif> [--dir left] [--cols 4] [--rows 8] [--delay 12] [--margin 0]
 *
 * Rows, top to bottom: down, downright, right, upright, up, upleft, left, downleft — `--dir` names one. The
 * game's sprites face LEFT at rest (the renderer mirrors them by swim direction), so `left` is the default.
 * The frames are cropped to their shared bounding box (so the body never jitters between frames) plus
 * `--margin` pixels, and every frame shows for `--delay` hundredths of a second.
 */
import { inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const DIRS = ['down', 'downright', 'right', 'upright', 'up', 'upleft', 'left', 'downleft'];

// ---------- args ----------
const argv = process.argv.slice(2);
const flag = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def; };
const files = argv.filter((a, i) => !a.startsWith('--') && (i === 0 || !argv[i - 1].startsWith('--')));
if (files.length < 2) { console.error('usage: node scripts/walkSheetToGif.mjs <sheet.png> <out.gif> [--dir left] [--cols 4] [--rows 8] [--delay 12] [--margin 0]'); process.exit(2); }
const [src, out] = files;
const dir = flag('dir', 'left'), cols = +flag('cols', 4), rows = +flag('rows', 8), delay = +flag('delay', 12), margin = +flag('margin', 0);
const row = DIRS.indexOf(dir);
if (row < 0) { console.error(`--dir must be one of ${DIRS.join(', ')}`); process.exit(2); }

// ---------- PNG → RGBA ----------
function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let p = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), name = buf.toString('latin1', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (name === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (name === 'PLTE') palette = data;
    else if (name === 'tRNS') trns = data;
    else if (name === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  if (depth !== 8 || interlace !== 0) throw new Error(`only 8-bit, non-interlaced PNGs are read (got depth ${depth}, interlace ${interlace})`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!channels) throw new Error(`unsupported colour type ${type}`);
  const raw = inflateSync(Buffer.concat(idat)), stride = w * channels, px = Buffer.alloc(stride * h);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), cur = px.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? cur[i - channels] : 0, b = prev[i], c = i >= channels ? prev[i - channels] : 0;
      let v = line[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    prev = cur;
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * channels;
    if (type === 6) rgba.set(px.subarray(o, o + 4), i * 4);
    else if (type === 2) { rgba.set(px.subarray(o, o + 3), i * 4); rgba[i * 4 + 3] = 255; }
    else if (type === 3) { const k = px[o]; rgba.set(palette.subarray(k * 3, k * 3 + 3), i * 4); rgba[i * 4 + 3] = trns && k < trns.length ? trns[k] : 255; }
    else if (type === 4) { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = px[o]; rgba[i * 4 + 3] = px[o + 1]; }
    else { rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = px[o]; rgba[i * 4 + 3] = 255; }
  }
  return { w, h, rgba };
}

// ---------- cut the row, crop to the shared box ----------
const sheet = decodePNG(readFileSync(src));
if (sheet.w % cols || sheet.h % rows) throw new Error(`${sheet.w}×${sheet.h} does not split into ${cols}×${rows} cells`);
const cw = sheet.w / cols, ch = sheet.h / rows;
const at = (x, y) => (y * sheet.w + x) * 4;
let x0 = cw, y0 = ch, x1 = -1, y1 = -1;
for (let c = 0; c < cols; c++) for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
  if (sheet.rgba[at(c * cw + x, row * ch + y) + 3] === 0) continue;
  x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
}
if (x1 < 0) throw new Error(`row ${row} (${dir}) is empty`);
x0 = Math.max(0, x0 - margin); y0 = Math.max(0, y0 - margin); x1 = Math.min(cw - 1, x1 + margin); y1 = Math.min(ch - 1, y1 + margin);
const W = x1 - x0 + 1, H = y1 - y0 + 1;

// palette: index 0 is the transparent colour; the art is hard-edged, so any partial alpha counts as solid
const colors = new Map();
const frames = [];
for (let c = 0; c < cols; c++) {
  const idx = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = at(c * cw + x0 + x, row * ch + y0 + y);
    if (sheet.rgba[o + 3] === 0) continue;
    const key = (sheet.rgba[o] << 16) | (sheet.rgba[o + 1] << 8) | sheet.rgba[o + 2];
    let k = colors.get(key);
    if (k === undefined) { k = colors.size + 1; colors.set(key, k); }
    idx[y * W + x] = k;
  }
  frames.push(idx);
}
if (colors.size > 255) throw new Error(`${colors.size} colours: a GIF frame holds 255 plus transparency`);

// ---------- GIF ----------
let exp = 1; while ((1 << (exp + 1)) < colors.size + 1) exp++;   // table size 2^(exp+1) ≥ palette
const tableN = 1 << (exp + 1), minCode = Math.max(2, exp + 1);
const bytes = [];
const u16 = (v) => bytes.push(v & 255, (v >> 8) & 255);
bytes.push(...Buffer.from('GIF89a', 'latin1')); u16(W); u16(H); bytes.push(0x80 | (7 << 4) | exp, 0, 0);
const table = new Array(tableN * 3).fill(0);
for (const [key, k] of colors) { table[k * 3] = key >> 16; table[k * 3 + 1] = (key >> 8) & 255; table[k * 3 + 2] = key & 255; }
bytes.push(...table);
bytes.push(0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0', 'latin1'), 0x03, 0x01, 0, 0, 0);   // loop forever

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

for (const f of frames) {
  bytes.push(0x21, 0xf9, 0x04, (2 << 2) | 1); u16(delay); bytes.push(0, 0);   // dispose to background, index 0 transparent
  bytes.push(0x2c); u16(0); u16(0); u16(W); u16(H); bytes.push(0);
  bytes.push(minCode);
  const data = lzw(f);
  for (let i = 0; i < data.length; i += 255) { const part = data.slice(i, i + 255); bytes.push(part.length, ...part); }
  bytes.push(0);
}
bytes.push(0x3b);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, Buffer.from(bytes));
console.log(`${out}: ${cols} frames of ${W}×${H} (${dir} row, cells ${cw}×${ch}, box +${x0}+${y0}), ${colors.size} colours, ${delay * 10} ms/frame, ${bytes.length} bytes`);
