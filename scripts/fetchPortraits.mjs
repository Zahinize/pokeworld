#!/usr/bin/env node
/**
 * Vendor the PMD Sprite Collab PORTRAITS (40×40 faces) for every species in src/data/species.ts, normal and shiny,
 * in the emotions the leaderboard uses, plus the artist credits the CC BY-NC 4.0 license asks for.
 *
 *   node scripts/fetchPortraits.mjs            (npm run portraits)
 *
 * Source: https://github.com/PMDCollab/SpriteCollab (mirrored by jsDelivr), portrait/<dex4>/<Emotion>.png and
 * portrait/<dex4>/0000/0001/<Emotion>.png for the shiny form; artists in portrait/<dex4>/credits.txt, names in
 * credit_names.txt. Writes public/portraits/<dex>/[shiny/]<Emotion>.png, src/data/portraitManifest.ts
 * (a TS module: which emotions exist per dex, { n: [...], s: [...] }) and public/portraits/CREDITS.md. Missing files are skipped —
 * not every species has every emotion; the client falls back to Normal, then to the plain form, then to the sprite.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const CDN = 'https://cdn.jsdelivr.net/gh/PMDCollab/SpriteCollab@master';
const RAW = 'https://raw.githubusercontent.com/PMDCollab/SpriteCollab/master';
export const EMOTIONS = ['Normal', 'Happy', 'Joyous', 'Determined'];
const OUT = path.join(ROOT, 'public/portraits');
const MANIFEST = path.join(ROOT, 'src/data/portraitManifest.ts');

const src = await fs.readFile(path.join(ROOT, 'src/data/species.ts'), 'utf8');
const seen = new Map();
for (const m of src.matchAll(/id: '([a-z0-9-]+)', name: '((?:[^'\\]|\\.)*)', dexId: (\d+)/g)) {
  const dex = +m[3];
  if (!seen.has(dex)) seen.set(dex, { id: m[1], name: m[2].replace(/\\'/g, "'"), dex });
}
const species = [...seen.values()].sort((a, b) => a.dex - b.dex);
console.log(`${species.length} species`);

const dex4 = (n) => String(n).padStart(4, '0');
async function get(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { if (attempt === 2) throw e; await new Promise((res) => setTimeout(res, 800 * (attempt + 1))); }
  }
  return null;
}

// a small pool: ~100 species × 2 forms × 4 emotions + credits
const jobs = [];
const manifest = {};
const credits = {};
for (const sp of species) {
  manifest[sp.dex] = { n: [], s: [] };
  for (const shiny of [false, true]) {
    for (const emo of EMOTIONS) {
      jobs.push(async () => {
        const rel = `portrait/${dex4(sp.dex)}/${shiny ? '0000/0001/' : ''}${emo}.png`;
        const buf = await get(`${CDN}/${rel}`);
        if (!buf) return;
        const dir = path.join(OUT, String(sp.dex), shiny ? 'shiny' : '');
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, `${emo}.png`), buf);
        manifest[sp.dex][shiny ? 's' : 'n'].push(emo);
      });
    }
  }
  jobs.push(async () => {
    const txt = await get(`${RAW}/portrait/${dex4(sp.dex)}/credits.txt`);
    if (txt) credits[sp.dex] = txt.toString('utf8');
  });
}
let next = 0, done = 0;
async function worker() {
  while (next < jobs.length) {
    const j = jobs[next++];
    try { await j(); } catch (e) { console.error(String(e)); }
    if (++done % 100 === 0) console.log(`${done}/${jobs.length}`);
  }
}
await Promise.all(Array.from({ length: 8 }, worker));

// artist names: credit_names.txt is "Name \t Discord \t Contact"
const names = new Map();
const cn = await get(`${RAW}/credit_names.txt`);
for (const line of cn.toString('utf8').split('\n').slice(1)) {
  const [name, discord, contact] = line.split('\t');
  if (discord) names.set(discord.trim(), { name: (name || discord).trim(), contact: (contact || '').trim() });
}
// credits.txt rows: "date \t <@!id>|CHUNSOFT \t CUR|OLD \t set \t emotions" — current artists, deduped per species
const lines = [
  '# Pokémon portrait credits',
  '',
  'The Pokémon faces on the leaderboard (`/portraits/<dex>/…png`) come from the **PMD Sprite Collab**',
  '(https://sprites.pmdcollab.org/, repository https://github.com/PMDCollab/SpriteCollab), used under the',
  '**CC BY-NC 4.0** license (https://creativecommons.org/licenses/by-nc/4.0/). PokeWorld is free and non-commercial.',
  'Artists per species, as listed in each portrait set\'s credits.txt at the time of vendoring:',
  '',
];
for (const sp of species) {
  const raw = credits[sp.dex];
  if (!raw) continue;
  const artists = new Map();
  for (const row of raw.split('\n')) {
    const cols = row.split('\t');
    if (cols.length < 3) continue;
    const who = cols[1].trim(), status = cols[2].trim();
    if (status !== 'CUR') continue;
    const n = names.get(who) ?? { name: who === 'CHUNSOFT' ? 'Spike Chunsoft' : who.replace(/^<@!?(\d+)>$/, 'Discord user $1'), contact: '' };
    artists.set(n.name, n.contact);
  }
  if (!artists.size) continue;
  lines.push(`- **#${sp.dex} ${sp.name}** — ${[...artists].map(([n, c]) => (c && /^https?:/.test(c) ? `[${n}](${c})` : n)).join(', ')}`);
}
await fs.mkdir(OUT, { recursive: true });
await fs.writeFile(path.join(OUT, 'CREDITS.md'), lines.join('\n') + '\n');
for (const k of Object.keys(manifest)) { manifest[k].n.sort(); manifest[k].s.sort(); if (!manifest[k].n.length && !manifest[k].s.length) delete manifest[k]; }
await fs.writeFile(MANIFEST, `/** GENERATED by scripts/fetchPortraits.mjs — which PMD Sprite Collab portrait emotions exist per dex id (n: normal, s: shiny). */\nexport const PORTRAITS: Record<string, { n: string[]; s: string[] }> = ${JSON.stringify(manifest)};\n`);
const have = Object.values(manifest);
console.log(`portraits: ${have.length} species with files; Normal for ${have.filter((m) => m.n.includes('Normal')).length}, shiny Normal for ${have.filter((m) => m.s.includes('Normal')).length}; all four emotions for ${have.filter((m) => m.n.length === 4).length}; credits for ${Object.keys(credits).length}`);
