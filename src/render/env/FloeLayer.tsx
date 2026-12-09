/**
 * The Reef Festival's ice floes (session.floes, FESTIVAL.FLOE): two large flat-shaded slabs of sea ice riding the
 * swell, each a seven-sided drum scaled to its floe, bobbing and rolling a little, its deck at FLOE.DECK where the
 * ice crew sits together (floeThink) and the sky flock comes raiding. One instanced mesh placed once per level; the ice
 * glows a little of its own at night so it reads pale under the festival moon. Gated on session.festive.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { GAME } from '@/data/gameConfig';
import { FESTIVAL } from '@/data/festival';

const MAX = 8;
const THICK = FESTIVAL.FLOE.THICK;

export function FloeLayer() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const { geo, mat } = useMemo(() => {
    const geo = new THREE.CylinderGeometry(1, 1.14, THICK, 7, 1);
    // emissive scaled by nightness below: a lit-only slab went near-black under the moon, and sea ice reads pale in any light
    const mat = new THREE.MeshStandardMaterial({ color: '#e4f0fa', roughness: 0.92, metalness: 0, flatShading: true, emissive: '#9fc3e6', emissiveIntensity: 0 });
    return { geo, mat };
  }, []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); }, [geo, mat]);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3() }), []);

  useFrame((state) => {
    const mesh = ref.current;
    if (!mesh) return;
    const floes = session.floes;
    const show = session.festive && floes.length > 0;
    mesh.visible = show;
    if (!show) return;
    const t = state.clock.elapsedTime;
    mat.emissiveIntensity = 0.08 + 0.42 * session.lighting.nightness;
    const { m, q, e, p, s } = tmp;
    const n = Math.min(MAX, floes.length);
    const deck = GAME.SURFACE_Y + FESTIVAL.FLOE.DECK;
    for (let i = 0; i < n; i++) {
      const f = floes[i];
      // the deck sits at SURFACE_Y + DECK: the drum's centre is half its thickness lower, plus the bob
      p.set(f.x, deck - THICK / 2 + Math.sin(t * 0.55 + f.phase) * 0.05, f.z);
      e.set(Math.sin(t * 0.4 + f.phase) * 0.02, f.yaw, Math.cos(t * 0.47 + f.phase * 1.3) * 0.02); q.setFromEuler(e);
      s.set(f.r, 1, f.r * 0.85);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={ref} args={[geo, mat, MAX]} frustumCulled={false} castShadow={false} receiveShadow={false} />;
}
