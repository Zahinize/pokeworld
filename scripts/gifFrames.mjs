/**
 * Dumps frames of a sprite GIF as magnified PNGs (checkerboard under transparency, a pixel grid at 8× and up) plus a
 * contact sheet of every 4th frame — for cutting a parts rig (scripts/partsRig.mjs) or checking one.
 *
 *   node scripts/gifFrames.mjs <sprite.gif> <outDir> [scale=8] [frames=0,20,40 or -] [contactStep=4] [contactScale=2]
 */
import { parseGIF, decompressFrames } from 'gifuct-js';
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const [,, src, outDir, scaleArg = '8'] = process.argv; const S = +scaleArg;
const buf = readFileSync(src);
const g = parseGIF(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const frames = decompressFrames(g, true);
const W = g.lsd.width, H = g.lsd.height;
let canvas = new Uint8ClampedArray(W * H * 4), prev = null;
const full = [];
for (const f of frames) {
  if (f.disposalType === 3 && prev) canvas = prev.slice();
  prev = canvas.slice();
  const { top, left, width, height } = f.dims;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const si = (y * width + x) * 4, di = ((top + y) * W + left + x) * 4;
    if (f.patch[si + 3]) { canvas[di] = f.patch[si]; canvas[di+1] = f.patch[si+1]; canvas[di+2] = f.patch[si+2]; canvas[di+3] = 255; }
  }
  full.push(canvas.slice());
  if (f.disposalType === 2) { const c = canvas; for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const di = ((top + y) * W + left + x) * 4; c[di] = c[di+1] = c[di+2] = c[di+3] = 0; } }
}
const crc32 = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }; })();
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const chunk = (name, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const nd = Buffer.concat([Buffer.from(name, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(nd)); return Buffer.concat([len, nd, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function upscale(rgba, w, h, s, grid) {
  const out = new Uint8ClampedArray(w * s * h * s * 4);
  for (let y = 0; y < h * s; y++) for (let x = 0; x < w * s; x++) { const si = ((y / s | 0) * w + (x / s | 0)) * 4, di = (y * w * s + x) * 4; out[di] = rgba[si]; out[di+1] = rgba[si+1]; out[di+2] = rgba[si+2]; out[di+3] = rgba[si+3]; if (!rgba[si+3]) { const chk = (((x / s | 0) + (y / s | 0)) & 1) ? 200 : 240; out[di] = out[di+1] = out[di+2] = chk; out[di+3] = 255; } if (grid && (x % s === 0 || y % s === 0)) { out[di] = out[di] * 0.7 | 0; out[di+1] = out[di+1] * 0.7 | 0; out[di+2] = out[di+2] * 0.7 | 0; } }
  return out;
}
const pick = process.argv[5] && process.argv[5] !== "-" ? process.argv[5].split(',').map(Number) : [0];
for (const i of pick) writeFileSync(`${outDir}/f${i}.png`, png(W * S, H * S, upscale(full[i], W, H, S, S >= 8)));
// contact sheet of every 4th frame at 2x
const step = +(process.argv[6] ?? 4), n = Math.ceil(full.length / step), cols = Math.min(n, 10), rows = Math.ceil(n / cols), s2 = +(process.argv[7] ?? 2);
const sheet = new Uint8ClampedArray(cols * W * s2 * rows * H * s2 * 4);
for (let k = 0; k < n; k++) { const up = upscale(full[k * step], W, H, s2, false); const cx = (k % cols) * W * s2, cy = (k / cols | 0) * H * s2; for (let y = 0; y < H * s2; y++) for (let x = 0; x < W * s2; x++) { const si = (y * W * s2 + x) * 4, di = ((cy + y) * cols * W * s2 + cx + x) * 4; sheet.set(up.subarray(si, si + 4), di); } }
writeFileSync(`${outDir}/contact.png`, png(cols * W * s2, rows * H * s2, sheet));
console.log('frames', full.length, W, H);
