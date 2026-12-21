/**
 * Records the trainers' lines for the two boat scenes (USER REQUEST 2026-12-22: three distinct teenage voices).
 *
 * Every line in src/data/trainerLines.ts is spoken by Kokoro-82M (Apache 2.0 — weights, voices and the kokoro-js
 * runner alike, so the clips may ship with the game), one voice per trainer, and written to
 * public/audio/voices/<scene>-<trainer>-<n>.m4a. A voice is made younger by speaking a little slower and playing the
 * result back a little faster: the pace comes out the same, the pitch a few percent higher.
 *
 * kokoro-js is NOT a dependency of the game. Install it anywhere outside the project and point KOKORO_DIR at it:
 *   mkdir ~/kokoro && cd ~/kokoro && npm init -y && npm i kokoro-js
 *   KOKORO_DIR=~/kokoro node scripts/buildTrainerVoices.mjs            (macOS: uses afconvert for the AAC encode)
 * The first run downloads the model (about 330 MB) into the library's own cache.
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { ARRIVAL_LINES, FINALE_LINES } = await import('../src/data/trainerLines.ts');

/** One voice per trainer: the Kokoro voice, the speaking pace (the model talks briskly; a little under 1 keeps a
 *  short line easy to follow), and how far the pitch is lifted. */
const CAST = {
  kai: { voice: 'am_puck', speed: 0.92, pitch: 1.07 },
  marin: { voice: 'af_heart', speed: 0.92, pitch: 1.05 },
  juno: { voice: 'af_bella', speed: 0.95, pitch: 1.1 },
};
const only = process.argv[2] ? new RegExp(process.argv[2]) : null;   // optional: a pattern for clip names (e.g. "^finale-kai", "-[01]$") to redo just those

const dir = process.env.KOKORO_DIR;
if (!dir) { console.error('Set KOKORO_DIR to a folder where kokoro-js is installed (see the header of this file).'); process.exit(1); }
const { KokoroTTS } = createRequire(join(resolve(dir), 'package.json'))('kokoro-js');
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' });

const out = join(root, 'public/audio/voices');
mkdirSync(out, { recursive: true });

/** Cut the silence off both ends (leaving a breath), and bring the peak to a common level. */
function tidy(x, sr) {
  const floor = 0.012, pad = Math.round(sr * 0.03);
  let a = 0, b = x.length - 1;
  while (a < b && Math.abs(x[a]) < floor) a++;
  while (b > a && Math.abs(x[b]) < floor) b--;
  a = Math.max(0, a - pad); b = Math.min(x.length - 1, b + pad * 2);
  const y = x.slice(a, b + 1);
  let peak = 0; for (const v of y) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? 0.89 / peak : 1, fade = Math.round(sr * 0.012);
  for (let i = 0; i < y.length; i++) y[i] *= g * Math.min(1, i / fade, (y.length - 1 - i) / fade);
  return y;
}
function wav(x, sr) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return b;
}

const rows = [];
for (const [scene, table] of [['arrival', ARRIVAL_LINES], ['finale', FINALE_LINES]]) {
  for (const [trainer, lines] of Object.entries(table)) {
    for (const [n, [speaker, text]] of lines.entries()) {
      const name = `${scene}-${trainer}-${n}`;
      if (only && !only.test(name)) continue;
      const c = CAST[speaker];
      const audio = await tts.generate(text, { voice: c.voice, speed: c.speed / c.pitch });
      const x = tidy(Float32Array.from(audio.audio), audio.sampling_rate);
      // declared at a higher rate than it was made at: played back, it runs faster and higher by `pitch`
      const sr = Math.round(audio.sampling_rate * c.pitch), tmp = join(out, `${name}.wav`), file = join(out, `${name}.m4a`);
      writeFileSync(tmp, wav(x, sr));
      execFileSync('afconvert', [tmp, file, '-f', 'm4af', '-d', 'aac@44100', '-b', '72000', '-q', '127']);
      rmSync(tmp);
      rows.push({ clip: name, speaker, seconds: +(x.length / sr).toFixed(2), kb: +(statSync(file).size / 1024).toFixed(1), text });
    }
  }
}
console.table(rows);
console.log(`longest ${Math.max(...rows.map((r) => r.seconds))} s · ${rows.reduce((s, r) => s + r.kb, 0).toFixed(0)} KB in ${rows.length} clips`);
