/** Small, unobtrusive in-canvas health bars shown only while a Pokémon was recently damaged. */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { GAME } from '@/data/gameConfig';
import { COMMANDER } from '@/data/combatConfig';
import { armorShown } from '@/engine/sim/combat';

const VERT = /* glsl */ `
attribute float aFrac; attribute float aWidth; attribute float aFade; attribute float aDef; attribute float aSpDef;
varying vec2 vUv; varying float vFrac, vFade, vDef, vSpDef;
void main(){
  vUv = position.xy + 0.5;
  vec4 c = instanceMatrix * vec4(0.,0.,0.,1.);
  vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  // one bar, a little taller than before: the Def and Sp. Def bands run inside it along the top and bottom edges — COMBAT.ARMOR
  vec3 w = c.xyz + r * (position.x * aWidth) + u * (position.y * 0.15);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  vFrac = aFrac; vFade = aFade; vDef = aDef; vSpDef = aSpDef;
}`;
const FRAG = /* glsl */ `
varying vec2 vUv; varying float vFrac, vFade, vDef, vSpDef;
void main(){
  // rows inside the one frame, from the bottom: Sp. Def band 0.08–0.28, HP fill 0.28–0.72, Def band 0.72–0.92
  float edge = step(0.08, vUv.y) * step(vUv.y, 0.92) * step(0.01, vUv.x) * step(vUv.x, 0.99);
  float defRow = step(0.72, vUv.y), spRow = step(vUv.y, 0.28);
  vec3 hpCol = vFrac > 0.6 ? vec3(0.25, 0.85, 0.4) : vFrac > 0.3 ? vec3(0.98, 0.78, 0.2) : vec3(0.95, 0.25, 0.3);
  vec3 col = defRow > 0.5 ? vec3(0.56, 0.77, 1.0) : spRow > 0.5 ? vec3(0.77, 0.65, 1.0) : hpCol;
  float frac = defRow > 0.5 ? vDef : spRow > 0.5 ? vSpDef : vFrac;
  float inside = step(vUv.x, frac);
  vec3 c = mix(vec3(0.05, 0.08, 0.12), col, inside);
  float a = mix(0.55, 0.95, inside) * vFade;
  gl_FragColor = vec4(mix(vec3(1.0), c, edge), a * mix(0.9, 1.0, edge));
  #include <colorspace_fragment>
}`;

export function HealthBars() {
  const cap = 64;
  const ref = useRef<THREE.InstancedMesh>(null);
  const { geo, mat, aFrac, aWidth, aFade, aDef, aSpDef } = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1);
    const mk = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1); a.setUsage(THREE.DynamicDrawUsage); return a; };
    const aFrac = mk(), aWidth = mk(), aFade = mk(), aDef = mk(), aSpDef = mk();
    geo.setAttribute('aFrac', aFrac); geo.setAttribute('aWidth', aWidth); geo.setAttribute('aFade', aFade); geo.setAttribute('aDef', aDef); geo.setAttribute('aSpDef', aSpDef);
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false });
    return { geo, mat, aFrac, aWidth, aFade, aDef, aSpDef };
  }, []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  const m = useMemo(() => new THREE.Matrix4(), []);

  useFrame(() => {
    const mesh = ref.current; const eco = session.eco;
    if (!mesh || !eco) return;
    let n = 0;
    for (const e of eco.alive) {
      if (e.hpBarT <= 0 || e.state === 'ko' || e.state === 'caught' || e.shelterT > 0 || n >= cap) continue;
      m.makeTranslation(e.x, e.y + e.species.size * 0.62 + 0.25, e.z);
      mesh.setMatrixAt(n, m);
      aFrac.array[n] = e.baitT > 0 ? COMMANDER.BAIT_FAKE_HP : e.hp / e.maxHp; // a baiting Tatsugiri LOOKS nearly dead
      aWidth.array[n] = Math.min(2.2, Math.max(0.8, e.species.size * 0.9));
      aDef.array[n] = armorShown(e.armor.def); aSpDef.array[n] = armorShown(e.armor.spDef);
      aFade.array[n] = Math.min(1, e.hpBarT / 0.6) * (e.hpBarT > GAME.HEALTH_BAR_TTL - 0.2 ? (GAME.HEALTH_BAR_TTL - e.hpBarT) / 0.2 : 1);
      n++;
    }
    mesh.count = n;
    mesh.visible = n > 0;   // no bar showing: hidden, nothing uploaded (performance pass, 2026-12-24)
    if (n === 0) return;
    mesh.instanceMatrix.needsUpdate = true;
    aFrac.needsUpdate = aWidth.needsUpdate = aFade.needsUpdate = aDef.needsUpdate = aSpDef.needsUpdate = true;
  });

  return <instancedMesh ref={ref} args={[geo, mat, cap]} frustumCulled={false} renderOrder={20} />;
}
