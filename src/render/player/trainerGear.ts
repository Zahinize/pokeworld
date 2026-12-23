/**
 * The trainer's dive gear (third-person view, 2026-12-21): a low-volume mask with its strap, a regulator, a small
 * tank on the back and a pair of fins, built from a few clean toon-shaded shapes and hung on the model's own bones
 * (head, upper chest, feet), sized from the model's measurements. On deck the mask rides on the forehead and the
 * regulator hangs out of sight; underwater the mask is down and the regulator is in.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';

export interface GearColors { frame: string; strap: string; fins: string; tank: string }
export interface TrainerGear {
  /** `on` 0–1 shows the gear at all (off in the picker); maskDown 0 = on the forehead, 1 = over the eyes; regulator 0/1. */
  set(on: number, maskDown: number, regulator: number): void;
  /** Every material the gear draws with (the body fades them along with its own). */
  materials: THREE.Material[];
  dispose(): void;
}

type V3 = [number, number, number];
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
const mix = (a: string, b: string, t: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

export function buildTrainerGear(vrm: VRM, c: GearColors): TrainerGear {
  const H = vrm.humanoid;
  const node = (b: VRMHumanBoneName) => H.getNormalizedBoneNode(b);
  const at = (b: VRMHumanBoneName) => node(b)!.getWorldPosition(new THREE.Vector3());
  const disposables: { dispose(): void }[] = [];

  const ramp = new THREE.DataTexture(new Uint8Array([150, 215, 255]), 3, 1, THREE.RedFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;
  const toon = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp });
  const ink = new THREE.MeshBasicMaterial({ color: '#2a2030', side: THREE.BackSide });
  ink.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normalize(normal) * 0.004;'); };
  ink.customProgramCacheKey = () => 'pw-gear-ink';
  const glass = new THREE.MeshBasicMaterial({ color: '#cdf3ff', transparent: true, opacity: 0.28, depthWrite: false });
  disposables.push(ramp, toon, ink, glass);

  /** Collects shapes for one bone, then merges them into a toon mesh with its ink hull. */
  const parts: THREE.BufferGeometry[] = [];
  const put = (geo: THREE.BufferGeometry, color: string, pos: V3, rot: V3 = [0, 0, 0], scale: V3 | number = 1) => {
    let g = geo; if (g.index) { g = geo.toNonIndexed(); geo.dispose(); }
    g.deleteAttribute('uv');
    const sc = typeof scale === 'number' ? [scale, scale, scale] : scale;
    g.applyMatrix4(_m.compose(_p.set(pos[0], pos[1], pos[2]), _q.setFromEuler(_e.set(rot[0], rot[1], rot[2])), _s.set(sc[0], sc[1], sc[2])));
    const col = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    parts.push(g);
  };
  const finish = (parent: THREE.Object3D) => {
    const g = mergeGeometries(parts, false)!; parts.forEach((x) => x.dispose()); parts.length = 0; disposables.push(g);
    const grp = new THREE.Group(); grp.add(new THREE.Mesh(g, toon), new THREE.Mesh(g, ink)); parent.add(grp);
    return grp;
  };

  // ---- measurements, in the model's own metres (the model faces −Z, +Y up)
  const head = at('head'), eyeL = at('leftEye'), eyeR = at('rightEye');
  const eye = eyeL.clone().add(eyeR).multiplyScalar(0.5).sub(head);        // the eyes' midpoint from the head bone
  const span = Math.max(0.05, eyeL.distanceTo(eyeR));                       // eye to eye
  const face = eye.z - span * 0.72;                                         // where the face's surface is, in front of the eyes
  const groups: THREE.Group[] = [];

  // ---- mask: a strap round the head and a framed lens; the whole thing tips back onto the forehead
  const headNode = node('head')!;
  const mask = new THREE.Group(); mask.position.set(0, eye.y, eye.z + span * 1.05); headNode.add(mask);
  {
    // the frame stands clear of the brow and cheeks (they come further forward than the eyes' own surface: at 12 mm
    // the frame sat inside the face and only its corners showed), the skirt bridging back to the skin
    const w = span * 1.42, h = span * 0.74, z = face - (eye.z + span * 1.05) - 0.036;
    put(new THREE.TorusGeometry(span * 1.62, 0.0075, 6, 36), c.strap, [0, 0.004, 0.002], [Math.PI / 2, 0, 0], [1, 1.16, 1]);
    put(new THREE.TorusGeometry(1, 0.14, 8, 36), c.frame, [0, 0, z], [0, 0, 0], [w, h, 0.05]);
    put(new THREE.TorusGeometry(1, 0.14, 8, 36), mix(c.frame, '#000000', 0.45), [0, 0, z + 0.022], [0, 0, 0], [w * 1.02, h * 1.03, 0.2]);   // the skirt
    put(new THREE.SphereGeometry(span * 0.2, 10, 8), c.frame, [0, -h * 0.82, z - 0.004], [0, 0, 0], [1, 0.8, 0.9]);                          // nose pocket
    const g = finish(mask); groups.push(g);
    const lg = new THREE.CircleGeometry(1, 28); lg.applyMatrix4(_m.compose(_p.set(0, 0, z - 0.003), _q.setFromEuler(_e.set(0, Math.PI, 0)), _s.set(w * 0.9, h * 0.86, 1))); disposables.push(lg);
    const lens = new THREE.Mesh(lg, glass); lens.renderOrder = 3; g.add(lens);
  }
  // ---- regulator: a second stage at the mouth, its hose over the right shoulder
  const regulator = new THREE.Group(); headNode.add(regulator);
  {
    const y = eye.y - span * 0.98, z = face - 0.022;
    put(new THREE.CylinderGeometry(0.027, 0.027, 0.032, 14), '#343943', [0, y, z], [Math.PI / 2, 0, 0]);
    put(new THREE.CylinderGeometry(0.018, 0.018, 0.008, 14), '#aab3c2', [0, y, z - 0.019], [Math.PI / 2, 0, 0]);
    put(new THREE.BoxGeometry(0.046, 0.02, 0.028), '#343943', [0, y, z + 0.022]);
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0.028, y, z), new THREE.Vector3(span * 1.5, y - 0.015, eye.z + 0.01), new THREE.Vector3(span * 1.75, y - 0.06, eye.z + span * 1.3), new THREE.Vector3(span * 0.9, y - 0.14, eye.z + span * 2.3)]);
    put(new THREE.TubeGeometry(curve, 16, 0.008, 6), '#343943', [0, 0, 0]);
    groups.push(finish(regulator));
  }
  // ---- tank: a compact cylinder on a back plate
  {
    const chestBone: VRMHumanBoneName = node('upperChest') ? 'upperChest' : 'chest';
    const sh = at('leftUpperArm').distanceTo(at('rightUpperArm')), back = sh * 0.42;
    const r = sh * 0.2, len = sh * 1.05;
    put(new THREE.BoxGeometry(sh * 0.62, len * 0.82, 0.018), '#2b303a', [0, -0.01, back - r * 0.6]);
    put(new THREE.CylinderGeometry(r, r, len, 18), c.tank, [0, -0.02, back + r * 0.55]);
    put(new THREE.SphereGeometry(r, 18, 10), c.tank, [0, -0.02 + len / 2, back + r * 0.55], [0, 0, 0], [1, 0.6, 1]);
    put(new THREE.SphereGeometry(r, 18, 10), c.tank, [0, -0.02 - len / 2, back + r * 0.55], [0, 0, 0], [1, 0.35, 1]);
    put(new THREE.CylinderGeometry(r * 1.05, r * 1.05, len * 0.14, 18), c.frame, [0, 0.05, back + r * 0.55]);
    put(new THREE.BoxGeometry(r * 0.5, r * 0.6, r * 0.5), '#3a3f4a', [0, -0.02 + len / 2 + r * 0.55, back + r * 0.5]);
    // shoulder straps round to the chest
    for (const sx of [-1, 1]) put(new THREE.TorusGeometry(sh * 0.2, 0.008, 6, 22), mix(c.frame, '#000000', 0.5), [sx * sh * 0.27, 0.035, back * 0.1], [0, Math.PI / 2, 0], [1.25, 1.1, 1]);
    groups.push(finish(node(chestBone)!));
  }
  // ---- fins: a pocket over the toes and a long blade beyond them
  for (const [foot, toes] of [['leftFoot', 'leftToes'], ['rightFoot', 'rightToes']] as const) {
    const f = at(foot), t = node(toes) ? at(toes) : f.clone().add(new THREE.Vector3(0, -0.05, -0.12));
    const d = t.clone().sub(f), len = Math.max(0.08, Math.hypot(d.y, d.z)), tilt = Math.atan2(-d.y, -d.z);   // how far the foot points down
    const blade = new THREE.BoxGeometry(0.15, 0.014, 0.4, 2, 1, 6); blade.translate(0, 0, -0.2);
    { const pa = blade.attributes.position; for (let i = 0; i < pa.count; i++) { const z = -pa.getZ(i); pa.setX(i, pa.getX(i) * (0.72 + z * 1.5)); } blade.computeVertexNormals(); }
    const grp = new THREE.Group(); grp.position.copy(d); grp.rotation.x = -tilt + 0.12; node(foot)!.add(grp);   // at the toes, along the foot
    put(blade, c.fins, [0, -0.012, -0.01]);
    for (const rx of [-0.05, 0, 0.05]) put(new THREE.BoxGeometry(0.009, 0.018, 0.34), mix(c.fins, '#000000', 0.25), [rx * 1.3, -0.01, -0.21]);
    put(new THREE.BoxGeometry(0.105, 0.07, len * 1.15), mix(c.fins, '#000000', 0.3), [0, 0.012, len * 0.42]);
    groups.push(finish(grp));
  }

  const reg = regulator;
  return {
    set(on, maskDown, regulatorIn) {
      const show = on > 0.5;
      for (const g of groups) g.visible = show;
      mask.rotation.x = (1 - maskDown) * 0.78;
      reg.visible = show && regulatorIn > 0.5;
    },
    materials: disposables.filter((d): d is THREE.Material => d instanceof THREE.Material),
    dispose() { for (const d of disposables) d.dispose(); },
  };
}
