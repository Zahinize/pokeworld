/**
 * The trainers' bodies as authored anime models (2026-12-21, USER RULING: hand-modelled characters, not code-built
 * ones). Each trainer is a VRM file under public/models/trainers — restyled from VRoid's CC0 sample avatars (the
 * licence rides in each file's own metadata) — loaded with @pixiv/three-vrm: toon shading with outlines, hair
 * physics, facial expressions and a standard humanoid skeleton come from the file.
 *
 * A loaded trainer answers the same small interface the stage, the portrait page and the reef use: a root whose
 * origin is the hips and which faces −Z, and apply(pose, dt) taking a TrainerPose (src/engine/player/trainerAnim.ts).
 * The pose's joints assume limbs hanging at rest; a VRM rests in a T-pose, so the arms are re-based here.
 */
import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VRM, VRMHumanBoneName, VRMUtils as VRMUtilsType } from '@pixiv/three-vrm';
import { JOINTS, aimArm, type Joint, type TrainerPose } from '@/engine/player/trainerAnim';
import { TRAINER_STYLES } from '@/data/trainerStyles';
import { applyTrainerStyle } from './trainerStyle';
import { buildTrainerGear } from './trainerGear';

export interface TrainerBody {
  /** Origin at the hips; the model faces −Z. */
  root: THREE.Group;
  /** Soles-to-hips and full height in metres. */
  hipsHeight: number;
  height: number;
  /** The right hand, the head and the middle of the skull (attach points and camera targets). */
  hand: THREE.Object3D;
  head: THREE.Object3D;
  headCenter: THREE.Object3D;
  vrm: VRM;
  apply(pose: TrainerPose, dt: number): void;
  /** The right arm's shoulder and elbow angles (for a pose) that put the palm on a point in the world — a two-bone
   *  reach, corrected from frame to frame by where the palm actually ended up. Call it every frame while reaching,
   *  and with null when done. */
  armTo(target: THREE.Vector3 | null): { x: number; z: number; elbow: number } | null;
  /** 1 = solid; below it the whole figure — body, hair, clothes, gear — turns see-through (a faint fading out). */
  setOpacity(a: number): void;
  dispose(): void;
}

/** Which humanoid bone each pose joint drives. */
const BONE: Record<Joint, VRMHumanBoneName> = {
  hips: 'hips', spine: 'spine', chest: 'chest', neck: 'neck', head: 'head',
  shoulderL: 'leftUpperArm', elbowL: 'leftLowerArm', wristL: 'leftHand',
  shoulderR: 'rightUpperArm', elbowR: 'rightLowerArm', wristR: 'rightHand',
  hipL: 'leftUpperLeg', kneeL: 'leftLowerLeg', ankleL: 'leftFoot',
  hipR: 'rightUpperLeg', kneeR: 'rightLowerLeg', ankleR: 'rightFoot',
};
/** How each arm joint is re-based from the T-pose: the upper arm takes the drop itself, the joints below it are
 *  expressed in the dropped frame. */
type Rebase = 'none' | 'drop' | 'conj';
const ARM: Partial<Record<Joint, [Rebase, 1 | -1]>> = {
  shoulderL: ['drop', -1], elbowL: ['conj', -1], wristL: ['conj', -1],
  shoulderR: ['drop', 1], elbowR: ['conj', 1], wristR: ['conj', 1],
};

/**
 * One mesh where the file has many that are drawn identically (performance pass, 2026-12-24). A VRoid model ships
 * every lock of hair as its own skinned mesh — Kai's hair is 83 of them over two materials — and the skin as four;
 * each one is a draw call, and the trainer was over half of the frame's. Skinned meshes that share a parent and
 * placement, the skeleton and its bind, the material (and its outline pass) and the vertex layout are merged into
 * the first of them, in the order three would have drawn them, so the triangles reach the screen exactly as before.
 * Left alone: anything with face shapes (morph targets), anything alpha-BLENDED (its order against its neighbours
 * is part of the picture), hidden meshes. The picture is identical — src/render/perf/trainerParity.ts proves it.
 */
function mergeAlikeMeshes(scene: THREE.Object3D): void {
  const groups = new Map<string, THREE.SkinnedMesh[]>();
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || !m.visible || !m.parent) return;
    const g = m.geometry, mats = Array.isArray(m.material) ? m.material : [m.material];
    if (!g.index || Object.keys(g.morphAttributes).length > 0 || mats.some((x) => x.transparent)) return;
    // no groups, or MToon's surface + outline passes: each group spans the whole mesh
    const n = g.index.count;
    if (!g.groups.every((q) => q.start === 0 && (q.count === n || q.count === Infinity))) return;
    const layout = Object.keys(g.attributes).sort().map((k) => { const a = g.attributes[k]; return `${k}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}:${(a as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute ? 'i' : ''}`; }).join(',');
    if (layout.includes(':i')) return;
    const key = [m.parent.uuid, m.skeleton.uuid, m.bindMode, m.bindMatrix.elements.join(','), m.matrix.elements.join(','), mats.map((x) => x.uuid).join('+'),
      g.groups.map((q) => q.materialIndex).join('/'), m.renderOrder, m.layers.mask, layout].join('|');
    const list = groups.get(key); if (list) list.push(m); else groups.set(key, [m]);
  });
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.id - b.id);   // equal-depth opaque meshes of one material are drawn in id order: keep it
    const merged = mergeGeometries(list.map((m) => m.geometry), false);
    if (!merged || !merged.index) continue;
    const first = list[0];
    for (const q of first.geometry.groups) merged.addGroup(0, merged.index.count, q.materialIndex);
    for (const m of list) { m.geometry.dispose(); if (m !== first) m.removeFromParent(); }
    first.geometry = merged;
  }
}

/** The VRM libraries, fetched the first time a trainer is needed (performance pass, 2026-12-24): they are a sizeable
 *  chunk the landing page has no use for, so they stay out of the first download. */
let libsP: Promise<{ loader: GLTFLoader; VRMUtils: typeof VRMUtilsType }> | null = null;
const libs = () => (libsP ??= Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('@pixiv/three-vrm')]).then(([g, v]) => {
  const loader = new g.GLTFLoader();
  loader.register((parser) => new v.VRMLoaderPlugin(parser));
  return { loader, VRMUtils: v.VRMUtils };
}));

export const trainerModelUrl = (id: string) => `/models/trainers/${id}.vrm`;

// ---------------------------------------------------------------------------------------------------------------
// A body's images, off the CPU once the GPU has them (MEMORY PASS 2026-12-24)
// ---------------------------------------------------------------------------------------------------------------
// A trainer carries ~46 MB of decoded images (ImageBitmaps from the file, canvases for the re-toned garments). They
// are needed until the renderer uploads them, then never again — the GPU draws from its own copy — yet three.js keeps
// them for as long as the texture lives: 46 MB through a whole dive, three times that in the boat scenes. So each
// image is closed the moment its last upload is done. Nothing on screen changes; the sprite sheets have long done
// the same (sprites.ts releasePixels). What it costs: a lost GPU context can no longer be refilled from the image,
// so a restored context reloads the bodies instead (trainerContextRestored → the components' effects).

/** What makes three.js give two textures of one image separate GPU textures (WebGLTextures.getTextureCacheKey). */
const gpuKey = (t: THREE.Texture) => [t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.anisotropy, t.internalFormat, t.format, t.type, t.generateMipmaps, t.premultiplyAlpha, t.flipY, t.unpackAlignment, t.colorSpace].join();
function texturesOf(scene: THREE.Object3D): Set<THREE.Texture> {
  const out = new Set<THREE.Texture>();
  const take = (v: unknown) => { if (v && (v as THREE.Texture).isTexture) out.add(v as THREE.Texture); };
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const mat of m ? (Array.isArray(m) ? m : [m]) : []) {
      for (const k in mat) take((mat as unknown as Record<string, unknown>)[k]);
      const u = (mat as THREE.ShaderMaterial).uniforms;
      if (u) for (const k in u) take(u[k]?.value);
    }
  });
  return out;
}
function freeImage(image: unknown): boolean {
  if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) { image.close(); return true; }
  if (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement) { image.width = 1; image.height = 1; return true; }
  return false;
}
/**
 * Close every image of `scene` once the renderer has uploaded it. An image may back several textures; three.js
 * uploads it once per distinct `gpuKey` and calls `onUpdate` on the texture that triggered each upload, so the image
 * goes when as many uploads have been seen as there are keys. One never drawn (a hidden part) simply keeps its image.
 */
function releaseImagesAfterUpload(scene: THREE.Object3D): void {
  const bySource = new Map<THREE.Source, { keys: Set<string>; seen: number; done: boolean }>();
  const textures = texturesOf(scene);
  for (const t of textures) {
    let e = bySource.get(t.source);
    if (!e) bySource.set(t.source, e = { keys: new Set(), seen: 0, done: false });
    e.keys.add(gpuKey(t));
  }
  for (const t of textures) {
    const before = t.onUpdate as unknown as ((tx: THREE.Texture) => void) | null;
    (t as unknown as { onUpdate: (tx: THREE.Texture) => void }).onUpdate = (tx) => {
      before?.(tx);
      const e = bySource.get(t.source);
      if (!e || e.done || ++e.seen < e.keys.size) return;
      e.done = true;
      freeImage(t.source.data);
    };
  }
}

/** A restored GPU context has none of the released images: every component holding a body reloads it. */
let contextEpoch = 0;
const epochSubs = new Set<() => void>();
export function trainerContextRestored(): void { contextEpoch++; for (const f of epochSubs) f(); }
export const subscribeTrainerEpoch = (f: () => void) => { epochSubs.add(f); return () => { epochSubs.delete(f); }; };
export const trainerEpoch = () => contextEpoch;

/** A model file is downloaded once however many bodies are built from it at the same moment (the picker, the reef
 *  and the boat scenes each parse their own) — and its bytes are let go a little after the last body made from them
 *  (MEMORY PASS 2026-12-24: 4–11 MB used to stay for the life of the page). A later load asks the browser again,
 *  which answers from its own cache. */
const FILE_REST_MS = 20000;
const files = new Map<string, { bytes: Promise<ArrayBuffer>; users: number; timer: ReturnType<typeof setTimeout> | null }>();
function holdFile(url: string): Promise<ArrayBuffer> {
  let e = files.get(url);
  if (!e) {
    const bytes = fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); });
    e = { bytes, users: 0, timer: null };
    files.set(url, e);
    bytes.catch(() => { if (files.get(url)?.bytes === bytes) files.delete(url); });   // a failed download is asked for again next time
  }
  if (e.timer) { clearTimeout(e.timer); e.timer = null; }
  e.users++;
  return e.bytes;
}
function dropFile(url: string): void {
  const e = files.get(url);
  if (!e || --e.users > 0) return;
  e.users = 0;
  if (e.timer) clearTimeout(e.timer);
  e.timer = setTimeout(() => { if (files.get(url) === e && e.users === 0) files.delete(url); }, FILE_REST_MS);
}
// DEV: a hot reload of this module lets the old copy's downloaded bytes go at once
(import.meta as { hot?: { dispose(cb: () => void): void } }).hot?.dispose(() => { for (const e of files.values()) if (e.timer) clearTimeout(e.timer); files.clear(); });

/** Start a trainer's download (and the libraries') ahead of need — the mission brief does this, so the reef and the
 *  arrival scene do not start waiting for megabytes only when they are already on screen. */
export function preloadTrainerModel(id: string): void {
  void libs().catch(() => {});
  const url = trainerModelUrl(id);
  void holdFile(url).catch(() => {}).finally(() => dropFile(url));   // held for FILE_REST_MS: long enough for the dive that follows the brief
}

/** How to load a body. `merge: false` keeps the file's own primitives apart and `url` loads another file (`{id}` in
 *  it is the trainer's id) — both exist
 *  for the parity check (src/render/perf/trainerParity.ts), which compares a reference against a candidate. */
export interface TrainerLoadOptions {
  merge?: boolean; url?: string;
  /** Keep the decoded images on the CPU after their upload (a tool that draws one body with several renderers). */
  keepImages?: boolean;
}

export async function loadTrainerBody(id: string, opts: TrainerLoadOptions = {}): Promise<TrainerBody> {
  const fileUrl = opts.url ? opts.url.replace('{id}', id) : trainerModelUrl(id);
  let gltf: Awaited<ReturnType<GLTFLoader['parseAsync']>>, VRMUtils: typeof VRMUtilsType;
  try {
    const [l, file] = await Promise.all([libs(), holdFile(fileUrl)]);
    VRMUtils = l.VRMUtils;
    gltf = await l.loader.parseAsync(file, '');
  } finally { dropFile(fileUrl); }
  const vrm = gltf.userData.vrm as VRM;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  vrm.scene.traverse((o) => { o.frustumCulled = false; });
  const style = TRAINER_STYLES[id];
  const styled = style ? applyTrainerStyle(vrm, style) : [];
  if (opts.merge !== false) mergeAlikeMeshes(vrm.scene);   // after the style: it decides what is hidden
  // an image the style replaced with a re-toned copy is on no material any more: it goes now, not at the next GC
  {
    const used = new Set([...texturesOf(vrm.scene)].map((t) => t.source));
    const all = (await gltf.parser.getDependencies('texture').catch(() => [])) as THREE.Texture[];
    for (const t of all) if (t && !used.has(t.source)) { freeImage(t.source.data); t.dispose(); }
  }
  if (!opts.keepImages) releaseImagesAfterUpload(vrm.scene);

  const H = vrm.humanoid;
  const node = (b: VRMHumanBoneName) => H.getNormalizedBoneNode(b);
  vrm.scene.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const gear = style ? buildTrainerGear(vrm, style.gear) : null;
  gear?.set(0, 0, 0);
  // measured in the file's own metres, before the trainer's scale: hips and head above the soles, the crown
  const k = style?.scale ?? 1;
  const hips0 = node('hips')!.getWorldPosition(v).y;
  const head = node('head')!;
  const head0 = head.getWorldPosition(v).y;
  const top0 = new THREE.Box3().setFromObject(vrm.scene).max.y;
  const hipsHeight = hips0 * k, height = top0 * k;

  const root = new THREE.Group(); root.name = `trainer:${id}`;
  vrm.scene.position.y = -hips0; root.add(vrm.scene); root.scale.setScalar(k);
  const headCenter = new THREE.Object3D(); headCenter.position.set(0, (top0 - head0) * 0.46, 0); head.add(headCenter);
  // the palm: a normalized bone keeps the model's axes at rest, and at rest (the T-pose) the right arm runs along +X
  const hand = new THREE.Object3D(); hand.position.set(0.075, -0.015, 0); node('rightHand')!.add(hand);

  // the T-pose's arm, dropped to hang: +X (the right arm) turns −90° about Z, −X (the left) +90°
  const drop = { 1: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2), [-1]: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2) } as Record<number, THREE.Quaternion>;
  const undo = { 1: drop[1].clone().invert(), [-1]: drop[-1].clone().invert() } as Record<number, THREE.Quaternion>;
  const bones = JOINTS.map((j) => node(BONE[j]));
  const e = new THREE.Euler(), q = new THREE.Quaternion();
  const X = vrm.expressionManager;
  // the fingers: at rest (the T-pose) they run along the arm, palms down, so a curl turns each joint about Z — one
  // way for the right hand, the other for the left; the thumb lies in the palm's plane and swings about Y
  const AX_Z = new THREE.Vector3(0, 0, 1), AX_Y = new THREE.Vector3(0, 1, 0);
  const fingersOf = (side: 'left' | 'right') => ['Index', 'Middle', 'Ring', 'Little'].flatMap((f) => ['Proximal', 'Intermediate', 'Distal'].map((s) => node(`${side}${f}${s}` as VRMHumanBoneName))).filter((n): n is THREE.Object3D => !!n);
  const thumbOf = (side: 'left' | 'right') => ['Metacarpal', 'Proximal', 'Distal'].map((s) => node(`${side}Thumb${s}` as VRMHumanBoneName));
  const hands = [
    { sign: 1, fingers: fingersOf('left'), thumb: thumbOf('left') },
    { sign: -1, fingers: fingersOf('right'), thumb: thumbOf('right') },
  ];
  const setHand = (h: (typeof hands)[number], curl: number, thumb: number) => {
    q.setFromAxisAngle(AX_Z, h.sign * curl * 1.42);
    for (const f of h.fingers) f.quaternion.copy(q);
    // thumb > 0 folds it over the fingers (and curls its tip), thumb < 0 sticks it out square to them
    const fold = Math.max(0, thumb), out = Math.max(0, -thumb);
    h.thumb[0]?.quaternion.setFromAxisAngle(AX_Y, h.sign * (fold * 0.55 - out * 0.42));
    h.thumb[1]?.quaternion.setFromAxisAngle(AX_Y, h.sign * (fold * 0.6 - out * 0.1));
    h.thumb[2]?.quaternion.setFromAxisAngle(AX_Y, h.sign * fold * 0.7);
  };

  // the right arm as two bones — shoulder to elbow, elbow to palm — for reaching a point
  const armUp = node('rightUpperArm')!, armLow = node('rightLowerArm')!;
  const lenA = armUp.getWorldPosition(new THREE.Vector3()).distanceTo(armLow.getWorldPosition(new THREE.Vector3())) * k;
  const lenB = armLow.getWorldPosition(new THREE.Vector3()).distanceTo(hand.getWorldPosition(new THREE.Vector3())) * k;
  const reach = { out: { x: 0, z: 0, elbow: 0 }, corr: new THREE.Vector3(), last: new THREE.Vector3(), live: false, s: new THREE.Vector3(), d: new THREE.Vector3(), q: new THREE.Quaternion(), p: new THREE.Vector3() };
  function armTo(target: THREE.Vector3 | null) {
    const r = reach;
    if (!target) { r.live = false; r.corr.set(0, 0, 0); return null; }
    // last frame's miss (the pose's shoulder turn is not exactly the arm's plane) is fed back into the aim
    if (r.live) { hand.getWorldPosition(r.p); r.corr.add(r.d.copy(r.last).sub(r.p).multiplyScalar(0.6)); if (r.corr.length() > 0.18) r.corr.setLength(0.18); }
    r.live = true; r.last.copy(target);
    armUp.getWorldPosition(r.s); armUp.parent!.getWorldQuaternion(r.q).invert();
    r.d.copy(target).add(r.corr).sub(r.s);
    const dist = Math.max(Math.abs(lenA - lenB) + 0.02, Math.min(lenA + lenB - 0.004, r.d.length()));
    r.d.normalize().applyQuaternion(r.q);
    const [ax, az] = aimArm(r.d.x, r.d.y, r.d.z);
    const alpha = Math.acos(Math.max(-1, Math.min(1, (lenA * lenA + dist * dist - lenB * lenB) / (2 * lenA * dist))));
    const gamma = Math.acos(Math.max(-1, Math.min(1, (lenA * lenA + lenB * lenB - dist * dist) / (2 * lenA * lenB))));
    r.out.x = ax - alpha; r.out.z = az; r.out.elbow = Math.PI - gamma;   // the upper arm under the line to the point, the forearm bent up onto it
    return r.out;
  }

  // fading: every material of the figure, with what it was before the fade
  const gearMats = gear?.materials ?? [];
  const mats: { m: THREE.Material; transparent: boolean; opacity: number; outline: boolean }[] = [];
  { const seen = new Set<THREE.Material>();
    const take = (m: THREE.Material) => { if (seen.has(m)) return; seen.add(m); mats.push({ m, transparent: m.transparent, opacity: m.opacity, outline: !!(m as { isOutline?: boolean }).isOutline || (m.side === THREE.BackSide && gearMats.includes(m)) }); };
    vrm.scene.traverse((o) => { const mm = (o as THREE.Mesh).material; if (!mm) return; for (const m of Array.isArray(mm) ? mm : [mm]) take(m); });
    for (const m of gearMats) take(m); }
  let faded = false;
  function setOpacity(a: number) {
    const fade = a < 0.999;
    if (fade !== faded) {
      faded = fade;
      // the ink outlines are back faces: seen through a fading body they would darken it, so they go at once
      for (const x of mats) { x.m.transparent = fade || x.transparent; x.m.visible = !(fade && x.outline); x.m.needsUpdate = true; if (!fade) x.m.opacity = x.opacity; }
    }
    if (fade) for (const x of mats) x.m.opacity = x.opacity * a;
  }

  function apply(pose: TrainerPose, dt: number) {
    const r = pose.rot;
    for (let i = 0; i < JOINTS.length; i++) {
      const b = bones[i]; if (!b) continue;
      q.setFromEuler(e.set(r[i * 3], r[i * 3 + 1], r[i * 3 + 2], 'XYZ'));
      const a = ARM[JOINTS[i]];
      if (!a) b.quaternion.copy(q);
      else if (a[0] === 'drop') b.quaternion.copy(q).multiply(drop[a[1]]);
      else b.quaternion.copy(undo[a[1]]).multiply(q).multiply(drop[a[1]]);
    }
    if (X) {
      X.setValue('blink', pose.blink > 0.5 ? 1 : 0);
      X.setValue('happy', pose.mood > 0.5 ? 1 : 0);
      X.setValue('sad', pose.pain);
    }
    setHand(hands[0], pose.curlL, pose.thumbL); setHand(hands[1], pose.curlR, pose.thumbR);
    gear?.set(pose.gear, pose.maskDown, pose.regulator);
    vrm.update(dt);
  }

  return {
    root, hipsHeight, height, hand, head, headCenter, vrm, apply, armTo, setOpacity,
    dispose() { VRMUtils.deepDispose(vrm.scene); for (const t of styled) t.dispose(); gear?.dispose(); },
  };
}
