/**
 * The boat scenes' picture — the arrival before a first dive and the finale after the last level (2026-12-22): one
 * component draws whichever the session is playing (session.cine), with the three Pokémon who ride along.
 * The arrival scene's picture (2026-12-21): the friends' speedboat, the two trainers who stay aboard, the wake it
 * drags across the sea and the splash where the diver goes in. Everything is placed from the session's ArrivalFrame
 * (src/engine/cinematic/arrival.ts); the diver is the reef's own TrainerAvatar, so there is no swap when the dive
 * begins. The crew's models load as soon as a dive that will open with the arrival is being prepared.
 */
import { DEV_HOOKS } from '@/devHooks';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { useStore } from '@/state/store';
import { TRAINERS } from '@/data/trainers';
import { RIDERS, type BoatPose } from '@/engine/cinematic/arrival';
import { loadSpriteSheet, sheetUniforms, SHEET_GLSL, type SpriteSheet } from '../pokemon/sprites';
import { newPose, standPose } from '@/engine/player/trainerAnim';
import { loadTrainerBody, subscribeTrainerEpoch, trainerEpoch, type TrainerBody } from '../player/trainerVrm';
import { handshakePoint } from '@/engine/cinematic/finale';
import { buildBoat } from './boat';

const FOAM = 56, DROPS = 26;

/** A rider's sprite: its sheet's current frame on a quad that stands on its feet and faces the camera. */
const RIDER_VERT = /* glsl */ `
uniform float uTime, uFrameTime, uFrames, uCols, uRows;
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  float frame = mod(floor(uTime / uFrameTime), uFrames);
  float col = mod(frame, uCols), row = floor(frame / uCols);
  vUv = (vec2(col, uRows - 1.0 - row) + vec2(position.x + 0.5, position.y + 0.5)) / vec2(uCols, uRows);
  vec4 feet = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 world = feet.xyz + camRight * (position.x * uSize.x) + vec3(0.0, (position.y + 0.5) * uSize.y, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;
const RIDER_FRAG = SHEET_GLSL + /* glsl */ `
uniform float uLight;
varying vec2 vUv;
void main() {
  vec4 tex = sampleSheet(vUv);
  if (tex.a < 0.45) discard;
  gl_FragColor = vec4(tex.rgb * uLight, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
function riderMaterial(sheet: SpriteSheet, h: number) {
  return new THREE.ShaderMaterial({
    vertexShader: RIDER_VERT, fragmentShader: RIDER_FRAG,
    uniforms: { ...sheetUniforms(sheet), uTime: { value: 0 }, uFrameTime: { value: sheet.frameTime }, uFrames: { value: sheet.frames }, uCols: { value: sheet.cols }, uRows: { value: sheet.rows }, uSize: { value: new THREE.Vector2(h * sheet.aspect, h) }, uLight: { value: 1 } },
  });
}

export function ArrivalScene() {
  const trainerId = useStore((s) => s.save.trainer?.id);
  const reduced = useStore((s) => s.save.settings.reducedMotion);
  const worldWon = useStore((s) => (s.screen === 'complete' || s.screen === 'play') && !!s.completeStats?.worldComplete);
  // a scene is due before every fresh Level 1 dive (the arrival: session.arrivalDue, read as the reef is mounted for
  // the brief) and once the last level is won (the finale): have the other two ready
  const due = !!trainerId && !reduced && (session.arrivalDue || worldWon);
  const crewIds = useMemo(() => (trainerId ? TRAINERS.map((t) => t.id).filter((id) => id !== trainerId).slice(0, 2) : []), [trainerId]);
  const [crew, setCrew] = useState<TrainerBody[]>([]);
  const epoch = useSyncExternalStore(subscribeTrainerEpoch, trainerEpoch);   // a restored GPU context: load the friends afresh
  useEffect(() => {
    if (!due || crewIds.length < 2) return;
    let live = true; const made: TrainerBody[] = [];
    void Promise.all(crewIds.map((id) => loadTrainerBody(id))).then((bodies) => {
      if (!live) { bodies.forEach((b) => b.dispose()); return; }
      made.push(...bodies); setCrew(bodies);
    }).catch(() => { /* no crew: the session's own wait runs out and the scene plays without them */ });
    return () => { live = false; made.forEach((b) => b.dispose()); setCrew([]); };
  }, [due, crewIds, epoch]);

  // the three Pokémon aboard: their sheets load with the crew (the session's own sheets are only freed between dives)
  const [riders, setRiders] = useState<(THREE.ShaderMaterial | null)[]>([null, null, null]);
  useEffect(() => {
    if (!due) return;
    let live = true; const made: THREE.ShaderMaterial[] = [];
    RIDERS.forEach((r, i) => void loadSpriteSheet(r.species, r.shiny ? 'shiny' : 'front').then((sheet) => {
      if (!live) return;
      const m = riderMaterial(sheet, r.h); made.push(m);
      setRiders((prev) => prev.map((x, j) => (j === i ? m : x)));
    }).catch(() => { /* no sheet: that one stays ashore */ }));
    return () => { live = false; made.forEach((m) => m.dispose()); setRiders([null, null, null]); };
  }, [due]);
  const riderRefs = useRef<(THREE.Mesh | null)[]>([null, null, null]);

  useEffect(() => { if (DEV_HOOKS) (window as unknown as { pwCrew?: TrainerBody[] }).pwCrew = crew; }, [crew]);   // dev: inspect the two aboard
  const boat = useMemo(() => buildBoat(), []);
  useEffect(() => () => boat.dispose(), [boat]);
  const poses = useMemo(() => [newPose(), newPose()], []);
  const foam = useRef<THREE.InstancedMesh>(null), drops = useRef<THREE.InstancedMesh>(null), ring = useRef<THREE.Mesh>(null);
  const v = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), e: new THREE.Euler(0, 0, 0, 'YXZ'), flat: new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), past: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0 } as BoatPose }), []);
  const mats = useMemo(() => ({
    foam: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }),
    drop: new THREE.MeshBasicMaterial({ color: '#eaf8ff', transparent: true, opacity: 0.9 }),
    ring: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
  }), []);
  useEffect(() => () => { Object.values(mats).forEach((m) => m.dispose()); }, [mats]);

  useFrame((state, frameDt) => {
    const a = session.cine;
    const on = !!a;
    boat.root.visible = on;
    for (const m of riderRefs.current) if (m) m.visible = on;
    for (const b of crew) b.root.visible = on;
    if (foam.current) foam.current.visible = on;
    if (drops.current) drops.current.visible = on;
    if (ring.current) ring.current.visible = on;
    if (!a || !on) return;
    if (!a.ready && crew.length >= 2) session.arrivalReady();
    const f = a.frame, t = a.t, dt = Math.min(0.05, frameDt);

    // the boat
    v.e.set(f.boat.pitch, f.boat.yaw, f.boat.roll);
    boat.root.position.set(f.boat.x, f.boat.y, f.boat.z); boat.root.quaternion.setFromEuler(v.e);

    // the two who stay aboard
    for (let i = 0; i < crew.length && i < 2; i++) {
      const b = crew[i], c = f.crew[i];
      // a handshake: this friend's palm goes to the point it shares with the trainer's
      const arm = c.shake > 0.02 ? b.armTo(v.p.copy(handshakePoint(v.p, f.diver, c, t))) : b.armTo(null);
      standPose(poses[i], t + i * 1.7, { seed: i + 1, wave: c.wave, proud: c.talk * (1 - c.shake), shake: c.shake, beat: t, shakeArm: arm });
      if (c.talk > 0.5 || c.cheer > 0.5) poses[i].mood = 1;
      b.root.position.set(c.x, c.y + b.hipsHeight, c.z);
      v.e.set(0, c.yaw, 0); b.root.quaternion.setFromEuler(v.e);
      b.apply(poses[i], dt);
    }

    // the three Pokémon in their places, lit with the day
    const light = 0.62 + session.lighting.ambient * 0.5;
    for (let i = 0; i < 3; i++) {
      const m = riderRefs.current[i], mat = riders[i]; if (!m || !mat) continue;
      m.position.set(f.riders[i].x, f.riders[i].y, f.riders[i].z);
      mat.uniforms.uTime.value = state.clock.elapsedTime + i * 0.37; mat.uniforms.uLight.value = light;
    }

    // the wake: where the boat was a moment ago, spreading and fading
    const fm = foam.current;
    if (fm) {
      let n = 0;
      for (let i = 0; i < FOAM; i++) {
        const age = i * 0.07 + 0.03, at = t - age;
        if (at < 0) break;
        a.boatAt(v.past, at);
        if (v.past.speed < 1.2) continue;
        const k = Math.min(1, v.past.speed / 22), r = (0.55 + age * 1.5) * (0.6 + k * 0.6);
        const side = (i % 2 ? 1 : -1) * age * 0.55;                     // the two arms of the V open with age
        v.p.set(v.past.x + Math.cos(v.past.yaw) * side + Math.sin(v.past.yaw) * 2.6, 0.03 + (i % 3) * 0.004, v.past.z - Math.sin(v.past.yaw) * side + Math.cos(v.past.yaw) * 2.6);
        v.s.set(r, r * 0.8, 1).multiplyScalar(Math.max(0.05, 1 - age / (FOAM * 0.07 + 0.1)) * 0.5 + 0.5);
        fm.setMatrixAt(n++, v.m.compose(v.p, v.flat, v.s));
      }
      fm.count = n; fm.instanceMatrix.needsUpdate = true;
    }

    // the splash: a ring spreading on the surface and a crown of droplets
    const sp = f.splash, dr = drops.current, rg = ring.current;
    if (rg) {
      const u = sp / 1.5;
      rg.position.set(f.entry.x, 0.04, f.entry.z); rg.scale.setScalar((0.4 + Math.max(0, sp) * 2.6) * (0.5 + 0.5 * f.splashSize));
      mats.ring.opacity = sp > 0 && u < 1 ? 0.7 * (1 - u) : 0;
    }
    if (dr) {
      let n = 0;
      if (sp > 0 && sp < 1.1) for (let i = 0; i < DROPS; i++) {
        const K = f.splashSize, ang = i * 2.39996, out = (0.35 + (i % 5) * 0.22) * K, up = (3.4 + (i % 4) * 0.9) * (0.35 + 0.65 * K);
        const y = up * sp - 6.5 * sp * sp;
        if (y < -0.1) continue;
        v.p.set(f.entry.x + Math.cos(ang) * out * (0.4 + sp * 1.6), y, f.entry.z + Math.sin(ang) * out * (0.4 + sp * 1.6));
        v.s.setScalar((0.05 + (i % 3) * 0.025) * (0.4 + 0.6 * K));
        dr.setMatrixAt(n++, v.m.compose(v.p, v.q.identity(), v.s));
      }
      dr.count = n; dr.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      <primitive object={boat.root} />
      {riders.map((mat, i) => mat && (
        <mesh key={RIDERS[i].species} ref={(m) => { riderRefs.current[i] = m; }} material={mat} frustumCulled={false} visible={false}><planeGeometry args={[1, 1]} /></mesh>
      ))}
      {crew.map((b, i) => <primitive key={crewIds[i] ?? i} object={b.root} />)}
      <instancedMesh ref={foam} args={[undefined, mats.foam, FOAM]} frustumCulled={false} renderOrder={5}><circleGeometry args={[1, 14]} /></instancedMesh>
      <instancedMesh ref={drops} args={[undefined, mats.drop, DROPS]} frustumCulled={false}><sphereGeometry args={[1, 6, 5]} /></instancedMesh>
      <mesh ref={ring} material={mats.ring} rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}><ringGeometry args={[0.72, 1, 28]} /></mesh>
    </>
  );
}
