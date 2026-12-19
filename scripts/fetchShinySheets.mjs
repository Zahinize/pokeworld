#!/usr/bin/env node
/**
 * Vendor the Showdown SHINY sheets (front + back) for every species in src/data/species.ts that lacks one, from the
 * PokeAPI sprites mirror — the same source and paths as the normal sheets. Writes public/sprites/pokemon/shiny/<dex>.gif
 * and public/sprites/pokemon/back/shiny/<dex>.gif; skips files already present; reports the dex numbers the mirror has
 * no shiny for (those species must not roll shiny — see NO_SHINY_SHEET in src/data/species.ts).
 *   node scripts/fetchShinySheets.mjs            (2026-12-20: shiny reef wilds, USER REQUEST)
 */
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../src/data/species.ts', import.meta.url), 'utf8');
const dexes = [...src.matchAll(/dexId: (\d+)/g)].map((m) => +m[1]);
const BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown';
const jobs = [];
for (const d of dexes) {
  jobs.push({ url: `${BASE}/shiny/${d}.gif`, out: `public/sprites/pokemon/shiny/${d}.gif`, d, side: 'front' });
  jobs.push({ url: `${BASE}/back/shiny/${d}.gif`, out: `public/sprites/pokemon/back/shiny/${d}.gif`, d, side: 'back' });
}
const todo = jobs.filter((j) => !fs.existsSync(j.out));
let i = 0; const missing = [], got = [];
async function worker() {
  while (i < todo.length) {
    const j = todo[i++];
    const r = await fetch(j.url, { headers: { 'User-Agent': 'sprite-tools/1.0' } });
    if (!r.ok) { missing.push(`${j.d}:${j.side}:${r.status}`); continue; }
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.subarray(0, 3).toString() !== 'GIF') { missing.push(`${j.d}:${j.side}:not-a-gif`); continue; }
    fs.writeFileSync(j.out, buf); got.push(`${j.d}:${j.side}:${buf.length}`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
console.log(`fetched ${got.length} of ${todo.length} (${jobs.length - todo.length} already present)`);
console.log('bytes:', got.reduce((n, g) => n + +g.split(':')[2], 0));
console.log('missing:', missing.length ? missing.join(' ') : 'none');
