/**
 * Wrapped gifts for the Reef Festival: little boxes with crossed ribbons scattered over the sea floor at
 * every festival site (session.festivalSites: the opening shot on the menu reef; the start and each school's
 * anchor on a dive), so the reef reads as dressed for the season. Two instanced meshes (box, ribbon) placed
 * once from the level seed; the placement waits for the sites and is redone when the level changes. Gated on session.festive.
 */
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { session } from '@/engine/GameSession';
import { floorY } from '@/engine/world/terrain';
import { RNG } from '@/engine/rng';

const COUNT = 36;
const WRAP_COLORS = ['#d9323c', '#2e9b4f', '#2f6fd8', '#e8b84a', '#ffffff'];
const RIBBON_COLORS = ['#ffffff', '#e8b84a'];

export function GiftLayer() {
  const boxRef = useRef<THREE.InstancedMesh>(null);
  const ribbonRef = useRef<THREE.InstancedMesh>(null);
  const { boxGeo, ribbonGeo, boxMat, ribbonMat } = useMemo(() => {
    const boxGeo = new THREE.BoxGeometry(1, 0.8, 1);
    const ribbonGeo = mergeGeometries([new THREE.BoxGeometry(1.04, 0.84, 0.16), new THREE.BoxGeometry(0.16, 0.84, 1.04)], false) ?? new THREE.BoxGeometry(1.04, 0.84, 0.16);
    const boxMat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0 });
    const ribbonMat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 });
    return { boxGeo, ribbonGeo, boxMat, ribbonMat };
  }, []);
  useEffect(() => () => { boxGeo.dispose(); ribbonGeo.dispose(); boxMat.dispose(); ribbonMat.dispose(); }, [boxGeo, ribbonGeo, boxMat, ribbonMat]);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3(), c: new THREE.Color() }), []);
  /** The level (seed, demo or dive) the gifts were last placed for; null until the sites are known. */
  const placedSeed = useRef<number | null>(null);

  useFrame(() => {
    const box = boxRef.current, ribbon = ribbonRef.current;
    if (!box || !ribbon) return;
    const sites = session.festivalSites;
    const key = (session.seed ^ (session.demo ? 1 : 0)) >>> 0;
    const show = session.festive && sites.length > 0;
    if (show && placedSeed.current !== key) {
      const rng = new RNG((session.seed ^ 0x61f7) >>> 0);
      const { m, q, e, p, s, c } = tmp;
      for (let i = 0; i < COUNT; i++) {
        const anchor = sites[i % sites.length];
        const a = rng.next() * Math.PI * 2, r = sites.length > 1 ? rng.range(4, 16) : rng.range(6, 22);
        const x = anchor.x + Math.cos(a) * r, z = anchor.z + Math.sin(a) * r;
        const scale = rng.range(0.5, 0.9);
        p.set(x, floorY(x, z) + 0.4 * scale, z);
        e.set(0, rng.next() * Math.PI * 2, 0); q.setFromEuler(e);
        s.set(scale, scale, scale);
        m.compose(p, q, s);
        box.setMatrixAt(i, m); box.setColorAt(i, c.set(rng.pick(WRAP_COLORS)));
        ribbon.setMatrixAt(i, m); ribbon.setColorAt(i, c.set(RIBBON_COLORS[i % RIBBON_COLORS.length]));
      }
      box.count = ribbon.count = COUNT;
      box.instanceMatrix.needsUpdate = ribbon.instanceMatrix.needsUpdate = true;
      if (box.instanceColor) box.instanceColor.needsUpdate = true;
      if (ribbon.instanceColor) ribbon.instanceColor.needsUpdate = true;
      placedSeed.current = key;
    }
    box.visible = ribbon.visible = show && placedSeed.current !== null;
  });

  return (
    <>
      <instancedMesh ref={boxRef} args={[boxGeo, boxMat, COUNT]} frustumCulled={false} visible={false} />
      <instancedMesh ref={ribbonRef} args={[ribbonGeo, ribbonMat, COUNT]} frustumCulled={false} visible={false} />
    </>
  );
}
