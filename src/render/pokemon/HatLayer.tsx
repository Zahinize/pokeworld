/**
 * Santa hats for the Reef Festival: during the season the attract-mode reef behind the landing page
 * dresses its Pokémon in a little red hat that rides the top of the sprite and follows its facing.
 * One instanced billboard quad per hat over a procedural 64×64 pixel-art texture; the brim lands on
 * the sprite's crown via a per-species inset, so Lapras's hat sits on its head, not on its hump.
 * Render-only and gated on session.festive && session.demo — the landing reef only; a dive's roster goes
 * bare-headed (USER RULING 2026-12-08). Nothing here touches the sim.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { drawnScale, drawnCenterY, facingOf } from './PokemonLayer';

/** Where a species wears its hat, in fractions of the drawn height: `inset` = how far below the sprite's top the
 *  brim sits, `dx` = horizontal offset toward the facing direction, `scale` = hat height. */
export const HAT_SPECIES: Record<string, { inset: number; dx: number; scale: number }> = {
  lapras: { inset: 0.22, dx: 0.3, scale: 0.26 }, // head is forward-right of the shell
  spheal: { inset: 0.05, dx: 0.05, scale: 0.5 },
  seel: { inset: 0.08, dx: 0.12, scale: 0.42 },
  walrein: { inset: 0.12, dx: 0.12, scale: 0.32 },
  dewgong: { inset: 0.12, dx: 0.2, scale: 0.34 },
  piplup: { inset: 0.04, dx: 0.02, scale: 0.5 },
  chinchou: { inset: 0.02, dx: 0, scale: 0.45 },
  phione: { inset: 0.06, dx: 0.05, scale: 0.45 },
  mantyke: { inset: 0.1, dx: 0.1, scale: 0.4 },
  wailmer: { inset: 0.1, dx: 0.15, scale: 0.26 },
  corsola: { inset: 0.05, dx: 0, scale: 0.4 },
};
const HAT_DEFAULT = { inset: 0.1, dx: 0.08, scale: 0.42 };

const CAP = 48;
const RANGE = 60; // m from the camera beyond which hats are not worth drawing

const VERT = /* glsl */ `
attribute float aSize; attribute float aFlip; attribute float aAlpha;
varying vec2 vUv; varying float vAlpha;
void main(){
  // mirror the hat with the wearer: the cone leans toward the facing direction
  vUv = vec2(aFlip < 0.0 ? -position.x : position.x, position.y) + 0.5;
  vec4 c = instanceMatrix * vec4(0.,0.,0.,1.);
  vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 w = c.xyz + r * (position.x * aSize) + u * (position.y * aSize);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  vAlpha = aAlpha;
}`;
const FRAG = /* glsl */ `
uniform sampler2D uTex;
varying vec2 vUv; varying float vAlpha;
void main(){
  vec4 t = texture2D(uTex, vUv);
  float a = t.a * vAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(t.rgb, a);
  #include <colorspace_fragment>
}`;

/** The hat, drawn once: a red cone leaning right with a shaded far side, a white fur brim and a pom-pom at the tip. */
function drawHat(): THREE.CanvasTexture {
  const N = 64, BRIM = 10;
  const canvas = document.createElement('canvas');
  canvas.width = N; canvas.height = N;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, N, N);
    // cone: from a wide base just above the brim up to a tip leaning right; the shaded side is the
    // right third, lit the left — the brim and pom-pom are painted over the cone so no red peeks through
    const baseY = N - BRIM, baseL = 10, baseR = 52, tipX = 48, tipY = 8;
    for (let y = tipY; y < baseY; y++) {
      const k = (y - tipY) / (baseY - tipY);
      const l = Math.round(tipX + (baseL - tipX) * k), r = Math.round(tipX + (baseR - tipX) * k);
      const shade = Math.round(l + (r - l) * 0.68);
      ctx.fillStyle = '#d9323c'; ctx.fillRect(l, y, Math.max(1, shade - l), 1);
      ctx.fillStyle = '#a8202a'; ctx.fillRect(shade, y, Math.max(1, r - shade + 1), 1);
    }
    // fur brim across the bottom, a touch wider than the cone's base
    ctx.fillStyle = '#f6f7fb'; ctx.fillRect(6, baseY, N - 12, BRIM);
    // pom-pom at the tip
    ctx.beginPath(); ctx.arc(tipX + 2, tipY, 6, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function HatLayer() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const { geo, mat, tex, aSize, aFlip, aAlpha } = useMemo(() => {
    const geo = new THREE.PlaneGeometry(1, 1);
    const mk = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1); a.setUsage(THREE.DynamicDrawUsage); return a; };
    const aSize = mk(), aFlip = mk(), aAlpha = mk();
    geo.setAttribute('aSize', aSize); geo.setAttribute('aFlip', aFlip); geo.setAttribute('aAlpha', aAlpha);
    const tex = drawHat();
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTex: { value: tex } }, transparent: true, depthWrite: false });
    return { geo, mat, tex, aSize, aFlip, aAlpha };
  }, []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); tex.dispose(); }, [geo, mat, tex]);
  const m = useMemo(() => new THREE.Matrix4(), []);

  useFrame(({ camera, clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const eco = session.eco;
    if (!session.festive || !session.demo || !eco) { mesh.count = 0; mesh.visible = false; return; }
    mesh.visible = true;
    const time = clock.elapsedTime;
    const cx = camera.position.x, cz = camera.position.z;
    let n = 0;
    for (const e of eco.alive) {
      if (n >= CAP) break;
      const cfg = HAT_SPECIES[e.species.id];
      if (!cfg) continue;
      // no hat on a fainted or caught Pokémon, one in its hole, one under on a Dive, or Tatsugiri in Dondozo's mouth
      if (e.state === 'ko' || e.state === 'caught' || e.state === 'removed' || e.state === 'burrow' || e.state === 'ambush') continue;
      if (e.dive.phase === 2 || e.shelterT > 0) continue;
      const dx = e.x - cx, dz = e.z - cz;
      if (dx * dx + dz * dz > RANGE * RANGE) continue;
      const s = drawnScale(e);
      if (s <= 0.5) continue;
      const f = facingOf(e.id);
      const hs = cfg.scale * s;
      // the same idle bob PokemonLayer gives the wearer, so the hat stays on
      const bob = Math.sin(time * 1.3 + e.phase * 7) * 0.06 * Math.min(1.5, e.species.size);
      // brim on the sprite's crown: top of sprite, down by the inset, then up by the hat's own lower half (the brim)
      m.makeTranslation(e.x + f * cfg.dx * s, drawnCenterY(e) + s * 0.5 - cfg.inset * s + hs * 0.45 + bob, e.z);
      mesh.setMatrixAt(n, m);
      aSize.array[n] = hs;
      aFlip.array[n] = f;
      aAlpha.array[n] = 1;
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    aSize.needsUpdate = aFlip.needsUpdate = aAlpha.needsUpdate = true;
  });

  return <instancedMesh ref={ref} args={[geo, mat, CAP]} frustumCulled={false} renderOrder={20} />;
}
