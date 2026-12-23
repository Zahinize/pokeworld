/**
 * Builds the trainers' web models: data/models-src/<base>.vrm → public/models/trainers/<id>.vrm.
 * The bases are VRoid's CC0 sample avatars (each file's VRM meta carries licenseName "CC0"), fetched from
 * https://github.com/madjin/vrm-samples/tree/master/vroid/beta into the git-ignored data/models-src/.
 * A base is 15–19 MB, mostly 2048 px textures the game never needs at that size: this script re-packs the GLB with
 * each image resampled to a web size (the thumbnail and the normal maps to a few pixels — the toon look does not use
 * them), leaving every mesh, bone, expression and spring bone untouched. Colours and outfits are applied at load
 * (src/data/trainerStyles.ts), so the file stays the plain base.
 *
 *
 * Performance pass (2026-12-24) — two more things, both lossless:
 *  - FACE SHAPES. A VRoid face carries 39-41 morph targets (2.2 MB per file); the game drives three expressions —
 *    blink, happy, sad (trainerVrm.ts `apply`), VRM 0's `blink`, `joy`, `sorrow`. Only the targets those bind are
 *    kept; the other expressions stay defined but bind nothing. Add a preset to KEEP_PRESETS before using it in game.
 *  - TEXTURES. Each PNG is re-encoded as lossless WebP when ImageMagick is there to do it AND the decoded pixels
 *    come back byte for byte the same, colour under transparent pixels included; otherwise the PNG stays.
 * Unreferenced accessors and buffer views are dropped from the re-packed file.
 *
 * macOS only (uses `sips` to resample).   node scripts/buildTrainerModels.mjs [--prefix cand-] [--png]
 *   --prefix  writes <prefix><id>.vrm beside the shipped files (for the parity check, pwPerf.trainerParity)
 *   --png     keeps the textures as PNG
 */
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const BASES = { kai: 'Sakurada_Fumiriya', marin: 'Sendagaya_Shino', juno: 'Sendagaya_Shibu' };
/** The longest side an image keeps, by what it is (first match wins). */
const LIMITS = [[/Thumbnail/, 32], [/_nml$/, 32], [/Body_00$/, 1024], [/Tops_/, 1024], [/Bottoms_/, 512], [/Shoes_/, 256], [/Face_00$/, 1024], [/EyeIris/, 512], [/EyeWhite|EyeHighlight|EyeExtra/, 512], [/Hair/, 512], [/./, 512]];
const limitOf = (name) => LIMITS.find(([re]) => re.test(name))[1];
/** The VRM 0 expression presets the game drives (blink / happy / sad in trainerVrm.ts). */
const KEEP_PRESETS = new Set(['blink', 'joy', 'sorrow']);
const args = process.argv.slice(2);
const prefix = args.includes('--prefix') ? args[args.indexOf('--prefix') + 1] : '';
const MAGICK = args.includes('--png') ? null : ['/opt/ImageMagick/bin/convert', '/opt/homebrew/bin/magick', '/usr/local/bin/magick'].find((f) => existsSync(f)) ?? null;
const rgba = (file) => execFileSync(MAGICK, [file, '-depth', '8', 'rgba:-'], { maxBuffer: 1 << 28 });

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
  let resampled = 0, webp = 0, saved = 0;
  json.images.forEach((im, i) => {
    const v = json.bufferViews[im.bufferView], bytes = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20), lim = limitOf(im.name ?? '');
    const a = path.join(tmp, `${id}-${i}.png`), b = path.join(tmp, `${id}-${i}-s.png`), c = path.join(tmp, `${id}-${i}.webp`);
    writeFileSync(a, bytes);
    let png = a;
    if (Math.max(w, h) > lim) { execFileSync('sips', ['-Z', String(lim), a, '--out', b], { stdio: 'ignore' }); png = b; replaced.set(im.bufferView, readFileSync(b)); resampled++; }
    // lossless WebP, kept only when it decodes to exactly the PNG's pixels and is smaller
    if (MAGICK) {
      try {
        execFileSync(MAGICK, [png, '-define', 'webp:lossless=true', '-define', 'webp:exact=true', '-define', 'webp:method=6', c], { stdio: 'ignore' });
        const out = readFileSync(c), was = replaced.get(im.bufferView) ?? bytes;
        if (out.length < was.length && rgba(png).equals(rgba(c))) { replaced.set(im.bufferView, out); im.mimeType = 'image/webp'; webp++; saved += was.length - out.length; }
      } catch { /* this one stays a PNG */ }
    }
  });

  // face shapes: keep the morph targets the kept expressions bind, re-point the binds, empty the other expressions
  const vrm0 = json.extensions?.VRM?.blendShapeMaster?.blendShapeGroups ?? [];
  const keepOf = new Map();   // mesh index → Set of kept target indices
  for (const g of vrm0) if (KEEP_PRESETS.has(g.presetName)) for (const bd of g.binds ?? []) { if (!keepOf.has(bd.mesh)) keepOf.set(bd.mesh, new Set()); keepOf.get(bd.mesh).add(bd.index); }
  const remapOf = new Map(); let dropped = 0;
  json.meshes.forEach((m, mi) => {
    const keep = [...(keepOf.get(mi) ?? [])].sort((x, y) => x - y);
    remapOf.set(mi, new Map(keep.map((old, n) => [old, n])));
    const pick = (arr) => keep.map((k) => arr[k]);
    for (const p of m.primitives) {
      if (!p.targets) continue;
      dropped += p.targets.length - keep.length;
      if (keep.length) { p.targets = pick(p.targets); if (p.extras?.targetNames) p.extras.targetNames = pick(p.extras.targetNames); }
      else { delete p.targets; if (p.extras) delete p.extras.targetNames; }
    }
    if (m.weights) { if (keep.length) m.weights = pick(m.weights); else delete m.weights; }
    if (m.extras?.targetNames) { if (keep.length) m.extras.targetNames = pick(m.extras.targetNames); else delete m.extras.targetNames; }
  });
  for (const g of vrm0) g.binds = KEEP_PRESETS.has(g.presetName) ? (g.binds ?? []).filter((bd) => remapOf.get(bd.mesh)?.has(bd.index)).map((bd) => ({ ...bd, index: remapOf.get(bd.mesh).get(bd.index) })) : [];

  // drop what nothing references any more: accessors first, then buffer views
  {
    const usedAcc = new Set();
    for (const m of json.meshes) for (const p of m.primitives) {
      for (const v of Object.values(p.attributes)) usedAcc.add(v);
      if (p.indices !== undefined) usedAcc.add(p.indices);
      for (const t of p.targets ?? []) for (const v of Object.values(t)) usedAcc.add(v);
    }
    for (const sk of json.skins ?? []) if (sk.inverseBindMatrices !== undefined) usedAcc.add(sk.inverseBindMatrices);
    for (const an of json.animations ?? []) for (const sm of an.samplers ?? []) { usedAcc.add(sm.input); usedAcc.add(sm.output); }
    const accMap = new Map(); json.accessors = json.accessors.filter((_, i) => usedAcc.has(i) && (accMap.set(i, accMap.size), true));
    const fix = (o) => { for (const k of Object.keys(o)) o[k] = accMap.get(o[k]); };
    for (const m of json.meshes) for (const p of m.primitives) { fix(p.attributes); if (p.indices !== undefined) p.indices = accMap.get(p.indices); for (const t of p.targets ?? []) fix(t); }
    for (const sk of json.skins ?? []) if (sk.inverseBindMatrices !== undefined) sk.inverseBindMatrices = accMap.get(sk.inverseBindMatrices);
    for (const an of json.animations ?? []) for (const sm of an.samplers ?? []) { sm.input = accMap.get(sm.input); sm.output = accMap.get(sm.output); }
    const usedView = new Set();
    for (const ac of json.accessors) { if (ac.bufferView !== undefined) usedView.add(ac.bufferView); if (ac.sparse) throw new Error('sparse accessors are not handled'); }
    for (const im of json.images) if (im.bufferView !== undefined) usedView.add(im.bufferView);
    const viewMap = new Map(), kept = [];
    json.bufferViews.forEach((v, i) => { if (usedView.has(i)) { viewMap.set(i, kept.length); kept.push({ v, was: i }); } });
    for (const ac of json.accessors) if (ac.bufferView !== undefined) ac.bufferView = viewMap.get(ac.bufferView);
    for (const im of json.images) if (im.bufferView !== undefined) im.bufferView = viewMap.get(im.bufferView);
    const moved = new Map(); for (const [was, data] of replaced) if (viewMap.has(was)) moved.set(viewMap.get(was), data);
    replaced.clear(); for (const [k, v] of moved) replaced.set(k, v);
    json.bufferViews = kept.map((x) => x.v);
  }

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
  writeFileSync(path.join(root, 'public/models/trainers', `${prefix}${id}.vrm`), out);
  console.log(`${prefix}${id}: ${base}  ${(src.length / 1e6).toFixed(1)} MB → ${(out.length / 1e6).toFixed(2)} MB  (${resampled} images resampled, ${webp}/${json.images.length} as lossless WebP saving ${(saved / 1e6).toFixed(2)} MB, ${dropped} unused face-shape targets dropped, licence ${json.extensions?.VRM?.meta?.licenseName})`);
}
rmSync(tmp, { recursive: true, force: true });
