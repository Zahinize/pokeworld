/**
 * Whirlpool's funnel (WHIRLPOOL). Around every trapped Pokémon — and around the trainer when they are the one
 * caught — a sleeve of thin white-cyan ribbons spirals up and outward, narrow at the foot and wide at the mouth,
 * turning with the victim's spins. Designed from the games' frames: a tall twisting column of water streaks with the
 * foe tumbling inside and spray spinning off it. Each ribbon is a helical strip (vertical width, so it wraps the
 * funnel like tape) that fades at both ends and carries running light-streaks; the whole sleeve eases in over
 * 0.25 s and unwinds over the last 0.4 s. Additive, no depth write, so it glows through the water.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { session } from '@/engine/GameSession';

const POOL = 12;     // funnels at once (Primal Kyogre's free whirlpools, PRIMAL.VORTEX_N, join the cast ones)
const STRANDS = 8;   // ribbons per funnel
const SEG = 40;      // points along a ribbon
const WINDS = 1.7;   // helical turns a ribbon makes from foot to mouth

const VERT = /* glsl */ `
attribute float aU; attribute float aS;
varying float vU, vS;
void main() { vU = aU; vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const FRAG = /* glsl */ `
uniform float uAlpha, uTime; uniform vec3 uColor, uColor2;
varying float vU, vS;
void main() {
  float ends = pow(sin(vU * 3.14159), 0.6);                       // fades at the foot and the mouth
  float streak = 0.5 + 0.5 * sin(vU * 34.0 - uTime * 11.0 + vS * 1.7); // light racing up the ribbon
  float a = uAlpha * ends * (0.3 + 0.7 * streak);
  vec3 c = mix(uColor, uColor2, clamp(0.2 + 0.8 * streak * vU, 0.0, 1.0));
  gl_FragColor = vec4(c, a);
}
`;

interface Funnel { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.ShaderMaterial; pos: Float32Array; key: number; age: number }

function makeFunnel(): Funnel {
  const n = STRANDS * SEG;
  const pos = new Float32Array(n * 2 * 3);
  const u = new Float32Array(n * 2), s = new Float32Array(n * 2);
  const idx: number[] = [];
  for (let k = 0; k < STRANDS; k++) {
    for (let j = 0; j < SEG; j++) {
      const v = (k * SEG + j) * 2;
      u[v] = u[v + 1] = j / (SEG - 1); s[v] = s[v + 1] = k;
      if (j < SEG - 1) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aU', new THREE.BufferAttribute(u, 1));
  geo.setAttribute('aS', new THREE.BufferAttribute(s, 1));
  geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color('#7dd3fc') }, uColor2: { value: new THREE.Color('#ffffff') } },
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 6;
  return { mesh, geo, mat, pos, key: -1, age: 0 };
}

/** Lay the ribbons for a funnel centred at (cx, cy, cz) around a body of `size`, turned to `ang`. */
function layFunnel(f: Funnel, cx: number, cy: number, cz: number, size: number, ang: number) {
  const pos = f.pos;
  const foot = cy - size * 0.9, height = size * 2.8, halfW = size * 0.055; // thin streaks, like the games' frames
  for (let k = 0; k < STRANDS; k++) {
    const off = (k / STRANDS) * Math.PI * 2;
    for (let j = 0; j < SEG; j++) {
      const u = j / (SEG - 1);
      const r = size * (0.55 + 1.15 * u * u);
      const th = ang + off + u * Math.PI * 2 * WINDS;
      const x = cx + Math.cos(th) * r, z = cz + Math.sin(th) * r, y = foot + u * height;
      const v = ((k * SEG + j) * 2) * 3;
      pos[v] = x; pos[v + 1] = y - halfW; pos[v + 2] = z;
      pos[v + 3] = x; pos[v + 4] = y + halfW; pos[v + 5] = z;
    }
  }
  (f.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
}

export function WhirlpoolFx() {
  const funnels = useMemo(() => Array.from({ length: POOL }, makeFunnel), []);
  useFrame((_, dt) => {
    const eco = session.eco;
    const t = eco?.time ?? 0;
    // who is caught this frame: trapped Pokémon (key = entity id) and the trainer (key = -2)
    const live: { key: number; x: number; y: number; z: number; size: number; k: number; left: number; turns: number }[] = [];
    // Primal Kyogre's free whirlpools (PRIMAL): standing funnels, each turning on through its life
    const vs = eco?.vortices ?? [];
    for (let i = 0; i < vs.length && live.length < POOL; i++) {
      const v = vs[i];
      live.push({ key: -100 - i, x: v.x, y: v.y, z: v.z, size: v.r * 0.65, k: 1 - v.t / v.dur, left: v.t, turns: v.dur / 0.9 }); // the mouth (1.7 × size) matches the catch radius
    }
    if (eco) for (const e of eco.alive) {
      if (e.trap.t <= 0) continue;
      // whirled inside a free vortex: its funnel is already there
      if (vs.some((v) => Math.hypot(v.x - e.trap.cx, v.z - e.trap.cz) < 0.5)) continue;
      live.push({ key: e.id, x: e.trap.cx, y: e.trap.cy + (1 - e.trap.t / e.trap.dur) * e.species.size * 0.3, z: e.trap.cz, size: e.species.size * e.scaleMul, k: 1 - e.trap.t / e.trap.dur, left: e.trap.t, turns: e.trap.turns });
      if (live.length >= POOL) break;
    }
    const pt = session.playerTrap;
    if (pt && live.length < POOL && !vs.some((v) => Math.hypot(v.x - session.player.x, v.z - session.player.z) < v.r + 0.5)) { const p = session.player; live.push({ key: -2, x: p.x, y: p.y - 0.2, z: p.z, size: 1.7, k: 1 - pt.t / pt.dur, left: pt.t, turns: pt.turns }); }
    // keep a funnel on the same victim between frames (so its ease-in does not restart); free the rest
    const used = new Set<Funnel>();
    for (const L of live) {
      let f = funnels.find((q) => q.key === L.key && !used.has(q)) ?? funnels.find((q) => q.key === -1 && !used.has(q)) ?? funnels.find((q) => !used.has(q));
      if (!f) break;
      if (f.key !== L.key) { f.key = L.key; f.age = 0; }
      used.add(f);
      f.age += dt;
      const ease = Math.min(1, f.age / 0.25) * Math.min(1, L.left / 0.4);
      layFunnel(f, L.x, L.y, L.z, L.size, L.k * L.turns * Math.PI * 2);
      f.mat.uniforms.uAlpha.value = 0.72 * ease;
      f.mat.uniforms.uTime.value = t;
      f.mesh.visible = true;
    }
    for (const f of funnels) if (!used.has(f)) { f.key = -1; f.age = 0; f.mesh.visible = false; }
  });
  return <>{funnels.map((f, i) => <primitive key={i} object={f.mesh} />)}</>;
}
