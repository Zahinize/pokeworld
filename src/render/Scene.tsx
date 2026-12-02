/** The R3F canvas: simulation loop + all render layers. Mounted only while a level is active. */
import { Suspense, useEffect, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { session } from '@/engine/GameSession';
import { useStore } from '@/state/store';
import { SceneLighting, WaterDome, SeaFloor, Rocks, Corals, Kelp, Particles, LightShafts, Surface, QUALITY } from './env/Environment';
import { PokemonLayer, PokemonShadows } from './pokemon/PokemonLayer';
import { PartnerTags } from './pokemon/PartnerTags';
import { HealthBars } from './fx/HealthBars';
import { TalkMarks } from './fx/TalkMarks';
import { Balls } from './balls/Balls';
import { MoveProjectiles, MoveMotes, MoveLights, DamageNumbers } from './fx/MoveFx';
import { CameraRig } from './player/CameraRig';
import { WeaponView } from './player/WeaponView';
import { rebakeAllSheets, bindTextureUploader } from './pokemon/sprites';
import { SkyWorld } from './env/Sky';
import { SkyLifeLayer } from './sky/SkyLifeLayer';
import { FeedCrumbs } from './env/FeedCrumbs';
import { BerryLayer } from './env/BerryLayer';
import { BurrowLayer } from './env/BurrowLayer';
import { WhirlpoolFx } from './fx/WhirlpoolFx';
import { DiveFx } from './fx/DiveFx';
import { ChestLayer } from './env/ChestLayer';
import { LaserFx } from './fx/LaserFx';
import { ThrowArc } from './fx/ThrowArc';
import { CatchConfetti } from './fx/CatchConfetti';
import { SKY } from '@/data/sky';

function GameLoop() {
  useFrame((_, dt) => { session.update(dt); }, -1);
  return null;
}

function FpsMeter() {
  const setHud = useStore((s) => s.setHud);
  let acc = 0, frames = 0;
  useFrame((_, dt) => { acc += dt; frames++; if (acc >= 1) { setHud({ fps: Math.round(frames / acc) }); acc = 0; frames = 0; } });
  return null;
}

function RendererSetup() {
  const { gl } = useThree();
  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.05;
    gl.outputColorSpace = THREE.SRGBColorSpace;
  }, [gl]);
  return null;
}

export function resolveQuality(setting: 'auto' | 'high' | 'medium' | 'low', isTouch: boolean): 'high' | 'medium' | 'low' {
  if (setting !== 'auto') return setting;
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as any).deviceMemory ?? 8;
  if (isTouch) return mem >= 6 && cores >= 6 ? 'medium' : 'low';
  return cores >= 6 ? 'high' : 'medium';
}

export function Scene() {
  const qualitySetting = useStore((s) => s.save.settings.quality);
  const isTouch = useStore((s) => s.isTouch);
  const q = useMemo(() => QUALITY[resolveQuality(qualitySetting, isTouch)], [qualitySetting, isTouch]);
  const dpr: [number, number] = isTouch ? [1, 1.5] : [1, 2];
  useEffect(() => () => bindTextureUploader(null), []);   // the renderer dies with this component
  return (
    <Canvas
      className="game-canvas"
      dpr={dpr}
      // far 640: the horizon islands span ~270-440m from world center, so a player at the
      // opposite edge of the bounds sees their far slopes at up to ~590m — a 420m far plane
      // sliced them apart as you swam away (the "white overlay" playtest bug). Underwater
      // fog hides everything long before this, so the only cost is a hair of depth precision.
      camera={{ fov: 70, near: 0.1, far: 640, position: [0, -14, 0] }}
      gl={{ antialias: !isTouch, powerPreference: 'high-performance', alpha: false, stencil: false }}
      performance={{ min: 0.6 }}
      frameloop="always"
      onCreated={({ gl }) => {
        gl.setClearColor('#0b3d66');
        // sprite sheets drop their CPU pixels after upload, so rebuild them if the GPU copy is lost
        gl.domElement.addEventListener('webglcontextrestored', rebakeAllSheets);
        bindTextureUploader((t) => gl.initTexture(t));   // push sheets to the GPU now, then drop their pixels
      }}
    >
      <RendererSetup />
      <GameLoop />
      <FpsMeter />
      <SceneLighting />
      <WaterDome />
      <Suspense fallback={null}>
        <SeaFloor />
        <Rocks />
        <Corals count={q.coral} />
        <Kelp count={q.kelp} />
        <Kelp count={q.grass} height={2.2} width={0.35} color="#5b8f3c" tip="#b7e06a" tall={false} />
        <LightShafts count={q.shafts} />
        <Particles count={q.particles} />
        {/* USER RULING 2026-11-22: a third of the bubbles on phones and tablets — the full cloud hid the reef and the sky there */}
        <Particles count={Math.round(q.particles * (isTouch ? 0.07 : 0.22))} bubbles />
        <Surface />
        <SkyWorld clouds={SKY.CLOUDS[resolveQuality(qualitySetting, isTouch)] ?? 3} />
        <SkyLifeLayer />
        <FeedCrumbs />
        <BerryLayer />
        <BurrowLayer />
        <WhirlpoolFx />
        <DiveFx />
        <ChestLayer />
        <ThrowArc />
        <LaserFx />
        <PokemonShadows />
        <PokemonLayer />
        <PartnerTags />
        <HealthBars />
        <TalkMarks />
        <Balls />
        <CatchConfetti />
        <MoveProjectiles />
        <MoveMotes />
        <MoveLights count={resolveQuality(qualitySetting, isTouch) === 'high' ? 4 : resolveQuality(qualitySetting, isTouch) === 'medium' ? 2 : 0} />
        <DamageNumbers />
      </Suspense>
      <CameraRig />
      <WeaponView />
    </Canvas>
  );
}
