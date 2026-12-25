/**
 * The trainer line-up: PokeWorld's three divers standing side by side in their own small canvas (the trainer
 * picker, 2026-12-21). The picked one steps forward, turns a little from side to side and waves; a click on a
 * diver picks them. Each body is the same authored model the reef draws (src/render/player/trainerVrm.ts).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame } from '@react-three/fiber';
import { TRAINERS } from '@/data/trainers';
import { loadTrainerBody, subscribeTrainerEpoch, trainerEpoch, trainerContextRestored, type TrainerBody } from '@/render/player/trainerVrm';
import { newPose, standPose } from '@/engine/player/trainerAnim';

const SPACING = 0.98;

function StageTrainer({ id, index, count, picked, onPick, spin }: { id: string; index: number; count: number; picked: boolean; onPick?: (id: string) => void; spin?: boolean }) {
  const [rig, setRig] = useState<TrainerBody | null>(null);
  const epoch = useSyncExternalStore(subscribeTrainerEpoch, trainerEpoch);   // a restored GPU context: load the body afresh
  useEffect(() => {
    let live = true, made: TrainerBody | null = null;
    void loadTrainerBody(id).then((b) => {
      if (!live) { b.dispose(); return; }
      made = b; setRig(b);
      if (import.meta.env.DEV) ((window as unknown as { pwTrainers?: Record<string, TrainerBody> }).pwTrainers ??= {})[id] = b;   // dev: inspect a loaded body
    });
    return () => { live = false; made?.dispose(); setRig(null); };
  }, [id, epoch]);
  const holder = useRef<THREE.Group>(null);
  const pose = useMemo(() => newPose(), []);
  const ease = useRef(0);
  useFrame((state, dt) => {
    const g = holder.current; if (!g || !rig) return;
    const t = state.clock.elapsedTime;
    ease.current += ((picked ? 1 : 0) - ease.current) * Math.min(1, dt * 6);
    const e = ease.current;
    standPose(pose, t, { seed: index, wave: e, proud: e });
    rig.apply(pose, dt);
    rig.root.position.y = rig.hipsHeight;
    g.position.set((index - (count - 1) / 2) * SPACING, 0, e * 0.5);
    // the model faces −Z: turned to face the camera, and the picked one sways (or spins on the dev page)
    g.rotation.y = Math.PI + (spin ? t * 0.8 : Math.sin(t * 0.7) * 0.45 * e);
    const s = 1 + e * 0.06; g.scale.set(s, s, s);
  });
  return (
    <group ref={holder}>
      {rig && <primitive object={rig.root} />}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
        <circleGeometry args={[0.36, 24]} />
        <meshBasicMaterial color="#04121f" transparent opacity={picked ? 0.42 : 0.26} depthWrite={false} />
      </mesh>
      {onPick && (
        <mesh position={[0, 0.9, 0]} onClick={(ev) => { ev.stopPropagation(); onPick(id); }} onPointerOver={() => { document.body.style.cursor = 'pointer'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
          <boxGeometry args={[0.8, 1.9, 0.6]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

export function TrainerStage({ picked, onPick, className = 'trainer-stage', ids, spin, fov = 26 }: { picked: string | null; onPick?: (id: string) => void; className?: string; ids?: string[]; spin?: boolean; /** The camera's field of view: wider leaves headroom over a raised hand. */ fov?: number }) {
  const list = ids ?? TRAINERS.map((t) => t.id);
  return (
    <Canvas className={className} dpr={[1, 1.5]} gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
      camera={{ fov, near: 0.1, far: 40, position: [0, 1.02, 5.4] }}
      onCreated={({ camera, gl }) => { camera.lookAt(0, 0.92, 0); gl.setClearColor(0x000000, 0); gl.domElement.addEventListener('webglcontextrestored', trainerContextRestored); }}>
      <ambientLight intensity={1.25} />
      <directionalLight position={[-2.6, 4.2, 5]} intensity={2.0} />
      {list.map((id, i) => <StageTrainer key={id} id={id} index={i} count={list.length} picked={picked === id} onPick={onPick} spin={spin} />)}
    </Canvas>
  );
}
