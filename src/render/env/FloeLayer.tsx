/**
 * The Reef Festival's ice floes (session.floes, FESTIVAL.FLOE): two large flat-shaded slabs of sea ice riding the
 * swell, each a seven-sided drum scaled to its floe, bobbing and rolling a little, its deck at FLOE.DECK where the
 * ice crew sits together (floeThink). On top, the thick ice a blizzard stores (session.floeIce, FESTIVAL.ICE): a
 * whiter cap that grows through the whiteout and shrinks only in sunshine. Two instanced meshes; gated on session.festive.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { GAME } from '@/data/gameConfig';
import { FESTIVAL } from '@/data/festival';

const MAX = 8;
const THICK = FESTIVAL.FLOE.THICK;
/** The cap shows from this much stored ice (a sliver would z-fight the deck). */
const ICE_MIN = 0.03;

export function FloeLayer() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const iceRef = useRef<THREE.InstancedMesh>(null);
  const { geo, mat, iceGeo, iceMat } = useMemo(() => {
    const geo = new THREE.CylinderGeometry(1, 1.14, THICK, 7, 1);
    // ice glows a little of its own at night (emissive, scaled by nightness below): under the festival moon a lit-only
    // slab went near-black, and sea ice reads pale in any light
    const mat = new THREE.MeshStandardMaterial({ color: '#e4f0fa', roughness: 0.92, metalness: 0, flatShading: true, emissive: '#9fc3e6', emissiveIntensity: 0 });
    // the cap: a slightly smaller, rounder drum of fresher, whiter ice, unit height (scaled by the stored ice)
    const iceGeo = new THREE.CylinderGeometry(0.82, 0.96, 1, 9, 1);
    const iceMat = new THREE.MeshStandardMaterial({ color: '#f6fbff', roughness: 0.8, metalness: 0, flatShading: true, emissive: '#b8d6f0', emissiveIntensity: 0 });
    return { geo, mat, iceGeo, iceMat };
  }, []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); iceGeo.dispose(); iceMat.dispose(); }, [geo, mat, iceGeo, iceMat]);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3() }), []);

  useFrame((state) => {
    const mesh = ref.current, ice = iceRef.current;
    if (!mesh || !ice) return;
    const floes = session.floes;
    const show = session.festive && floes.length > 0;
    const thick = session.floeIce;
    mesh.visible = show;
    ice.visible = show && thick > ICE_MIN;
    if (!show) return;
    const t = state.clock.elapsedTime;
    const glow = 0.08 + 0.42 * session.lighting.nightness;
    mat.emissiveIntensity = glow; iceMat.emissiveIntensity = glow * 1.1;
    const { m, q, e, p, s } = tmp;
    const n = Math.min(MAX, floes.length);
    const deck = GAME.SURFACE_Y + FESTIVAL.FLOE.DECK;
    const capH = FESTIVAL.ICE.CAP_H * thick;
    for (let i = 0; i < n; i++) {
      const f = floes[i];
      const bob = Math.sin(t * 0.55 + f.phase) * 0.05;
      e.set(Math.sin(t * 0.4 + f.phase) * 0.02, f.yaw, Math.cos(t * 0.47 + f.phase * 1.3) * 0.02); q.setFromEuler(e);
      // the deck sits at SURFACE_Y + DECK: the drum's centre is half its thickness lower, plus the bob
      p.set(f.x, deck - THICK / 2 + bob, f.z);
      s.set(f.r, 1, f.r * 0.85);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      // the cap stands on the deck, its centre half its height up
      p.set(f.x, deck + capH / 2 + bob, f.z);
      s.set(f.r, Math.max(0.01, capH), f.r * 0.85);
      m.compose(p, q, s);
      ice.setMatrixAt(i, m);
    }
    mesh.count = ice.count = n;
    mesh.instanceMatrix.needsUpdate = ice.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh ref={ref} args={[geo, mat, MAX]} frustumCulled={false} castShadow={false} receiveShadow={false} />
      <instancedMesh ref={iceRef} args={[iceGeo, iceMat, MAX]} frustumCulled={false} castShadow={false} receiveShadow={false} visible={false} />
    </>
  );
}
