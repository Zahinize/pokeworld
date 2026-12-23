/**
 * Wailord's lore, drawn (FLOAT_WHALE, USER RULING 2026-12-23). Render-only — everything is read from the simulation:
 *  · BREACHING SHOCK: for every ring in `eco.shocks`, a band of foam racing out over the swell and, hanging under it, a
 *    curtain of pressure that is dense at the surface and gone by SHOCK_SAFE_DEPTH — the picture of "dive under it".
 *  · THE SOUNDING: once the spot is locked, a column of bubbles from the sand up to where the ram will arrive and a ring
 *    on the sand beneath it, the width of the hit; it lingers a moment as the whale bursts through.
 *  · THE HERD: two tilted rings turning round the ball while it holds, brighter as the whale charges it.
 *  · AMNESIA: a slow violet shell breathing round the whale while its Sp. Def is raised.
 * Every mesh is hidden, and none of its uniforms written, while its cue is idle (the effect layers' rule since the
 * 2026-12-24 performance pass).
 */
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { session } from '@/engine/GameSession';
import { FLOAT_WHALE as W } from '@/data/combatConfig';
import { GAME } from '@/data/gameConfig';
import { floorY } from '@/engine/world/terrain';

const RINGS = 3;

const VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vPos;
void main() { vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
/** The foam band: a flat disc whose colour lives in a thin annulus at its rim. */
const FOAM = /* glsl */ `
uniform float uAlpha, uTime;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0; float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float band = smoothstep(0.80, 0.93, r) * (1.0 - smoothstep(0.96, 1.0, r));
  float trail = smoothstep(0.45, 0.9, r) * 0.22;
  float froth = 0.75 + 0.25 * sin(a * 37.0 + uTime * 9.0) * sin(a * 11.0 - uTime * 5.0);
  gl_FragColor = vec4(mix(vec3(0.55, 0.85, 1.0), vec3(1.0), band), uAlpha * (band * froth + trail));
}
`;
/** The curtain under the ring: full at the top edge (the surface), fading out toward the bottom (the safe depth). */
const CURTAIN = /* glsl */ `
uniform float uAlpha, uTime;
varying vec2 vUv;
void main() {
  float k = vUv.y; // 1 at the surface
  float streak = 0.6 + 0.4 * sin(vUv.x * 190.0 + uTime * 3.0);
  gl_FragColor = vec4(0.72, 0.92, 1.0, uAlpha * k * k * streak);
}
`;
/** The bubble column: beads streaming upward round an open tube, thinner toward the top. */
const COLUMN = /* glsl */ `
uniform float uAlpha, uTime;
varying vec2 vUv;
void main() {
  float u = vUv.x * 28.0, v = vUv.y * 9.0 - uTime * 3.2;
  vec2 c = fract(vec2(u, v + floor(u) * 0.37)) - 0.5;
  float bead = smoothstep(0.34, 0.12, length(c));
  float body = 0.12 + 0.2 * (1.0 - vUv.y);
  gl_FragColor = vec4(0.82, 0.96, 1.0, uAlpha * (bead * 0.8 + body) * (1.0 - 0.45 * vUv.y));
}
`;
/** A plain soft ring (the mark on the sand, the herd's rings). */
const RING = /* glsl */ `
uniform float uAlpha; uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0; float r = length(p);
  float band = smoothstep(0.78, 0.9, r) * (1.0 - smoothstep(0.93, 1.0, r));
  if (band < 0.01) discard;
  gl_FragColor = vec4(uColor, uAlpha * band);
}
`;
/** The Amnesia shell: bright at the silhouette's edge, clear through the middle. */
const SHELL = /* glsl */ `
uniform float uAlpha, uTime;
varying vec3 vPos;
void main() {
  float rim = pow(1.0 - abs(normalize(vPos).z), 2.0);
  float wave = 0.7 + 0.3 * sin(vPos.y * 6.0 - uTime * 2.0);
  gl_FragColor = vec4(0.78, 0.66, 1.0, uAlpha * rim * wave);
}
`;

function mat(frag: string, uniforms: Record<string, THREE.IUniform>, additive = true) {
  return new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: frag, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
}
function hidden<T extends THREE.Object3D>(o: T, order = 6): T { o.visible = false; o.frustumCulled = false; o.renderOrder = order; return o; }

export function WhaleFx() {
  const fx = useMemo(() => {
    const disc = new THREE.PlaneGeometry(2, 2); disc.rotateX(-Math.PI / 2);
    const tube = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true);
    const rings = Array.from({ length: RINGS }, () => {
      const foamM = mat(FOAM, { uAlpha: { value: 0 }, uTime: { value: 0 } }), curtM = mat(CURTAIN, { uAlpha: { value: 0 }, uTime: { value: 0 } });
      return { foam: hidden(new THREE.Mesh(disc, foamM)), foamM, curtain: hidden(new THREE.Mesh(tube, curtM)), curtM };
    });
    const colM = mat(COLUMN, { uAlpha: { value: 0 }, uTime: { value: 0 } });
    const markM = mat(RING, { uAlpha: { value: 0 }, uColor: { value: new THREE.Color('#e8f8ff') } });
    const herdM = [0, 1].map(() => mat(RING, { uAlpha: { value: 0 }, uColor: { value: new THREE.Color('#7dd3fc') } }));
    const shellM = mat(SHELL, { uAlpha: { value: 0 }, uTime: { value: 0 } });
    return {
      rings,
      column: hidden(new THREE.Mesh(tube, colM)), colM, mark: hidden(new THREE.Mesh(disc, markM)), markM,
      herd: herdM.map((m) => hidden(new THREE.Mesh(disc, m))), herdM,
      shell: hidden(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), shellM), 7), shellM,
      linger: 0, lx: 0, ly: 0, lz: 0, lr: 1, lf: 0, // the column's last pose, so it can fade after the ram
    };
  }, []);

  useFrame((_, dt) => {
    const eco = session.eco;
    const t = eco?.time ?? 0;
    // ---- the shock rings
    const shocks = eco?.shocks ?? [];
    for (let i = 0; i < RINGS; i++) {
      const r = fx.rings[i], s = shocks[i];
      if (!s) { if (r.foam.visible) { r.foam.visible = false; r.curtain.visible = false; } continue; }
      const rad = Math.max(0.5, s.t * W.SHOCK_SPEED), k = Math.min(1, rad / W.SHOCK_R);
      const a = (1 - k * k) * Math.min(1, s.t * 8);
      if (a <= 0.01) { r.foam.visible = false; r.curtain.visible = false; continue; }
      r.foam.position.set(s.x, GAME.SURFACE_Y - 0.08, s.z); r.foam.scale.setScalar(rad);
      r.foamM.uniforms.uAlpha.value = 0.95 * a; r.foamM.uniforms.uTime.value = t;
      r.curtain.position.set(s.x, GAME.SURFACE_Y - W.SHOCK_SAFE_DEPTH / 2, s.z); r.curtain.scale.set(rad * 0.94, W.SHOCK_SAFE_DEPTH, rad * 0.94);
      r.curtM.uniforms.uAlpha.value = 0.5 * a; r.curtM.uniforms.uTime.value = t;
      r.foam.visible = true; r.curtain.visible = true;
    }
    // ---- the whale's own cues (one Wailord fights at a time; the first found is drawn)
    let whale = null as null | NonNullable<typeof eco>['alive'][number];
    if (eco?.bossesActive) for (const e of eco.alive) if (e.whale && e.state !== 'ko' && e.state !== 'caught') { whale = e; break; }
    const w = whale?.whale;
    // the sounding's column and its mark on the sand
    const size = whale ? whale.species.size : 9;
    if (whale && w && ((w.mode === 'sound' && w.h === 1) || w.mode === 'rise')) {
      const fy = floorY(w.mode === 'rise' ? whale.x : w.x1, w.mode === 'rise' ? whale.z : w.z1);
      fx.lx = w.mode === 'rise' ? whale.x : w.x1; fx.lz = w.mode === 'rise' ? whale.z : w.z1; fx.lf = fy; fx.ly = w.y1 + size * 0.3; fx.lr = size * 0.55 + 1.1;
      fx.linger = 0.6;
    } else if (fx.linger > 0) fx.linger -= dt;
    if (fx.linger > 0) {
      const a = Math.min(1, fx.linger / 0.6);
      const h = Math.max(1, fx.ly - fx.lf);
      fx.column.position.set(fx.lx, fx.lf + h / 2, fx.lz); fx.column.scale.set(fx.lr, h, fx.lr);
      fx.colM.uniforms.uAlpha.value = 0.5 * a; fx.colM.uniforms.uTime.value = t;
      fx.mark.position.set(fx.lx, fx.lf + 0.15, fx.lz); fx.mark.scale.setScalar(fx.lr);
      fx.markM.uniforms.uAlpha.value = (0.55 + 0.35 * Math.sin(t * 14)) * a;
      fx.column.visible = true; fx.mark.visible = true;
    } else if (fx.column.visible) { fx.column.visible = false; fx.mark.visible = false; }
    // the herd's rings
    const herding = !!w && w.herdIds.length > 0 && !w.herdBroken;
    for (let i = 0; i < 2; i++) {
      const m = fx.herd[i];
      if (!herding || !w) { if (m.visible) m.visible = false; continue; }
      m.position.set(w.herdX, w.herdY, w.herdZ); m.scale.setScalar(W.HERD_BALL_R + 1.2 + i * 0.5);
      m.rotation.set((i ? -1 : 1) * 0.5, t * (i ? -1.6 : 1.3), (i ? 1 : -1) * 0.35);
      fx.herdM[i].uniforms.uAlpha.value = w.mode === 'gulp' ? 0.9 : 0.4 + 0.15 * Math.sin(t * 5 + i);
      m.visible = true;
    }
    // Amnesia
    if (whale && w && w.amnesia === 1) {
      const left = w.amnesiaUntil - t;
      fx.shell.position.set(whale.x, whale.y, whale.z); fx.shell.scale.setScalar(size * (0.72 + 0.04 * Math.sin(t * 1.6)));
      fx.shellM.uniforms.uAlpha.value = 0.5 * Math.min(1, left / 1.5, (W.AMNESIA_FOR - left) / 0.6 + 0.2); fx.shellM.uniforms.uTime.value = t;
      fx.shell.visible = true;
    } else if (fx.shell.visible) fx.shell.visible = false;
  });

  return (
    <>
      {fx.rings.map((r, i) => <group key={i}><primitive object={r.foam} /><primitive object={r.curtain} /></group>)}
      <primitive object={fx.column} /><primitive object={fx.mark} />
      {fx.herd.map((m, i) => <primitive key={i} object={m} />)}
      <primitive object={fx.shell} />
    </>
  );
}
