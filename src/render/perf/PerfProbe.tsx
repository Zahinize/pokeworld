/**
 * The measuring stick (performance pass, 2026-12-24). Mounted inside the reef's canvas in DEV and under `?perf`:
 * every frame it records draw calls and triangles (the renderer's own counters), the JS the frame took — split into
 * the simulation, the render submission and everything else (the layers' per-frame work) — the GPU's time where the
 * browser exposes a timer query, and how often the UI store was written. `window.pwPerf` reads it back:
 *   pwPerf.sample(5)   → averages over the next five seconds
 *   pwPerf.run()       → DEV: the fixed scenarios (Level 1 third and first person, Level 4 roaming and boss fight)
 * `?perf` also shows a small readout in the corner, so the numbers can be read on a phone. Nothing here changes what
 * is drawn or simulated; without DEV or `?perf` the component is not mounted at all.
 */
import { useEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { useStore } from '@/state/store';

export const perfEnabled = (): boolean => typeof window !== 'undefined' && (!!(import.meta as { env?: { DEV?: boolean } }).env?.DEV || new URLSearchParams(window.location.search).has('perf'));
const overlayWanted = (): boolean => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('perf');

interface Frame { js: number; sim: number; render: number; gap: number; calls: number; tris: number }
export interface PerfRow { label: string; frames: number; fps: number; jsMs: number; jsP95: number; simMs: number; renderMs: number; otherMs: number; gpuMs: number | null; draws: number; tris: number; storePerSec: number; entities: number; heapMB: number | null }

const S = { frames: [] as Frame[], gpu: [] as number[], store: 0, since: 0, t0: 0, last: 0, sim: 0, cur: null as Frame | null };
/** The mounted reef's own frame driver (react-three-fiber's state): lets a measurement step frames itself. */
let three: { advance(t: number): void; setFrameloop(m: 'always' | 'never'): void; clock: { elapsedTime: number } } | null = null;
const now = () => performance.now();

function summarise(label: string): PerfRow {
  const F = S.frames.splice(0), G = S.gpu.splice(0), secs = Math.max(0.001, (now() - S.since) / 1000), store = S.store;
  S.store = 0; S.since = now();
  const avg = (k: keyof Frame) => (F.length ? F.reduce((a, f) => a + f[k], 0) / F.length : 0);
  const js = F.map((f) => f.js).sort((a, b) => a - b);
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const r1 = (v: number) => Math.round(v * 100) / 100;
  return {
    label, frames: F.length, fps: r1(avg('gap') > 0 ? 1000 / avg('gap') : 0), jsMs: r1(avg('js')), jsP95: r1(js[Math.floor(js.length * 0.95)] ?? 0),
    simMs: r1(avg('sim')), renderMs: r1(avg('render')), otherMs: r1(avg('js') - avg('sim') - avg('render')),
    gpuMs: G.length ? r1(G.reduce((a, b) => a + b, 0) / G.length) : null,
    draws: Math.round(avg('calls')), tris: Math.round(avg('tris')), storePerSec: Math.round(store / secs),
    entities: session.eco?.alive.length ?? 0, heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : null,
  };
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Step the mounted reef `frames` frames at 60 per second, itself — so a measurement does not depend on the tab being
 *  in front (a hidden tab's animation loop stops). Returns false when no reef is mounted. */
async function drive(frames: number): Promise<boolean> {
  for (let i = 0; i < 40 && !three; i++) await wait(250);
  if (!three) return false;
  const t = three;
  t.setFrameloop('never');
  try { for (let i = 0; i < frames; i++) { t.advance(t.clock.elapsedTime + 1 / 60); if (i % 120 === 119) await wait(0); } }
  finally { t.setFrameloop('always'); }
  return true;
}
/** Averages over `seconds` of game time, stepped by the probe (see drive). `storePerSec` is per second of game time. */
async function sample(seconds = 5, label = 'sample'): Promise<PerfRow> {
  await drive(45); summarise('');
  const n = Math.round(seconds * 60);
  const before = S.store;
  await drive(n);
  const writes = S.store - before;
  const row = summarise(label);
  row.storePerSec = Math.round(writes / seconds); row.fps = 60; row.gpuMs = null;   // game time, not wall time: the probe stepped the frames (and a burst of them says nothing about the GPU)
  return row;
}

/** DEV: the fixed scenarios, one row each. Leaves the game on the landing page. */
async function run(seconds = 5): Promise<PerfRow[]> {
  const st = () => useStore.getState(), ses = session as unknown as Record<string, any>;
  const was = { ...st().save.settings };
  if (!st().save.trainer) st().selectTrainer('kai');
  st().setSettings({ controlsSeen: true, tutorialDone: true, reducedMotion: true });
  // the game pauses itself when its tab or pane is not in front: keep it running, and nobody dies mid-measurement
  const keep = setInterval(() => {
    if (session.phase === 'paused') { session.resume(); st().setPaused(false); st().setOverlay('none'); }
    ses.playerHp = Math.max(ses.playerHp ?? 0, 80); ses.recoveringT = 0;
    for (const id of ses.activePartners ?? []) { const e = session.eco?.byId.get(id); if (e) e.hp = e.maxHp; }
  }, 200);
  const dive = async (level: number, party: string[]) => {
    if (session.phase !== 'idle') session.end();
    useStore.setState({ save: { ...st().save, currentRun: null } });
    await session.prepare(level, 11);
    st().setScreen('play'); if (party.length) session.setParty(party);
    session.start();
    for (let i = 0; i < 60 && !session.trainerBodyReady; i++) await wait(250);   // the trainer's model arrives over the network
    await drive(150);
  };
  const rows: PerfRow[] = [];
  try {
    await dive(1, []);
    st().setSettings({ view: 'third' }); rows.push(await sample(seconds, 'L1 third person'));
    st().setSettings({ view: 'first' }); rows.push(await sample(seconds, 'L1 first person'));
    st().setSettings({ view: 'third' });
    await dive(4, ['gyarados', 'kingdra', 'blastoise', 'feraligatr', 'greninja', 'seaking']);
    rows.push(await sample(seconds, 'L4 roaming, party'));
    ses.unleashWave(session.level.bossPhases![0]);
    const boss = session.eco!.byId.get(ses.bossIds[0])!, p = session.player;
    p.x = boss.x + 10; p.z = boss.z; p.y = boss.y; p.yaw = Math.PI / 2;
    for (const id of ses.activePartners) { const e = session.eco!.byId.get(id); if (e) { e.x = p.x + 1; e.y = p.y; e.z = p.z + 1; } }
    ses.bossEncounter = 'greeting'; session.phase = 'paused'; session.startBossBattle(); session.resume();
    rows.push(await sample(seconds * 2, 'L4 boss fight, party'));
  } finally {
    clearInterval(keep);
    session.end(); st().setSettings(was); st().setOverlay('none'); st().setScreen('start');
  }
  console.table(rows);
  return rows;
}

// the console handle exists from page load (run() starts its own dives; the numbers flow once a reef is mounted)
if (perfEnabled()) (window as unknown as { pwPerf?: unknown }).pwPerf = {
  sample, run, summarise: () => summarise('now'),
  // DEV: pixel parity of the trainers between two ways of loading them (see trainerParity.ts)
  trainerParity: async (ref: object = { merge: false }, cand: object = {}, ids?: string[]) => (await import('./trainerParity')).trainerParity(ref, cand, ids),
};

export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  const advance = useThree((s) => s.advance), setFrameloop = useThree((s) => s.setFrameloop), clock = useThree((s) => s.clock);
  useEffect(() => { const me = { advance, setFrameloop, clock }; three = me; return () => { if (three === me) three = null; }; }, [advance, setFrameloop, clock]);
  useEffect(() => {
    S.frames.length = 0; S.gpu.length = 0; S.store = 0; S.since = now(); S.last = 0;
    // the simulation's share of the frame
    const ses = session as unknown as { update(dt: number): void };
    const update = ses.update;
    ses.update = function (this: unknown, dt: number) { const t = now(); update.call(this, dt); S.sim += now() - t; };
    // the render submission, and the GPU's time for it where a timer query exists
    const ctx = gl.getContext() as WebGL2RenderingContext;
    const ext = typeof ctx.createQuery === 'function' ? ctx.getExtension('EXT_disjoint_timer_query_webgl2') : null;
    const pending: WebGLQuery[] = [];
    const render = gl.render;
    gl.render = function (this: unknown, ...a: Parameters<typeof render>) {
      let q: WebGLQuery | null = null;
      if (ext && pending.length < 6) { q = ctx.createQuery(); if (q) ctx.beginQuery(ext.TIME_ELAPSED_EXT, q); }
      const t = now();
      render.apply(this as never, a);
      const end = now();
      if (q && ext) { ctx.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q); }
      if (ext) for (let i = pending.length - 1; i >= 0; i--) {
        if (!ctx.getQueryParameter(pending[i], ctx.QUERY_RESULT_AVAILABLE)) continue;
        if (!ctx.getParameter(ext.GPU_DISJOINT_EXT)) S.gpu.push(ctx.getQueryParameter(pending[i], ctx.QUERY_RESULT) / 1e6);
        ctx.deleteQuery(pending[i]); pending.splice(i, 1);
      }
      const f = S.cur;
      if (f) { f.render = end - t; f.js = end - S.t0; f.sim = S.sim; f.calls = gl.info.render.calls; f.tris = gl.info.render.triangles; S.frames.push(f); if (S.frames.length > 1200) S.frames.splice(0, 600); S.cur = null; }
      if (S.gpu.length > 1200) S.gpu.splice(0, 600);
    } as typeof render;
    const off = useStore.subscribe(() => { S.store++; });
    // the readout (?perf): plain DOM, refreshed twice a second, so reading it costs nothing it would then report
    let box: HTMLDivElement | null = null, timer = 0;
    if (overlayWanted()) {
      box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9999;font:600 11px/1.35 ui-monospace,Menlo,monospace;color:#d7f3ff;background:rgba(2,10,22,.78);padding:6px 8px;border-radius:8px;pointer-events:none;white-space:pre';
      document.body.appendChild(box);
      timer = window.setInterval(() => {
        const r = summarise('');
        if (box) box.textContent = `${r.fps} fps   js ${r.jsMs} ms (p95 ${r.jsP95})\nsim ${r.simMs}  render ${r.renderMs}  other ${r.otherMs}${r.gpuMs != null ? `  gpu ${r.gpuMs}` : ''}\n${r.draws} draws  ${Math.round(r.tris / 1000)}k tris  ${r.entities} ents  ui ${r.storePerSec}/s`;
      }, 500);
    }
    return () => { ses.update = update; gl.render = render; off(); if (timer) clearInterval(timer); box?.remove(); for (const q of pending) ctx.deleteQuery(q); };
  }, [gl]);
  // first in the frame: the clock starts here, before the simulation and every layer
  useFrame(() => { const t = now(); S.cur = { js: 0, sim: 0, render: 0, gap: S.last ? t - S.last : 0, calls: 0, tris: 0 }; S.last = t; S.t0 = t; S.sim = 0; }, -1000);
  return null;
}
