/**
 * DEV: proof that a change to how a trainer is loaded or packed leaves the picture alone (performance pass,
 * 2026-12-24). Each trainer is loaded twice — the reference way and the candidate way — put through the same poses
 * and the same thirty steps of hair physics, drawn by one renderer from the same cameras, and the two pictures are
 * compared pixel by pixel. `pwPerf.trainerParity()` in the console; a result of 0 differing pixels is the pass.
 */
import * as THREE from 'three';
import { TRAINERS } from '@/data/trainers';
import { divePose, newPose, newSwimBody, standPose, swimPose, type TrainerPose } from '@/engine/player/trainerAnim';
import { loadTrainerBody, type TrainerBody, type TrainerLoadOptions } from '../player/trainerVrm';

const W = 640, H = 800;
type Shot = { name: string; pose: (p: TrainerPose) => void; yaw: number };
const SHOTS: Shot[] = [
  { name: 'stand front', yaw: Math.PI, pose: (p) => { standPose(p, 0.9, { seed: 0 }); p.blink = 0; } },
  { name: 'wave, happy, back three-quarter', yaw: 0.7, pose: (p) => { standPose(p, 1.3, { seed: 1, wave: 1 }); p.mood = 1; } },
  { name: 'thumbs-up, blink, side', yaw: Math.PI / 2, pose: (p) => { standPose(p, 2.1, { seed: 2, thumb: 1 }); p.blink = 1; } },
  { name: 'swim with gear, front', yaw: Math.PI - 0.5, pose: (p) => { swimPose(p, { t: 1.2, kick: 1.3, speed: 1, strafe: 0.2, rise: 0, yawRate: 0, throwT: 9, hurtT: 9, orderT: 9, out: 0 }, newSwimBody()); } },
  { name: 'hit, pain, gear, back', yaw: 0.2, pose: (p) => { swimPose(p, { t: 0.4, kick: 0.6, speed: 0.2, strafe: 0, rise: 0, yawRate: 0, throwT: 9, hurtT: 0.08, orderT: 9, out: 0 }, newSwimBody()); } },
  { name: 'dive, mask down', yaw: Math.PI + 0.9, pose: (p) => { divePose(p, 0.6); } },
];

export interface ParityRow { trainer: string; shot: string; differing: number; maxDiff: number; drawsRef: number; drawsNew: number;
  /** Where the differing pixels are (x, y from the bottom-left), at most the first twelve. */
  where: string }

export async function trainerParity(ref: TrainerLoadOptions, cand: TrainerLoadOptions, ids = TRAINERS.map((t) => t.id)): Promise<ParityRow[]> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setClearColor(0x0f4f7d, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 2.0); sun.position.set(-2.4, 3.6, 5); scene.add(sun);
  const cam = new THREE.PerspectiveCamera(22, W / H, 0.1, 30); cam.position.set(0, 0.95, 5.2); cam.lookAt(0, 0.9, 0);
  const gl = renderer.getContext();
  const shoot = (body: TrainerBody, s: Shot): [Uint8Array, number] => {
    const pose = newPose(); s.pose(pose);
    const holder = new THREE.Group(); holder.rotation.y = s.yaw; holder.add(body.root); body.root.position.set(0, body.hipsHeight, 0); body.root.rotation.set(0, 0, 0);
    scene.add(holder);
    body.vrm.springBoneManager?.reset();
    for (let i = 0; i < 30; i++) { scene.updateMatrixWorld(true); body.apply(pose, 1 / 30); }
    scene.updateMatrixWorld(true);
    renderer.render(scene, cam);
    const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const draws = renderer.info.render.calls;
    scene.remove(holder);
    return [px, draws];
  };
  const rows: ParityRow[] = [];
  for (const id of ids) {
    const a = await loadTrainerBody(id, ref), b = await loadTrainerBody(id, cand);
    for (const s of SHOTS) {
      const [pa, da] = shoot(a, s), [pb, db] = shoot(b, s);
      let differing = 0, maxDiff = 0; const where: string[] = [];
      for (let i = 0; i < pa.length; i += 4) {
        const d = Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2]));
        if (d > 0) { differing++; if (d > maxDiff) maxDiff = d; if (where.length < 12) where.push(`${(i / 4) % W},${Math.floor(i / 4 / W)}`); }
      }
      rows.push({ trainer: id, shot: s.name, differing, maxDiff, drawsRef: da, drawsNew: db, where: where.join(' ') });
    }
    a.dispose(); b.dispose();
  }
  renderer.dispose(); renderer.forceContextLoss();
  console.table(rows);
  return rows;
}
