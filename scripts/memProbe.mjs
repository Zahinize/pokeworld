/**
 * The game's real memory, measured the way Chrome's tab card measures it (memory pass, 2026-12-24 — USER REPORT:
 * the tab card said "Using heavy RAM: 903 MB").
 *
 * Launches the installed Chrome with a throwaway profile, plays the game through fixed checkpoints over the DevTools
 * protocol, and reads each Chrome process's PHYSICAL FOOTPRINT with macOS `footprint` — the figure the tab card
 * shows for the page's own process. Nothing here ships: no dependency (Node's built-in WebSocket), no game code.
 *
 *   npm run mem                 production build (made into node_modules/.cache/dist-mem with the console handles
 *                               on — VITE_DEV_HOOKS=1, see src/devHooks.ts) served by `vite preview`
 *   npm run mem -- --dev        the dev server already running on :5173 (what a developer's tab looks like)
 *   npm run mem -- --url <u>    any other address serving a build with the handles
 *   --heap                      also take a heap snapshot at "Level 1, playing" and list its biggest holders
 *   --landing                   only the landing page, read at 8 s, 30 s and 60 s (does it settle?)
 *   --headed                    show the browser window (default: headless)
 *   --label <text>              a name for the run in the output
 *
 * Every checkpoint is read after a forced garbage collection and a settle, so two runs compare like for like.
 * macOS only (`/usr/bin/footprint`).
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333, PREVIEW_PORT = 4174;
const dev = flag('--dev');
let url = opt('--url', dev ? 'http://localhost:5173/' : `http://localhost:${PREVIEW_PORT}/`);
const label = opt('--label', dev ? 'dev server' : 'production build');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kids = [];
const cleanup = () => { for (const k of kids) { try { k.kill('SIGTERM'); } catch { /* gone */ } } };
process.on('exit', cleanup); process.on('SIGINT', () => { cleanup(); process.exit(130); });

if (!existsSync(CHROME)) { console.error('Google Chrome is not installed at', CHROME); process.exit(1); }

// ---- the build under test ---------------------------------------------------------------------------------------
if (!dev && !args.includes('--url')) {
  const out = path.join(root, 'node_modules/.cache/dist-mem');
  console.log('Building the production bundle (with the console handles) …');
  execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, VITE_DEV_HOOKS: '1' } });
  const srv = spawn('npx', ['vite', 'preview', '--outDir', out, '--port', String(PREVIEW_PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
  kids.push(srv);
}
for (let i = 0; ; i++) {
  try { if ((await fetch(url)).ok) break; } catch { /* not up yet */ }
  if (i > 60) { console.error(`Nothing is serving ${url}${dev ? ' — start the dev server first' : ''}`); process.exit(1); }
  await sleep(500);
}

// ---- Chrome ---------------------------------------------------------------------------------------------------------
const profile = mkdtempSync(path.join(tmpdir(), 'pw-mem-'));
const chrome = spawn(CHROME, [
  `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, '--no-first-run', '--no-default-browser-check', '--window-size=1440,900',
  '--autoplay-policy=no-user-gesture-required', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
  '--disable-extensions', '--mute-audio', ...(flag('--headed') ? [] : ['--headless=new']), 'about:blank',
], { stdio: 'ignore' });
kids.push(chrome);
process.on('exit', () => { try { rmSync(profile, { recursive: true, force: true }); } catch { /* still locked */ } });

let wsUrl = '';
for (let i = 0; i < 80 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(250); } }
if (!wsUrl) { console.error('Chrome did not open its DevTools port'); process.exit(1); }
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0; const waiting = new Map(); const chunks = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === 'HeapProfiler.addHeapSnapshotChunk') { chunks.push(m.params.chunk); return; }
  const w = waiting.get(m.id); if (!w) return;
  waiting.delete(m.id);
  if (m.error) w.reject(new Error(`${w.method}: ${m.error.message}`)); else w.resolve(m.result);
};
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject, method }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });

const { targetInfos } = await send('Target.getTargets');
const page = targetInfos.find((t) => t.type === 'page');
const { sessionId } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
const P = (method, params) => send(method, params, sessionId);
await P('Page.enable'); await P('Runtime.enable');

/** Run JavaScript in the page; a thrown error or a rejected promise fails the probe with its message. */
async function js(expression) {
  const r = await P('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result.value;
}
async function until(expression, seconds, what) {
  for (let i = 0; i < seconds * 4; i++) { if (await js(`return !!(${expression});`)) return; await sleep(250); }
  throw new Error(`timed out waiting for ${what}`);
}

// ---- reading memory -------------------------------------------------------------------------------------------------
const toMB = (n, unit) => n * ({ B: 1 / 1048576, KB: 1 / 1024, MB: 1, GB: 1024 }[unit] ?? 1);
function footprint(pid) {
  let out = '';
  try { out = execFileSync('/usr/bin/footprint', [String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
  const m = /Footprint:\s*([\d.]+)\s*(B|KB|MB|GB)/.exec(out);
  if (!m) return null;
  const cats = [];
  for (const line of out.split('\n')) {
    const c = /^\s*([\d.]+)\s*(B|KB|MB|GB)\s+[\d.]+\s*(?:B|KB|MB|GB)\s+[\d.]+\s*(?:B|KB|MB|GB)\s+\d+\s+(.+?)\s*$/.exec(line);
    if (c && c[3] !== 'TOTAL') cats.push([c[3], toMB(+c[1], c[2])]);
  }
  return { mb: toMB(+m[1], m[2]), cats: cats.sort((a, b) => b[1] - a[1]) };
}
async function processes() {
  const { processInfo } = await send('SystemInfo.getProcessInfo');
  const read = (type) => processInfo.filter((p) => p.type === type).map((p) => ({ pid: p.id, ...(footprint(p.id) ?? { mb: 0, cats: [] }) })).sort((a, b) => b.mb - a.mb);
  return { tab: read('renderer')[0], gpu: read('GPU')[0] };
}
const rows = [];
async function checkpoint(name, settle = 5) {
  await sleep(settle * 1000);
  await P('HeapProfiler.collectGarbage'); await sleep(1500); await P('HeapProfiler.collectGarbage'); await sleep(1000);
  const { tab, gpu } = await processes();
  const heap = await js('return performance.memory.usedJSHeapSize / 1048576;');
  const row = { name, tab: tab?.mb ?? 0, gpu: gpu?.mb ?? 0, heap, cats: tab?.cats ?? [] };
  rows.push(row);
  console.log(`  ${name.padEnd(34)} tab ${row.tab.toFixed(0).padStart(5)} MB   JS heap ${heap.toFixed(0).padStart(4)} MB   GPU process ${row.gpu.toFixed(0).padStart(5)} MB`);
  return row;
}

/** The biggest holders in a heap snapshot: self size summed by kind and constructor / string kind. */
async function heapSummary() {
  chunks.length = 0;
  await P('HeapProfiler.enable');
  await P('HeapProfiler.takeHeapSnapshot', { reportProgress: false, captureNumericValue: false });
  const snap = JSON.parse(chunks.join('')); chunks.length = 0;
  const F = snap.snapshot.meta.node_fields, T = snap.snapshot.meta.node_types[0], n = F.length;
  const iType = F.indexOf('type'), iName = F.indexOf('name'), iSelf = F.indexOf('self_size');
  const by = new Map(); let total = 0;
  for (let i = 0; i < snap.nodes.length; i += n) {
    const type = T[snap.nodes[i + iType]], self = snap.nodes[i + iSelf]; total += self;
    let name = snap.strings[snap.nodes[i + iName]] ?? '';
    if (type === 'string' || type === 'concatenated string' || type === 'sliced string') name = '(strings)';
    else if (type === 'code') name = '(compiled code)';
    else if (type === 'array') name = `(arrays) ${name}`.trim();
    else if (type === 'hidden' || type === 'synthetic') name = `(${type}) ${name}`.slice(0, 60);
    else if (type === 'native') name = `native: ${name}`.slice(0, 60);
    const k = `${type === 'native' ? '' : ''}${name}`.slice(0, 60);
    by.set(k, (by.get(k) ?? 0) + self);
  }
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 22);
  console.log(`\n  Heap snapshot: ${(total / 1048576).toFixed(0)} MB in ${(snap.nodes.length / n).toLocaleString()} objects. Biggest holders (self size):`);
  for (const [k, v] of top) console.log(`    ${(v / 1048576).toFixed(1).padStart(7)} MB  ${k}`);
}

// ---- the run ----------------------------------------------------------------------------------------------------------
console.log(`\nMemory probe — ${label} — ${url}`);
try {
  await P('Page.navigate', { url });
  await until(`window.pw && window.pwUI && pwUI.getState().screen === 'start'`, 60, 'the landing page (is this a build with the console handles?)');
  const gl = await js(`const c = document.createElement('canvas').getContext('webgl2'); const e = c && c.getExtension('WEBGL_debug_renderer_info'); return c ? (e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'webgl2') : 'NO WEBGL';`);
  console.log(`  graphics: ${gl}\n`);
  await checkpoint('landing page', 8);
  if (flag('--landing')) {   // only the landing page, read again as it settles
    await checkpoint('landing page, 30 s in', 18); await checkpoint('landing page, 60 s in', 26);
    const last = rows[rows.length - 1];
    console.log(`\n  Where the tab's memory is (${last.tab.toFixed(0)} MB):`);
    for (const [k, v] of last.cats.slice(0, 6)) console.log(`    ${v.toFixed(0).padStart(5)} MB  ${k}`);
    throw Object.assign(new Error('done'), { done: true });
  }

  // a fresh guest, third person, the boat arrival as a new player gets it
  await js(`pwAuth.getState().playAsGuest(); const S = pwUI.getState(); S.selectTrainer('kai'); S.setSettings({ view: 'third', controlsSeen: true, tutorialDone: true, missionCollapsed: true, reducedMotion: false, quality: 'high', batterySaver: 'off' });
    pwUI.setState({ save: { ...pwUI.getState().save, currentRun: null } }); if (pw.phase !== 'idle') pw.end(); await pw.prepare(1, 11); pwUI.getState().setScreen('play'); pw.startArrival();`);
  await until(`pw.trainerBodyReady && (window.pwCrew || []).length >= 2`, 60, 'the three trainers of the arrival');
  await checkpoint('boat arrival (three trainers)', 6);

  await js(`pw.skipCine(); await new Promise((r) => setTimeout(r, 800)); if (pw.phase === 'paused') pw.resume(); pwUI.getState().setPaused(false); pwUI.getState().setOverlay('none'); pw.calmT = 9999;`);
  await until(`pw.phase === 'playing'`, 20, 'Level 1 to start');
  const play = await checkpoint('Level 1, playing', 10);
  if (flag('--heap')) await heapSummary();

  await js(`pw.end(); await pw.prepare(4, 11); pwUI.getState().setScreen('play'); pw.start(); pw.calmT = 9999; pw.setParty(['gyarados', 'kingdra', 'blastoise', 'feraligatr', 'greninja', 'sharpedo']);`);
  await until(`pw.trainerBodyReady`, 40, 'the trainer in Level 4');
  await js(`pw.unleashWave(pw.level.bossPhases[0]); const b = pw.eco.byId.get(pw.bossIds[0]); pw.player.x = b.x + 12; pw.player.y = b.y; pw.player.z = b.z; pw.bossEncounter = 'greeting'; pw.phase = 'paused'; pw.startBossBattle();`);
  await checkpoint('Level 4, boss fight, party of 6', 12);

  await js(`pw.end(); pwUI.setState({ save: { ...pwUI.getState().save, currentRun: null } }); await pw.prepare(4, 11); if (!pw.previewFinale()) throw new Error('the finale did not start'); const S = pwUI.getState(); S.setCompleteStats({ levelId: pw.level.id, total: 0, caught: 0, timeSec: 0, ballsUsed: 0, worldComplete: true }); S.setOverlay('none'); S.setScreen('play');`);
  await until(`pw.trainerBodyReady && (window.pwCrew || []).length >= 2`, 60, 'the three trainers of the finale');
  await checkpoint('finale (three trainers)', 8);

  await js(`pw.skipCine();`);
  await until(`pwUI.getState().screen === 'start'`, 20, 'the menu after the finale');
  await checkpoint('back on the landing page', 8);

  await js(`pwUI.getState().setSettings({ reducedMotion: true }); for (const lvl of [1, 2, 3, 4]) { if (pw.phase !== 'idle') pw.end(); await pw.prepare(lvl, 11); pwUI.getState().setScreen('play'); pw.start(); pw.calmT = 9999; let n = 0; while (!pw.trainerBodyReady && n++ < 80) await new Promise((r) => setTimeout(r, 250)); await new Promise((r) => setTimeout(r, 4000)); }`);
  await checkpoint('after four more dives (Level 4)', 8);

  console.log(`\n  Where the tab's memory is at "Level 1, playing" (${play.tab.toFixed(0)} MB):`);
  for (const [k, v] of play.cats.slice(0, 9)) console.log(`    ${v.toFixed(0).padStart(5)} MB  ${k}`);
  const peak = rows.reduce((a, b) => (b.tab > a.tab ? b : a));
  console.log(`\n  Peak: ${peak.tab.toFixed(0)} MB at "${peak.name}".`);
  console.log(`  RESULT ${JSON.stringify({ label, rows: rows.map((r) => ({ name: r.name, tab: Math.round(r.tab), heap: Math.round(r.heap), gpu: Math.round(r.gpu) })) })}`);
} catch (e) {
  if (!e.done) { console.error('\nProbe failed:', e.message); process.exitCode = 1; }
} finally {
  try { await send('Browser.close'); } catch { /* already closing */ }
  await sleep(500); cleanup();
}
process.exit(process.exitCode ?? 0);
