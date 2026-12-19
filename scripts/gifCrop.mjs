/** gifCrop — a zoomed crop of one frame with a pixel grid and red ticks every five source pixels (for tracing rig parts).
 *   node scripts/gifCrop.mjs <gif> <frame> <x0> <y0> <x1> <y1> <scale> <out.png>        (2026-12-19) */
import { parseGIF, decompressFrames } from 'gifuct-js';
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const crc32 = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }; })();
function encodePng(w, h, rgba) {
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
const [file, fi, x0, y0, x1, y1, scale, out] = process.argv.slice(2);
const g = parseGIF(readFileSync(file)); const W = g.lsd.width, H = g.lsd.height;
let c = new Uint8ClampedArray(W*H*4); const fr = decompressFrames(g, true);
for (let i = 0; i <= +fi; i++) { const f = fr[i]; if (f.disposalType === 2) c = new Uint8ClampedArray(W*H*4); const {left,top,width,height}=f.dims; for (let y=0;y<height;y++) for (let x=0;x<width;x++){const si=(y*width+x)*4, di=((top+y)*W+left+x)*4; if (f.patch[si+3]>0){c[di]=f.patch[si];c[di+1]=f.patch[si+1];c[di+2]=f.patch[si+2];c[di+3]=255;}} }
const S = +scale, cw = (+x1 - +x0 + 1), chh = (+y1 - +y0 + 1), OW = cw * S, OH = chh * S, o = new Uint8ClampedArray(OW * OH * 4);
for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
  const sx = +x0 + Math.floor(x / S), sy = +y0 + Math.floor(y / S), si = (sy * W + sx) * 4, di = (y * OW + x) * 4;
  const grid = (x % S === 0 || y % S === 0) && S >= 6;   // faint pixel grid
  const chk = ((Math.floor(x / S) + Math.floor(y / S)) & 1) ? 200 : 230;
  if (c[si + 3]) { o[di] = c[si]; o[di + 1] = c[si + 1]; o[di + 2] = c[si + 2]; } else { o[di] = o[di + 1] = o[di + 2] = chk; }
  if (grid) { o[di] = o[di] * 0.8; o[di + 1] = o[di + 1] * 0.8; o[di + 2] = o[di + 2] * 0.8; }
  o[di + 3] = 255;
  // every 5th source column/row darker tick at the top/left edge
  if ((sx % 5 === 0 && x % S === 0 && y < S) || (sy % 5 === 0 && y % S === 0 && x < S)) { o[di] = 255; o[di + 1] = 0; o[di + 2] = 0; }
}
writeFileSync(out, encodePng(OW, OH, o));
console.log('wrote', out, OW, OH, 'origin', x0, y0, 'scale', S);
