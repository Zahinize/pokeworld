/**
 * Prints one composited frame of a sprite GIF as a colour-class map with pixel coordinates (B blue, P pink/red,
 * Y yellow, W white, K dark outline, k other, . transparent) and the frame's colours — to read a part's rows and
 * columns off when writing a rig for scripts/partsRig.mjs.
 *
 *   node scripts/gifAscii.mjs <sprite.gif> [frame=0]
 */
import { parseGIF, decompressFrames } from 'gifuct-js';
import { readFileSync } from 'node:fs';
const buf = readFileSync(process.argv[2]); const fi = +(process.argv[3] ?? 0);
const g = parseGIF(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)); const fr = decompressFrames(g, true);
const W = g.lsd.width, H = g.lsd.height; const c = new Uint8ClampedArray(W*H*4);
for (let i = 0; i <= fi; i++) { const f = fr[i]; const { top, left, width, height } = f.dims; for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const si = (y*width+x)*4, di = ((top+y)*W+left+x)*4; if (f.patch[si+3]) { c[di]=f.patch[si]; c[di+1]=f.patch[si+1]; c[di+2]=f.patch[si+2]; c[di+3]=255; } } if (f.disposalType === 2 && i < fi) { for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const di = ((top+y)*W+left+x)*4; c[di+3]=0; } } }
const cls = (r,g2,b) => { if (r+g2+b < 120) return 'K'; if (b > r+20 && b > g2) return 'B'; if (r > 200 && g2 > 200 && b > 200) return 'W'; if (r > 180 && g2 < 150 && b < 150) return 'P'; if (r > 150 && g2 > 120 && b < 140) return 'Y'; return 'k'; };
const pal = new Map();
let out = '    ' + Array.from({length: W}, (_, x) => x % 10).join('') + '\n';
for (let y = 0; y < H; y++) { let row = String(y).padStart(3) + ' '; for (let x = 0; x < W; x++) { const i = (y*W+x)*4; if (!c[i+3]) { row += '.'; continue; } const k = cls(c[i], c[i+1], c[i+2]); row += k; const key = `${k} #${[c[i],c[i+1],c[i+2]].map(v=>v.toString(16).padStart(2,'0')).join('')}`; pal.set(key, (pal.get(key)||0)+1); } out += row + '\n'; }
console.log(out); console.log([...pal.entries()].sort((a,b)=>b[1]-a[1]).map(([k,n])=>`${k}:${n}`).join('  '));
