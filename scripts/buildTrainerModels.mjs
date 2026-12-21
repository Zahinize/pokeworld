/**
 * Builds the trainers' web models: data/models-src/<base>.vrm → public/models/trainers/<id>.vrm.
 * The bases are VRoid's CC0 sample avatars (each file's VRM meta carries licenseName "CC0"), fetched from
 * https://github.com/madjin/vrm-samples/tree/master/vroid/beta into the git-ignored data/models-src/.
 * A base is 15–19 MB, mostly 2048 px textures the game never needs at that size: this script re-packs the GLB with
 * each image resampled to a web size (the thumbnail and the normal maps to a few pixels — the toon look does not use
 * them), leaving every mesh, bone, expression and spring bone untouched. Colours and outfits are applied at load
 * (src/data/trainerStyles.ts), so the file stays the plain base.
 *
 * macOS only (uses `sips` to resample).   node scripts/buildTrainerModels.mjs
 */
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const BASES = { kai: 'Sakurada_Fumiriya', marin: 'Sendagaya_Shino', juno: 'Sendagaya_Shibu' };
/** The longest side an image keeps, by what it is (first match wins). */
const LIMITS = [[/Thumbnail/, 32], [/_nml$/, 32], [/Body_00$/, 1024], [/Tops_/, 1024], [/Bottoms_/, 512], [/Shoes_/, 256], [/Face_00$/, 1024], [/EyeIris/, 512], [/EyeWhite|EyeHighlight|EyeExtra/, 512], [/Hair/, 512], [/./, 512]];
const limitOf = (name) => LIMITS.find(([re]) => re.test(name))[1];

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const tmp = mkdtempSync(path.join(tmpdir(), 'pw-trainers-'));
mkdirSync(path.join(root, 'public/models/trainers'), { recursive: true });

for (const [id, base] of Object.entries(BASES)) {
  const src = readFileSync(path.join(root, 'data/models-src', `${base}.vrm`));
  if (src.toString('ascii', 0, 4) !== 'glTF') throw new Error(`${base}: not a GLB`);
  const jsonLen = src.readUInt32LE(12);
  const json = JSON.parse(src.toString('utf8', 20, 20 + jsonLen));
  const binStart = 20 + jsonLen + 8, bin = src.subarray(binStart, binStart + src.readUInt32LE(20 + jsonLen));

  // resample the images
  const replaced = new Map();   // bufferView index → new bytes
  json.images.forEach((im, i) => {
    const v = json.bufferViews[im.bufferView], bytes = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20), lim = limitOf(im.name ?? '');
    if (Math.max(w, h) <= lim) return;
    const a = path.join(tmp, `${id}-${i}.png`), b = path.join(tmp, `${id}-${i}-s.png`);
    writeFileSync(a, bytes);
    execFileSync('sips', ['-Z', String(lim), a, '--out', b], { stdio: 'ignore' });
    replaced.set(im.bufferView, readFileSync(b));
  });

  // re-pack the binary chunk: every view in its old order, 4-byte aligned
  const order = json.bufferViews.map((v, i) => ({ v, i })).sort((p, q) => (p.v.byteOffset ?? 0) - (q.v.byteOffset ?? 0));
  const parts = []; let at = 0;
  for (const { v, i } of order) {
    const data = replaced.get(i) ?? bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const pad = (4 - (at % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); at += pad; }
    v.byteOffset = at; v.byteLength = data.length; parts.push(data); at += data.length;
  }
  { const pad = (4 - (at % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); at += pad; } }
  json.buffers[0].byteLength = at;
  const newBin = Buffer.concat(parts);
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const head = Buffer.alloc(12); head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + newBin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.write('JSON', 4, 'ascii');
  const bh = Buffer.alloc(8); bh.writeUInt32LE(newBin.length, 0); bh.write('BIN\0', 4, 'ascii');
  const out = Buffer.concat([head, jh, js, bh, newBin]);
  writeFileSync(path.join(root, 'public/models/trainers', `${id}.vrm`), out);
  console.log(`${id}: ${base}  ${(src.length / 1e6).toFixed(1)} MB → ${(out.length / 1e6).toFixed(1)} MB  (${replaced.size} images resampled, licence ${json.extensions?.VRM?.meta?.licenseName})`);
}
rmSync(tmp, { recursive: true, force: true });
