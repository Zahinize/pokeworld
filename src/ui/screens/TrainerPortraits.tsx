/**
 * DEV page (`#portraits`): the three trainer models on a turntable, and the bust portraits rendered from them.
 * "Save portraits" posts each PNG to the dev server (vite.config.ts → trainerPortraitDev), which writes
 * public/sprites/trainers/<id>.png — the picture every trainer card shows. Re-run it whenever a look changes.
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { TRAINERS } from '@/data/trainers';
import { loadTrainerBody, type TrainerBody } from '@/render/player/trainerVrm';
import { newPose, standPose } from '@/engine/player/trainerAnim';
import { TrainerStage } from '../components/TrainerStage';

const SIZE = 512;

function studio(w: number, h: number, clear: number | null) {
  const renderer = new THREE.WebGLRenderer({ alpha: clear === null, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(w, h, false); renderer.setClearColor(clear ?? 0x000000, clear === null ? 0 : 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.0); sun.position.set(-2.4, 3.6, 5); scene.add(sun);
  const finish = (cam: THREE.Camera) => {
    renderer.render(scene, cam);
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    out.getContext('2d')!.drawImage(renderer.domElement, 0, 0);
    renderer.dispose(); renderer.forceContextLoss();
    return out;
  };
  return { scene, finish };
}
function place(scene: THREE.Scene, body: TrainerBody, x: number, yaw: number, t: number, seed: number) {
  const pose = standPose(newPose(), t, { seed }); pose.blink = 0;
  for (let i = 0; i < 30; i++) body.apply(pose, 1 / 30);   // let the hair settle
  const holder = new THREE.Group(); holder.position.x = x; holder.rotation.y = yaw;
  holder.add(body.root); body.root.position.y = body.hipsHeight; scene.add(holder);
  scene.updateMatrixWorld(true);
}

/** One bust, rendered once: three-quarter view, a calm stance. */
async function renderPortrait(id: string, yaw = -0.36): Promise<HTMLCanvasElement> {
  const { scene, finish } = studio(SIZE, SIZE, null);
  const body = await loadTrainerBody(id);
  place(scene, body, 0, Math.PI + yaw, 0.9, 0);
  const hc = body.headCenter.getWorldPosition(new THREE.Vector3());
  const cam = new THREE.PerspectiveCamera(20, 1, 0.1, 20);
  cam.position.set(hc.x, hc.y + 0.03, 1.32); cam.lookAt(hc.x, hc.y - 0.035, 0);
  const out = finish(cam); body.dispose();
  return out;
}

/** A review sheet: every trainer full body, from the front (left half) and from behind (right half). */
async function renderLineup(): Promise<HTMLCanvasElement> {
  const W = 2000, H = 1000;
  const { scene, finish } = studio(W, H, 0x0f4f7d);
  const bodies: TrainerBody[] = [];
  for (let i = 0; i < TRAINERS.length; i++) for (const back of [false, true]) {
    const body = await loadTrainerBody(TRAINERS[i].id); bodies.push(body);
    place(scene, body, (i - 1) * 0.86 + (back ? 1.55 : -1.55), back ? 0.4 : Math.PI - 0.3, 0.9 + i, i);
  }
  const cam = new THREE.PerspectiveCamera(18, W / H, 0.1, 60);
  cam.position.set(0, 0.86, 6.3); cam.lookAt(0, 0.84, 0);
  const out = finish(cam); bodies.forEach((x) => x.dispose());
  return out;
}

export default function TrainerPortraits() {
  const box = useRef<HTMLDivElement>(null);
  const canvases = useRef<Record<string, HTMLCanvasElement>>({});
  const [status, setStatus] = useState('');
  const [spin, setSpin] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    const host = box.current; if (!host) return;
    let live = true;
    void (async () => {
      host.innerHTML = '';
      for (const t of TRAINERS) {
        const c = await renderPortrait(t.id); if (!live) return;
        canvases.current[t.id] = c;
        c.style.cssText = 'width:256px;height:256px;border-radius:50%;background:radial-gradient(circle at 50% 35%,#3aa0d8,#0b3d66 75%);border:3px solid ' + t.accent;
        c.title = t.name; host.appendChild(c);
      }
      setStatus('portraits ready');
    })();
    return () => { live = false; };
  }, []);
  const save = async () => {
    setStatus('saving…');
    const done: string[] = [];
    for (const t of TRAINERS) {
      const blob = await new Promise<Blob | null>((res) => canvases.current[t.id].toBlob(res, 'image/png'));
      if (!blob) continue;
      const r = await fetch(`/__dev/trainer-portrait?id=${t.id}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: blob });
      done.push(`${t.id}:${r.status}:${blob.size}`);
    }
    const sheet = await new Promise<Blob | null>((res) => { void renderLineup().then((c) => c.toBlob(res, 'image/png')); });
    if (sheet) { const r = await fetch('/__dev/trainer-portrait?id=lineup&to=preview', { method: 'POST', headers: { 'content-type': 'image/png' }, body: sheet }); done.push(`lineup:${r.status}:${sheet.size}`); }
    setStatus(done.join('  '));
  };
  return (
    <div style={{ minHeight: '100vh', background: 'linear-gradient(#0e5a8f,#06243f)', color: '#fff', padding: 24, fontFamily: 'system-ui' }}>
      <h2 style={{ margin: '0 0 12px' }}>Trainer models (dev)</h2>
      <div style={{ height: 520, maxWidth: 1100, margin: '0 auto' }}><TrainerStage picked={picked} onPick={setPicked} spin={spin} className="" /></div>
      <div style={{ display: 'flex', gap: 12, justifyContent: 'center', margin: '8px 0 20px' }}>
        <button id="spin-toggle" onClick={() => setSpin((v) => !v)}>{spin ? 'Stop the turntable' : 'Spin'}</button>
        <button id="unpick" onClick={() => setPicked(null)}>Unpick</button>
        <button id="save-portraits" onClick={save}>Save portraits</button>
        <span id="save-status">{status}</span>
      </div>
      <div ref={box} style={{ display: 'flex', gap: 24, justifyContent: 'center', flexWrap: 'wrap' }} />
    </div>
  );
}
