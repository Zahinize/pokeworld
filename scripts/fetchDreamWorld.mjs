#!/usr/bin/env node
/**
 * Vendor the Pokémon Dream World vector art the world-picker paintings use (USER FEEDBACK 2026-12-13): nine SVGs from
 * PokeAPI's sprite repository, written to public/sprites/dream/<id>.svg. Same provenance as every sprite we ship, so the
 * footer's "Pokémon sprites and data via PokeAPI" line covers them. Re-run only to refresh or add a Pokémon.
 *
 *   node scripts/fetchDreamWorld.mjs            (npm run art:worlds)
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const RAW = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/dream-world';
const OUT = path.join(ROOT, 'public/sprites/dream');

/** The painted trios: Sea World, Forest World, Volcanic Island. */
export const DREAM_ART = [
  { dex: 382, id: 'kyogre' }, { dex: 131, id: 'lapras' }, { dex: 130, id: 'gyarados' },
  { dex: 251, id: 'celebi' }, { dex: 254, id: 'sceptile' }, { dex: 470, id: 'leafeon' },
  { dex: 383, id: 'groudon' }, { dex: 6, id: 'charizard' }, { dex: 157, id: 'typhlosion' },
];

await fs.mkdir(OUT, { recursive: true });
for (const { dex, id } of DREAM_ART) {
  const res = await fetch(`${RAW}/${dex}.svg`);
  if (!res.ok) { console.error(`${id} (#${dex}): HTTP ${res.status}`); process.exitCode = 1; continue; }
  const svg = await res.text();
  if (!/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg/i.test(svg)) { console.error(`${id}: not an SVG`); process.exitCode = 1; continue; }
  await fs.writeFile(path.join(OUT, `${id}.svg`), svg);
  console.log(`${id}.svg  ${(svg.length / 1024).toFixed(0)} KB`);
}
