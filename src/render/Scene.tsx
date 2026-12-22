/** The R3F canvas: simulation loop + all render layers. Mounted only while a level is active. */
import { Suspense, useEffect, useMemo, useRef } from 'react';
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
import { TrainerAvatar } from './player/TrainerAvatar';
import { PerfProbe, perfEnabled } from './perf/PerfProbe';
import { ArrivalScene } from './cinematic/ArrivalScene';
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
import { seasonActive } from '@/data/season';
import { GiftLayer } from './env/GiftLayer';
import { FloeLayer } from './env/FloeLayer';
import { HatLayer } from './pokemon/HatLayer';
import { PRIMAL } from '@/data/combatConfig';
import { usePowerState, batterySaverActive, resolveQuality } from './power';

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


/** The most pixels the game renders per CSS pixel: 1.5 is where retina text and pixel art stop gaining, at 56% of the dpr-2 pixel count. */
export const DPR_MAX = 1.5;
export { resolveQuality } from './power';
/** Resolution steps AdaptiveDpr walks down and back up. */
const DPR_STEPS = [1, 1.25, DPR_MAX];
/** Frame times that mark a struggling / comfortable renderer (averaged over a second). */
const SLOW_FRAME = 1 / 45, FAST_FRAME = 1 / 58;

/**
 * Walks the render resolution down a step after two slow seconds and back up after six comfortable
 * ones — so a hot or throttled GPU (or a battery one) sheds pixels instead of frames. Safari has no
 * battery API, so this is the one adaptation every browser gets.
 */
function AdaptiveDpr({ max }: { max: number }) {
  const setDpr = useThree((s) => s.setDpr);
  const r = useRef({ acc: 0, n: 0, slow: 0, fast: 0, cur: max });
  useEffect(() => { r.current.cur = max; r.current.slow = r.current.fast = 0; setDpr(max); }, [max, setDpr]);
  useFrame((_, dt) => {
    const s = r.current;
    s.acc += Math.min(dt, 0.1); s.n++;
    if (s.acc < 1) return;
    const avg = s.acc / s.n; s.acc = 0; s.n = 0;
    if (avg > SLOW_FRAME) { s.slow++; s.fast = 0; } else if (avg < FAST_FRAME) { s.fast++; s.slow = 0; } else { s.slow = 0; s.fast = 0; }
    const steps = DPR_STEPS.filter((d) => d <= max);
    let i = steps.indexOf(s.cur); if (i < 0) i = steps.length - 1;
    if (s.slow >= 2 && i > 0) { i--; s.slow = 0; } else if (s.fast >= 6 && i < steps.length - 1) { i++; s.fast = 0; } else return;
    s.cur = steps[i]; setDpr(s.cur);
  });
  return null;
}

/**
 * Battery saver's frame cap: the canvas renders on demand and this asks for a frame every 1/fps.
 * The simulation keeps its own pace — GameLoop steps it by the real time between frames.
 */
function FrameCap({ fps }: { fps: number | null }) {
  const setFrameloop = useThree((s) => s.setFrameloop);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!fps) { setFrameloop('always'); return; }
    setFrameloop('demand');
    let raf = 0, last = 0;
    const minGap = 1000 / fps - 2;
    const tick = (t: number) => { raf = requestAnimationFrame(tick); if (t - last < minGap) return; last = t; invalidate(); };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); setFrameloop('always'); };
  }, [fps, setFrameloop, invalidate]);
  return null;
}

export function Scene() {
  const qualitySetting = useStore((s) => s.save.settings.quality);
  const saverSetting = useStore((s) => s.save.settings.batterySaver);
  const isTouch = useStore((s) => s.isTouch);
  const saver = batterySaverActive(saverSetting, usePowerState());
  const tier = resolveQuality(qualitySetting, isTouch, saver);
  const q = useMemo(() => QUALITY[tier], [tier]);
  // Pixels are the GPU's main cost (and the framebuffer's memory): never above DPR_MAX, 1× on battery saver,
  // and AdaptiveDpr walks it down further when frames run long. Multisampling only smooths geometry edges
  // (sprites are textured quads), and at 1.5× those are already fine — so it stays on for 1× displays only,
  // where it costs a quarter of what it did on a retina framebuffer at 2×.
  const dprMax = saver ? 1 : DPR_MAX;
  const msaa = !isTouch && !saver && (typeof window === 'undefined' || window.devicePixelRatio <= 1);
  useEffect(() => () => bindTextureUploader(null), []);   // the renderer dies with this component
  return (
    <Canvas
      className="game-canvas"
      dpr={dprMax}
      // far 640: the horizon islands span ~270-440m from world center, so a player at the
      // opposite edge of the bounds sees their far slopes at up to ~590m — a 420m far plane
      // sliced them apart as you swam away (the "white overlay" playtest bug). Underwater
      // fog hides everything long before this, so the only cost is a hair of depth precision.
      camera={{ fov: 70, near: 0.1, far: 640, position: [0, -14, 0] }}
      // high-performance asks a dual-GPU laptop for its discrete chip, the single costliest thing for its battery
      gl={{ antialias: msaa, powerPreference: saver ? 'low-power' : 'high-performance', alpha: false, stencil: false }}
      frameloop="always"
      onCreated={({ gl }) => {
        gl.setClearColor('#0b3d66');
        // sprite sheets drop their CPU pixels after upload, so rebuild them if the GPU copy is lost
        gl.domElement.addEventListener('webglcontextrestored', rebakeAllSheets);
        bindTextureUploader((t) => gl.initTexture(t));   // push sheets to the GPU now, then drop their pixels
      }}
    >
      <RendererSetup />
      <AdaptiveDpr max={dprMax} />
      <FrameCap fps={saver ? 30 : null} />
      <GameLoop />
      <FpsMeter />
      {perfEnabled() && <PerfProbe />}
      <SceneLighting />
      <WaterDome />
      <Suspense fallback={null}>
        <SeaFloor />
        <Rocks />
        <Corals count={q.coral} />
        <Kelp count={q.kelp} />
        <Kelp count={q.grass} height={2.2} width={0.35} color="#5b8f3c" tip="#b7e06a" tall={false} />
        <LightShafts count={q.shafts} />
        {/* marine snow (and, in the Reef Festival, the snow in the water): a quarter of it on phones and tablets — the full field read
            as a bubble haze there (USER RULING 2026-12-10); desktop keeps the full field, and the sky's snowfall over the surface is untouched */}
        <Particles count={Math.round(q.particles * (isTouch ? 0.25 : 1))} />
        {/* USER RULING 2026-12-10 (twice): the bubble cloud hid the reef on every platform — a quarter of the 11-22 count on desktop and
            a hundredth of it on phones and tablets (a lone bubble or two). Only the bubbles thin out: the marine-snow layer above (the Reef
            Festival's snow in the water) and the sky's snowfall over the surface keep their counts everywhere. */}
        <Particles count={Math.round(q.particles * (isTouch ? 0.0007 : 0.055))} bubbles />
        <Surface />
        <SkyWorld clouds={SKY.CLOUDS[tier] ?? 3} rain={PRIMAL.RAIN[tier] ?? 0} snow={seasonActive() ? SKY.SNOW[tier] ?? 0 : 0} />
        <SkyLifeLayer />
        <FeedCrumbs />
        <BerryLayer />
        <BurrowLayer />
        <WhirlpoolFx />
        <DiveFx />
        <ChestLayer />
        <GiftLayer />
        <FloeLayer />
        <ThrowArc />
        <LaserFx />
        <PokemonShadows />
        <PokemonLayer />
        <PartnerTags />
        <HealthBars />
        <TalkMarks />
        <HatLayer />
        <Balls />
        <CatchConfetti />
        <MoveProjectiles />
        <MoveMotes />
        <MoveLights count={tier === 'high' ? 4 : tier === 'medium' ? 2 : 0} />
        <DamageNumbers />
      </Suspense>
      <CameraRig />
      <WeaponView />
      <TrainerAvatar />
      <ArrivalScene />
    </Canvas>
  );
}
