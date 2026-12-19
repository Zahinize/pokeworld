/** gifRuns — a frame as colour runs with exact column indices, one char per exact colour (for tracing rig parts).
 *   node scripts/gifRuns.mjs <gif> <frame> <x0> <y0> <x1> <y1>        (2026-12-19) */
import { parseGIF, decompressFrames } from 'gifuct-js';
import { readFileSync } from 'node:fs';
const [file, fi, x0, y0, x1, y1] = process.argv.slice(2);
const g = parseGIF(readFileSync(file)); const W = g.lsd.width, H = g.lsd.height;
let c = new Uint8ClampedArray(W*H*4); const fr = decompressFrames(g, true);
for (let i = 0; i <= +fi; i++) { const f = fr[i]; if (f.disposalType === 2) c = new Uint8ClampedArray(W*H*4); const {left,top,width,height}=f.dims; for (let y=0;y<height;y++) for (let x=0;x<width;x++){const si=(y*width+x)*4, di=((top+y)*W+left+x)*4; if (f.patch[si+3]>0){c[di]=f.patch[si];c[di+1]=f.patch[si+1];c[di+2]=f.patch[si+2];c[di+3]=255;}} }
const pal = new Map(); const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef';
const ch = (x, y) => { const i = (y*W+x)*4; if (!c[i+3]) return '.'; const hex = '#' + [c[i],c[i+1],c[i+2]].map(v=>v.toString(16).padStart(2,'0')).join(''); if (!pal.has(hex)) pal.set(hex, chars[pal.size]); return pal.get(hex); };
for (let y = +y0; y <= +y1; y++) { let out = String(y).padStart(3) + ':'; let run = null; for (let x = +x0; x <= +x1 + 1; x++) { const k = x <= +x1 ? ch(x, y) : null; if (run && run.k === k) { run.x1 = x; continue; } if (run && run.k !== '.') out += ` ${run.k}${run.x0}${run.x1 > run.x0 ? '-' + run.x1 : ''}`; run = { k, x0: x, x1: x }; } console.log(out); }
console.log([...pal].map(([h,ch]) => `${ch}=${h}`).join('  '));
