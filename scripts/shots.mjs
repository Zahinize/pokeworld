/**
 * Screenshots of the Deepwater theme preview (USER REQUEST 2026-12-25), saved as PNG files.
 *
 * Drives the installed Chrome over the DevTools protocol, the way scripts/memProbe.mjs does: a throwaway profile, no
 * dependency (Node's built-in WebSocket). It needs the dev server on :5173, because the theme switch exists only in
 * dev builds (src/ui/theme.ts).
 *
 *   node scripts/shots.mjs                 every shot into data/design/deepwater/ (git-ignored)
 *   node scripts/shots.mjs --only menu     one shot by name
 *   node scripts/shots.mjs --out <dir>     another folder
 *   node scripts/shots.mjs --headed        show the browser window
 *
 * The Menu is shot as a guest with SAMPLE progress staged in the throwaway profile (two levels cleared, forty-one
 * species), so its dials and voyage cards have something to show; the Profile is the public card of whoever leads the
 * first board, and the Leaderboard is the dev store's real boards.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9334;
const BASE = opt('--url', 'http://localhost:5173/');
const OUT = path.resolve(root, opt('--out', 'data/design/deepwater'));
const only = opt('--only', null);
/** --classic: the same pages with the theme OFF (today's look), for a side-by-side or a regression check. */
const classic = flag('--classic');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!existsSync(CHROME)) { console.error('Google Chrome is not installed at', CHROME); process.exit(1); }
try { if (!(await fetch(BASE)).ok) throw new Error(); } catch { console.error(`Nothing is serving ${BASE} — start the dev server first`); process.exit(1); }
mkdirSync(OUT, { recursive: true });

const profile = mkdtempSync(path.join(tmpdir(), 'pw-shots-'));
const chrome = spawn(CHROME, [
  `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, '--no-first-run', '--no-default-browser-check', '--window-size=1440,900',
  '--autoplay-policy=no-user-gesture-required', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-extensions', '--mute-audio',
  '--hide-scrollbars', ...(flag('--headed') ? [] : ['--headless=new']), 'about:blank',
], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill('SIGTERM'); } catch { /* gone */ } try { rmSync(profile, { recursive: true, force: true }); } catch { /* still locked */ } };
process.on('exit', cleanup); process.on('SIGINT', () => { cleanup(); process.exit(130); });

let wsUrl = '';
for (let i = 0; i < 80 && !wsUrl; i++) { try { wsUrl = (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(250); } }
if (!wsUrl) { console.error('Chrome did not open its DevTools port'); process.exit(1); }
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0; const waiting = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data); const w = waiting.get(m.id); if (!w) return;
  waiting.delete(m.id);
  if (m.error) w.reject(new Error(`${w.method}: ${m.error.message}`)); else w.resolve(m.result);
};
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject, method }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
const { targetInfos } = await send('Target.getTargets');
const page = targetInfos.find((t) => t.type === 'page');
const { sessionId } = await send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
const P = (method, params) => send(method, params, sessionId);
await P('Page.enable'); await P('Runtime.enable');

async function js(expression) {
  const r = await P('Runtime.evaluate', { expression: `(async () => { ${expression} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result.value;
}
async function until(expression, seconds, what) {
  for (let i = 0; i < seconds * 4; i++) { if (await js(`return !!(${expression});`).catch(() => false)) return; await sleep(250); }
  throw new Error(`timed out waiting for ${what}`);
}

/** A guest with a trainer, and sample progress so the Menu's instruments have something to read. */
const STAGE = `
  if (pwAuth.getState().status === 'anon') pwAuth.getState().playAsGuest();
  if (!pwUI.getState().save.trainer) pwUI.getState().selectTrainer('marin');
  const sp = await import('/src/data/species.ts');
  const ids = sp.SPECIES_LIST.filter((s) => !s.trial).slice(0, 41).map((s) => s.id);
  const save = pwUI.getState().save;
  const collection = { ...save.collection };
  ids.forEach((id, i) => { collection[id] = { ...(collection[id] ?? {}), seen: 9, caught: 3 + (i * 7) % 11 }; });
  pwUI.setState({ save: { ...save, collection,
    progression: { ...save.progression, unlockedLevel: 3, completedLevels: [1, 2], bestTimes: { 1: 872, 2: 2067 } },
    stats: { ...save.stats, totalCaught: 312 } } });
`;
const SETTLE = `await document.fonts.ready; await new Promise((r) => setTimeout(r, 400));`;
const DESK = { width: 1440, height: 900, dsf: 2, mobile: false };
const PHONE = { width: 390, height: 844, dsf: 3, mobile: true };

/** Into a dive: the level prepared, the pre-dive card dismissed, the trainer safe, a few items in the bag. */
const DIVE = (level, extra = '') => `${STAGE}
  await pw.prepare(${level}, 11); pwUI.getState().setScreen('play'); pw.start();
  for (let i = 0; i < 40 && !document.querySelector('.controls-prompt .btn.primary'); i++) await new Promise((r) => setTimeout(r, 250));
  document.querySelector('.controls-prompt .btn.primary')?.click();
  await new Promise((r) => setTimeout(r, 600)); pw.resume?.(); pw.calmT = 9999;
  Object.assign(pw.berries.inventory, { oran: 3, sitrus: 1 });
  ${extra}
  for (let i = 0; i < 120; i++) pw.update(1 / 60);`;
const L1_ITEMS = `Object.assign(pw.berries.inventory, { nanab: 2, razz: 1 }); pw.chest.loot = { ballGun: { pokeball: 10, greatball: 5, ultraball: 4, masterball: 3 }, laserGun: 20, timer: 2, blueHeart: null };`;
const TOUCH = `pwUI.getState().setIsTouch(true);`;

const SHOTS = [
  { name: '01-landing', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('menu'); await new Promise((r) => setTimeout(r, 300)); pwUI.getState().setScreen('start');`, wait: 6500 },
  { name: '02-menu', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('menu');`, wait: 6000, ready: `document.querySelector('.dw-art canvas')` },
  { name: '03-profile', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('leaderboard'); for (let i = 0; i < 40 && !document.querySelector('.dw-board .lb-name'); i++) await new Promise((r) => setTimeout(r, 250)); document.querySelector('.dw-board .lb-name').click();`, wait: 3500, ready: `document.querySelector('.dw-id')` },
  { name: '04-leaderboard', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('leaderboard');`, wait: 3500, ready: `document.querySelector('.dw-board .lb-row')` },
  { name: '05-worlds', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('worlds');`, wait: 3000 },
  { name: '06-levels', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('levels');`, wait: 2500 },
  { name: '07-collection', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('collection');`, wait: 3500 },
  { name: '08-settings', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('settings');`, wait: 2500 },
  { name: '09-trainer-pick', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('trainer');`, wait: 6000 },
  { name: '10-sign-in', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('login');`, wait: 3000 },
  { name: '11-mission-brief', view: DESK, hash: '', run: `${STAGE} pwUI.getState().setScreen('menu'); await new Promise((r) => setTimeout(r, 800)); document.querySelector('.dw-dive .btn.primary').click();`, wait: 9000 },
  { name: '12-dive-hud', view: DESK, hash: '', run: DIVE(1, L1_ITEMS), wait: 2500 },
  { name: '13-pause', view: DESK, hash: '', run: `${DIVE(1, L1_ITEMS)} pw.pause(); pwUI.getState().setOverlay('pause');`, wait: 1500 },
  { name: '14-how-to-play', view: DESK, hash: '', run: `${DIVE(1, L1_ITEMS)} pw.pause(); pwUI.getState().setOverlay('howto');`, wait: 1500 },
  { name: '15-dive-party', view: DESK, hash: '', run: DIVE(3, `pw.setParty(['kingdra', 'gyarados', 'sharpedo']); pw.player.y = -12;`), wait: 2500 },
  { name: '16-system-sheet', view: { ...DESK, height: 1050 }, hash: '#system', run: '', wait: 1500, boot: `document.querySelector('.dw-sheet')` },
  { name: '17-landing-phone', view: PHONE, hash: '', run: `${STAGE} pwUI.getState().setScreen('menu'); await new Promise((r) => setTimeout(r, 300)); pwUI.getState().setScreen('start');`, wait: 6500 },
  { name: '18-menu-phone', view: PHONE, hash: '', run: `${STAGE} pwUI.getState().setScreen('menu');`, wait: 4500, ready: `document.querySelector('.dw-voyage')` },
  { name: '19-collection-phone', view: PHONE, hash: '', run: `${STAGE} pwUI.getState().setScreen('collection');`, wait: 3500 },
  { name: '20-dive-hud-phone', view: { width: 852, height: 393, dsf: 3, mobile: true }, hash: '', run: `${TOUCH} ${DIVE(1, L1_ITEMS)} document.querySelector('.pouch-pill')?.click();`, wait: 2500 },
];

/**
 * The phone sets (USER REPORT 2026-12-26: the theme was not responsive on a phone held on its side). Every page at
 * three sizes; the notch and the home indicator are simulated by setting the game's safe-area variables, since a
 * desktop Chrome has none:
 *   p-ls-*  932×430  an iPhone 14 Pro Max on its side (59 px either side, 21 px below)
 *   p-ss-*  667×375  a small phone on its side
 *   p-pt-*  430×932  the same iPhone upright (59 px above, 34 px below)
 *   t-ls-*  1024×768 and t-pt-* 768×1024: a tablet, both ways
 * `node scripts/shots.mjs --only p-ls` runs one set; `--only p-ls-menu` one page of it.
 */
const SAFE = (t, r, b, l) => `html:root { --safe-top: ${t}px; --safe-right: ${r}px; --safe-bottom: ${b}px; --safe-left: ${l}px; }`;
const PHONES = [
  ['p-ls', { width: 932, height: 430, dsf: 2, mobile: true, css: SAFE(0, 59, 21, 59) }],
  ['p-ss', { width: 667, height: 375, dsf: 2, mobile: true }],
  ['p-pt', { width: 430, height: 932, dsf: 2, mobile: true, css: SAFE(59, 0, 34, 0) }],
  ['t-ls', { width: 1024, height: 768, dsf: 1, mobile: true }],   // a tablet on its side
  ['t-pt', { width: 768, height: 1024, dsf: 1, mobile: true }],   // and upright
];
const ROSTER = `[{ speciesId: 'basculegion__shiny', dealt: 1962, taken: 313, kills: 10, assists: 14 }, { speciesId: 'gyarados__shiny', dealt: 1521, taken: 277, kills: 12, assists: 7 }, { speciesId: 'kyogre__shiny', dealt: 456, taken: 169, kills: 2, assists: 0 }, { speciesId: 'walrein', dealt: 105, taken: 0, kills: 0, assists: 1 }, { speciesId: 'lapras', dealt: 0, taken: 170, kills: 0, assists: 0 }, { speciesId: 'basculegion', dealt: 0, taken: 0, kills: 0, assists: 0 }]`;
const PAGES = [
  ['landing', `${STAGE} pwUI.getState().setScreen('menu'); await new Promise((r) => setTimeout(r, 300)); pwUI.getState().setScreen('start');`, 4500],
  ['menu', `${STAGE} pwUI.getState().setScreen('menu');`, 2500],
  ['worlds', `${STAGE} pwUI.getState().setScreen('worlds');`, 2000],
  ['levels', `${STAGE} pwUI.getState().setScreen('levels');`, 2000],
  ['collection', `${STAGE} pwUI.getState().setScreen('collection');`, 2500],
  ['dex-entry', `${STAGE} pwUI.getState().setScreen('collection'); for (let i = 0; i < 40 && !document.querySelector('.dex-card'); i++) await new Promise((r) => setTimeout(r, 250)); document.querySelector('.dex-card').click();`, 2500],
  ['leaderboard', `${STAGE} pwUI.getState().setScreen('leaderboard'); for (let i = 0; i < 40 && !document.querySelector('.dw-board .lb-row'); i++) await new Promise((r) => setTimeout(r, 250));`, 2000],
  ['profile', `${STAGE} pwUI.getState().openProfile(null);`, 2500],
  ['card-public', `${STAGE} pwUI.getState().setScreen('leaderboard'); for (let i = 0; i < 40 && !document.querySelector('.dw-board .lb-name'); i++) await new Promise((r) => setTimeout(r, 250)); document.querySelector('.dw-board .lb-name').click();`, 3000],
  ['settings', `${STAGE} pwUI.getState().setScreen('settings');`, 2000],
  ['trainer-pick', `${STAGE} pwUI.getState().setScreen('trainer');`, 5000],
  ['sign-in', `${STAGE} pwUI.getState().setScreen('login');`, 2000],
  ['mission-brief', `${STAGE} pwUI.getState().setScreen('menu'); await new Promise((r) => setTimeout(r, 800)); document.querySelector('.dw-dive .btn.primary').click();`, 7000],
  ['results', `${STAGE} pwUI.getState().setCompleteStats({ levelId: 3, total: 11, caught: 11, timeSec: 216, ballsUsed: 0, roster: ${ROSTER} }); pwUI.getState().setScreen('complete');`, 1500],
  ['pause', `${TOUCH} ${DIVE(1, L1_ITEMS)} pw.pause(); pwUI.getState().setOverlay('pause');`, 1500],
  ['how-to-play', `${TOUCH} ${DIVE(1, L1_ITEMS)} pw.pause(); pwUI.getState().setOverlay('howto');`, 1500],
];
for (const [tag, view] of PHONES) for (const [page, run, wait] of PAGES) SHOTS.push({ name: `${tag}-${page}`, view, hash: '', run, wait });

for (const s of SHOTS) {
  if (only && !s.name.includes(only)) continue;
  await P('Emulation.setDeviceMetricsOverride', { width: s.view.width, height: s.view.height, deviceScaleFactor: s.view.dsf, mobile: s.view.mobile });
  await P('Page.navigate', { url: 'about:blank' }); await sleep(200);
  if (classic && s.hash) continue; // the system sheet exists only in the theme
  await P('Page.navigate', { url: `${BASE}?theme=${classic ? 'off' : 'deepwater'}${s.hash}` });
  await until(s.boot ?? `window.pwUI && pwUI.getState().screen !== 'loading' && ${classic ? '!document.documentElement.dataset.theme' : "document.documentElement.dataset.theme === 'deepwater'"}`, 60, `${s.name}: the page`);
  if (s.view.css) await js(`const st = document.createElement('style'); st.textContent = ${JSON.stringify(s.view.css)}; document.head.appendChild(st);`);
  if (s.run) await js(s.run);
  if (s.ready && !classic) await until(s.ready, 30, `${s.name}: its content`);
  await sleep(s.wait);
  await js(SETTLE);
  const { data } = await P('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(OUT, `${s.name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`${s.name}  ${s.view.width}×${s.view.height} @${s.view.dsf}x  →  ${path.relative(root, file)}`);
}
ws.close();
process.exit(0);
