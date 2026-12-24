/** clipCheck — every drawn clip's first and last frame against its loop's rest frame (normal and shiny), the
 *  seamless-clip rule (2026-12-19). Pass a JSON list of [dex, 'idle'|'strike', shinyRestFrame]:
 *   node scripts/clipCheck.mjs '[["62","idle",18],["902","idle",0],["130","idle",0],["847","idle",0],["119","idle",18],["117","idle",12],["230","idle",14],["318","idle",0],["319","idle",38],["658","strike",34],["9","idle",71],["160","idle",34]]'
 *  A loopRemap clip's last frame is the loop frame before the rest frame (it hands over to the loop), not the rest frame —
 *  and so is a loop-mode rig's (Barraskewda, Kyogre): the third figure is the last frame against THAT loop frame.
 *  A sixth entry names a form folder (2026-12-24): ["382","idle",18,3,4,"primal"] checks idle/primal/ against primal/. */
import { parseGIF, decompressFrames } from 'gifuct-js';
import { readFileSync } from 'node:fs';
const load = (p) => { const g = parseGIF(readFileSync(p)); const W = g.lsd.width, H = g.lsd.height; let c = new Uint8ClampedArray(W*H*4); const out = []; let prev = null; for (const f of decompressFrames(g, true)) { if (prev && prev.disposalType === 2) { const d = prev.dims; for (let y = 0; y < d.height; y++) c.fill(0, ((d.top + y) * W + d.left) * 4, ((d.top + y) * W + d.left + d.width) * 4); } prev = f; const {left,top,width,height} = f.dims; for (let y=0;y<height;y++) for (let x=0;x<width;x++){const si=(y*width+x)*4, di=((top+y)*W+left+x)*4; if (f.patch[si+3]>0){c[di]=f.patch[si];c[di+1]=f.patch[si+1];c[di+2]=f.patch[si+2];c[di+3]=255;}} out.push(c.slice()); } return { W, H, frames: out }; };
// clip frame vs base frame, the clip canvas padded [sides, top]: compare the base frame placed at (sides, top)
const cmp = (clip, ci, base, bi, sides, top) => { let d = 0; for (let y = 0; y < base.H; y++) for (let x = 0; x < base.W; x++) { const a = (y*base.W+x)*4, b = ((y+top)*clip.W + x + sides)*4; const fa = base.frames[bi], fc = clip.frames[ci]; if ((fa[a+3]>0) !== (fc[b+3]>0) || (fa[a+3]>0 && (fa[a]!==fc[b]||fa[a+1]!==fc[b+1]||fa[a+2]!==fc[b+2]))) d++; } return d; };
for (const [id, variant, restFrame, sides, top, formName] of JSON.parse(process.argv[2])) {
  const form = formName ? formName + '/' : '';
  const dir = variant === 'strike' ? 'strike' : 'idle';
  for (const sh of ['', 'shiny/']) {
    const clip = load(`public/sprites/pokemon/${dir}/${form}${sh}${id}.gif`), base = load(`public/sprites/pokemon/${form}${sh}${id}.gif`);
    const rf = sh ? restFrame : 0, last = clip.frames.length - 1;
    const padS = (clip.W - base.W) / 2, padT = clip.H - base.H;
    console.log(`${form}${sh}${id} ${dir}: ${clip.frames.length}f ${clip.W}x${clip.H} (base ${base.W}x${base.H}, pad sides ${padS} top ${padT}) — first vs rest: ${cmp(clip, 0, base, rf, padS, padT)} px, last vs rest: ${cmp(clip, last, base, rf, padS, padT)} px, last vs the loop frame before rest: ${cmp(clip, last, base, (rf + base.frames.length - 1) % base.frames.length, padS, padT)} px`);
  }
}
