/** Cut one direction row out of a PMD Sprite Collab <Anim>-Anim.png into a GIF, for reference viewing with
 *  gifFrames.mjs (the PMD art is reference only — every in-game clip is cut from the Showdown sprite).
 *  Usage: node scripts/pmdRow.mjs sheet.png <cols> <rows> <row> out.gif   (rows: 0 down … 2 right … 6 left) */
import { readFileSync, writeFileSync } from 'node:fs';
import { decodePng } from './lib/png.mjs';
import { encodeGif } from './lib/gif.mjs';
const [, , src, colsS, rowsS, rowS, out] = process.argv;
const png = decodePng(readFileSync(src)), cols = +colsS, rows = +rowsS, row = +rowS;
const cw = Math.floor(png.width / cols), chh = Math.floor(png.height / rows);
const frames = [];
for (let c = 0; c < cols; c++) {
  const f = new Uint8ClampedArray(cw * chh * 4);
  for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) { const si = ((row * chh + y) * png.width + c * cw + x) * 4, di = (y * cw + x) * 4; for (let k = 0; k < 4; k++) f[di + k] = png.data[si + k]; }
  frames.push(f);
}
const { buf, colours } = encodeGif(cw, chh, frames, 8);
writeFileSync(out, buf);
console.log(`wrote ${out}: ${cols} frames ${cw}×${chh}, ${colours} colours`);
