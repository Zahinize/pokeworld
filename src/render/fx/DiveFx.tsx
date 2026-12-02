/**
 * Dive's two pools (DIVE), designed from the Unite reference: where the caster vanishes a round pool of churning blue
 * opens — a dark body with paler swirl-streaks spiralling inward, a bright white-blue rim — and turns slowly while the
 * caster sinks through it, lingering a moment after; where it bursts out a second pool opens under the target and a
 * crown of jagged white spray shards leaps up off its rim, splays outward and falls back. Render-only: everything is
 * read from Entity.dive (phase, entry point, exit point). Pools live on their own clocks, so they finish fading after
 * the dive itself is over. Normal blending — the body must read dark over bright sand.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { session } from '@/engine/GameSession';
import { DIVE } from '@/data/combatConfig';

const POOL = 10;        // pools at once (two per dive)
const SHARDS = 12;      // spray shards on an exit pool's crown
const CROWN_T = 0.55;   // seconds the crown leaps and falls
const IN_FADE = 0.5, OUT_LIFE = 1.1;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const FRAG = /* glsl */ `
uniform float uAlpha, uTime, uSpin;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x) + uSpin;
  // three swirl arms winding inward, racing with time; brighter toward the rim
  float sw = sin(a * 3.0 + r * 13.0 - uTime * 7.0);
  float streak = smoothstep(0.45, 0.95, sw) * (0.35 + 0.65 * r);
  vec3 deep = vec3(0.03, 0.10, 0.30), body = vec3(0.10, 0.32, 0.78), pale = vec3(0.62, 0.90, 1.0), rimC = vec3(0.87, 0.97, 1.0);
  vec3 c = mix(deep, body, smoothstep(0.0, 0.55, r));
  c = mix(c, pale, streak * 0.75);
  float rim = smoothstep(0.80, 0.91, r) * (1.0 - smoothstep(0.94, 1.0, r));
  c = mix(c, rimC, rim * 0.9);
  float alpha = uAlpha * (1.0 - smoothstep(0.93, 1.0, r)) * (0.92 - 0.18 * r + rim * 0.2);
  gl_FragColor = vec4(c, alpha);
}
`;

interface Pool {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial;
  crown: THREE.Mesh; crownGeo: THREE.BufferGeometry; crownMat: THREE.MeshBasicMaterial; crownPos: Float32Array; seeds: Float32Array;
  key: number; out: boolean; x: number; y: number; z: number; size: number; age: number; life: number;
}

function makePool(): Pool {
  const geo = new THREE.PlaneGeometry(2, 2); geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({ uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 }, uSpin: { value: 0 } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 5;
  const crownPos = new Float32Array(SHARDS * 3 * 3);
  const crownGeo = new THREE.BufferGeometry(); crownGeo.setAttribute('position', new THREE.BufferAttribute(crownPos, 3));
  const crownMat = new THREE.MeshBasicMaterial({ color: '#e8f8ff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const crown = new THREE.Mesh(crownGeo, crownMat); crown.frustumCulled = false; crown.visible = false; crown.renderOrder = 6;
  const seeds = new Float32Array(SHARDS * 3); for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  return { mesh, mat, crown, crownGeo, crownMat, crownPos, seeds, key: -1, out: false, x: 0, y: 0, z: 0, size: 1, age: 0, life: 1 };
}

/** The spray crown at `k` (0 → 1) of its leap: thin shards up off the rim, leaning outward, tallest mid-leap. */
function layCrown(p: Pool, k: number) {
  const pos = p.crownPos, R = p.size, env = Math.sin(Math.min(1, k) * Math.PI);
  for (let i = 0; i < SHARDS; i++) {
    const s0 = p.seeds[i * 3], s1 = p.seeds[i * 3 + 1], s2 = p.seeds[i * 3 + 2];
    const ang = (i / SHARDS) * Math.PI * 2 + s0 * 0.4;
    const cx = Math.cos(ang), cz = Math.sin(ang);
    const base = R * 0.78, h = R * (1.1 + 0.9 * s1) * env, lean = R * (0.25 + 0.45 * s2) * k, w = R * (0.09 + 0.06 * s0);
    const bx = p.x + cx * base, bz = p.z + cz * base;
    const tx = p.x + cx * (base + lean), tz = p.z + cz * (base + lean);
    // a sliver: two feet on the rim (tangent-wide), one tip up and out
    const px = -cz * w, pz = cx * w;
    const v = i * 9;
    pos[v] = bx + px; pos[v + 1] = p.y; pos[v + 2] = bz + pz;
    pos[v + 3] = bx - px; pos[v + 4] = p.y; pos[v + 5] = bz - pz;
    pos[v + 6] = tx; pos[v + 7] = p.y + h; pos[v + 8] = tz;
  }
  (p.crownGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
}

export function DiveFx() {
  const pools = useMemo(() => Array.from({ length: POOL }, makePool), []);
  useFrame((_, dt) => {
    const eco = session.eco;
    const t = eco?.time ?? 0;
    // open pools for every dive in progress: the entry pool from the plunge on, the exit pool once it bursts
    if (eco) for (const e of eco.alive) {
      if (e.dive.t <= 0) continue;
      const dv = e.dive, size = e.species.size * e.scaleMul;
      const want = (key: number, out: boolean, x: number, y: number, z: number, r: number, life: number) => {
        if (pools.some((p) => p.key === key)) return;
        const p = pools.find((q) => q.key === -1) ?? pools.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b)); // the oldest gives way
        p.key = key; p.out = out; p.x = x; p.y = y; p.z = z; p.size = r; p.age = 0; p.life = life;
        for (let i = 0; i < p.seeds.length; i++) p.seeds[i] = Math.random();
      };
      // about one and a half body-widths across, as in the reference (a bigger pool swallowed the view up close)
      want(e.id * 2, false, dv.x0, dv.y0 - size * 0.15, dv.z0, size * 0.7 + 0.3, dv.dur + IN_FADE);
      if (dv.phase === 3) want(e.id * 2 + 1, true, dv.x1, dv.y1, dv.z1, size * 0.8 + 0.4, OUT_LIFE);
    }
    for (const p of pools) {
      if (p.key === -1) continue;
      p.age += dt;
      if (p.age >= p.life) { p.key = -1; p.mesh.visible = false; p.crown.visible = false; continue; }
      const fadeIn = Math.min(1, p.age / (p.out ? 0.08 : 0.14));
      const fadeOut = Math.min(1, (p.life - p.age) / (p.out ? 0.45 : IN_FADE));
      const a = fadeIn * fadeOut;
      p.mesh.position.set(p.x, p.y, p.z);
      // the exit pool blooms open a touch wider than it settles; the entry pool holds its size
      const bloom = p.out ? 1 + 0.18 * Math.sin(Math.min(1, p.age / 0.3) * Math.PI) : 1;
      p.mesh.scale.setScalar(p.size * bloom);
      p.mat.uniforms.uAlpha.value = 0.9 * a;
      p.mat.uniforms.uTime.value = t;
      p.mat.uniforms.uSpin.value = p.age * (p.out ? 5 : 3.2) + p.key;
      p.mesh.visible = true;
      if (p.out && p.age < CROWN_T) {
        const k = p.age / CROWN_T;
        layCrown(p, k);
        p.crownMat.opacity = 0.85 * Math.min(1, k * 6) * (1 - Math.max(0, (k - 0.55) / 0.45));
        p.crown.visible = true;
      } else p.crown.visible = false;
    }
  });
  return <>{pools.map((p, i) => <group key={i}><primitive object={p.mesh} /><primitive object={p.crown} /></group>)}</>;
}
