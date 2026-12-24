/**
 * Camera follows the PlayerController; desktop input (keyboard + pointer lock mouse) is bound here.
 * Touch input is provided by the TouchControls DOM overlay, which writes into session.input directly.
 */
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { session } from '@/engine/GameSession';
import { useStore, SLOT_HOLD_MS, type SlotTip } from '@/state/store';
import { BALL_ORDER } from '@/data/balls';
import { BERRY_CODES } from '@/data/berries';
import { LOOT_CODES } from '@/data/chest';
import { GAME } from '@/data/gameConfig';
import { chaseCamera, chaseSide, type ChaseOut } from '@/engine/player/chaseCamera';

export let canvasElement: HTMLCanvasElement | null = null;
export function requestPointerLock() {
  if (!canvasElement || useStore.getState().isTouch) return;
  try { canvasElement.requestPointerLock?.(); } catch { /* ignore */ }
}

export function CameraRig() {
  const { camera, gl } = useThree();
  const keys = useRef(new Set<string>());
  const shift = useRef(false);
  const euler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const chase = useRef<ChaseOut>({ x: 0, y: 0, z: 0, dist: GAME.THIRD.MIN_DIST });

  useEffect(() => {
    canvasElement = gl.domElement;
    const el = gl.domElement;
    const store = useStore.getState;
    const slotHolds = new Map<string, { tip: SlotTip; shown: boolean; timer: ReturnType<typeof setTimeout> }>();
    const onKeyDown = (e: KeyboardEvent) => {
      shift.current = e.shiftKey || e.code === 'ShiftLeft' || e.code === 'ShiftRight';
      if (e.repeat) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      keys.current.add(e.code);
      const s = store();
      // the ride stable owns Z/X/C/V while open — pick a bird without pausing or clicking
      if (s.hud.ridePicker) {
        const idx = ['KeyZ', 'KeyX', 'KeyC', 'KeyV'].indexOf(e.code);
        if (idx >= 0) { const id = session.rideOptions[idx]; if (id) session.mount(id); return; }
        if (e.code === 'Escape') { s.setHud({ ridePicker: false }); return; }
      }
      if (e.code === 'Tab') { e.preventDefault(); if (session.phase === 'playing' || session.phase === 'paused') s.setOverlay(s.overlay === 'mission' ? 'none' : 'mission'); }
      if (e.code === 'KeyE') session.activateLure();
      // R T Y U I (berries) and G H J K (held items): a tap uses the item on release; holding the key shows its
      // info card instead and uses nothing (USER 2026-12-24)
      { const bi = (BERRY_CODES as readonly string[]).indexOf(e.code), li = (LOOT_CODES as readonly string[]).indexOf(e.code);
        if (bi >= 0 || li >= 0) {
          const tip: SlotTip = bi >= 0 ? { bar: 'berry', i: bi } : { bar: 'loot', i: li };
          const h = { tip, shown: false, timer: setTimeout(() => { h.shown = true; store().setSlotTip(tip); }, SLOT_HOLD_MS) };
          slotHolds.set(e.code, h);
        } }
      if (e.code === 'KeyM' && (session.phase === 'playing' || session.phase === 'paused')) { const st = store(); st.setSettings({ missionCollapsed: !st.save.settings.missionCollapsed }); }
      if (e.code === 'KeyC' && session.playing) { s.setOverlay('collection'); session.pause(); document.exitPointerLock?.(); }
      if (e.code === 'KeyP') { if (session.playing) { session.pause(); s.setOverlay('pause'); document.exitPointerLock?.(); } }
      if (e.code.startsWith('Digit')) { const n = Number(e.code.slice(5)); if (n >= 1 && n <= 4) session.selectBall(BALL_ORDER[n - 1]); }
      if (session.companionsEnabled) {
        // Number row continues past the balls: 5/6 = companion one, 7/8 = companion two
        if (e.code === 'Digit5') session.castPartnerMove(0, 0);
        if (e.code === 'Digit6') session.castPartnerMove(0, 1);
        if (e.code === 'Digit7') session.castPartnerMove(1, 0);
        if (e.code === 'Digit8') session.castPartnerMove(1, 1);
        if (e.code === 'Digit9') session.swapSlotWithBest(0);
        if (e.code === 'Digit0') session.swapSlotWithBest(1);
      }
      if (e.code === 'KeyQ' && !session.companionsEnabled) session.cycleBall(1);
      if (e.code === 'KeyB') session.toggleRide();
      // V: over the shoulder / through the trainer's eyes (the ride stable, above, owns V while it is open)
      if (e.code === 'KeyV' && (session.phase === 'playing' || session.phase === 'paused') && !session.arena) { const st = store(); st.setSettings({ view: st.save.settings.view === 'third' ? 'first' : 'third' }); }
      if (e.code === 'Space' || e.code === 'ControlLeft' || e.code === 'ControlRight') e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.current.delete(e.code); shift.current = e.shiftKey && e.code !== 'ShiftLeft' && e.code !== 'ShiftRight';
      const h = slotHolds.get(e.code);
      if (h) {
        clearTimeout(h.timer); slotHolds.delete(e.code);
        if (h.shown) store().setSlotTip(null);
        else if (h.tip.bar === 'berry') session.useBerry(h.tip.i); else session.useLoot(h.tip.i);
      }
    };
    const dropHolds = () => { for (const h of slotHolds.values()) clearTimeout(h.timer); if (slotHolds.size) { slotHolds.clear(); store().setSlotTip(null); } };
    const onBlur = () => { keys.current.clear(); shift.current = false; dropHolds(); };
    const onMouseMove = (e: MouseEvent) => {
      shift.current = e.shiftKey; // keeps sprint in sync even if a Shift keyup was swallowed by the OS/browser
      if (document.pointerLockElement !== el) return;
      const sens = store().save.settings.sensitivity;
      session.input.lookDX += e.movementX * sens; session.input.lookDY += e.movementY * sens;
    };
    const onMouseDown = (e: MouseEvent) => {
      if (store().isTouch) return;
      if (document.pointerLockElement !== el) {
        if (session.phase === 'playing' || session.phase === 'paused') { requestPointerLock(); if (session.phase === 'paused') { session.resume(); store().setOverlay('none'); } }
        return;
      }
      if (session.arena) { session.arenaCast(e.button === 2 ? 1 : 0); return; } // dojo: left = move 1, right = move 2
      if (e.button === 0 && session.playing) {
        if (!session.catchingAllowed) session.commandAttack(); // companion level, underwater: click a Pokémon = battle it
        else { const [fx, fy, fz] = session.player.forward(); session.fire(fx, fy, fz); } // a ball, the launcher or the laser — whatever is in hand
      }
      if (e.button === 2) { if (session.companionsEnabled && !session.catchingAllowed) session.commandAttack(); else if (!session.companionsEnabled) session.cycleBall(1); }
    };
    const onContext = (e: Event) => e.preventDefault();
    const onLockChange = () => {
      if (store().isTouch) return;
      if (document.pointerLockElement !== el && session.phase === 'playing' && !session.arena) { session.pause(); if (store().overlay === "none") store().setOverlay("pause"); }
    };
    const onVisibility = () => { if (document.hidden && session.playing) { session.pause(); store().setOverlay('pause'); } };
    window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur);
    document.addEventListener('mousemove', onMouseMove); el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('contextmenu', onContext); document.addEventListener('pointerlockchange', onLockChange); document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur);
      document.removeEventListener('mousemove', onMouseMove); el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('contextmenu', onContext); document.removeEventListener('pointerlockchange', onLockChange); document.removeEventListener('visibilitychange', onVisibility);
      dropHolds();
      canvasElement = null;
    };
  }, [gl]);

  useFrame((state, frameDt) => {
    // Keyboard → input (touch overlay writes its own values; only override when keys are down)
    const k = keys.current;
    if (!useStore.getState().isTouch) {
      const inp = session.input;
      inp.forward = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      inp.strafe = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      inp.up = (k.has('Space') ? 1 : 0) - (k.has('ControlLeft') || k.has('ControlRight') || k.has('KeyX') ? 1 : 0);
      inp.sprint = shift.current || k.has('ShiftLeft') || k.has('ShiftRight');
    }
    // a boat scene (the arrival, the finale) owns the camera until it hands over
    const cine = session.cine;
    if (cine) {
      const c = cine.frame.cam, pc = camera as THREE.PerspectiveCamera;
      camera.position.set(c.x, c.y, c.z); camera.lookAt(c.tx, c.ty, c.tz);
      if (Math.abs(pc.fov - c.fov) > 0.01) { pc.fov = c.fov; pc.updateProjectionMatrix(); }
      session.camFov = pc.fov; session.camAspect = pc.aspect; session.camYaw = session.player.yaw;
      session.viewMode = useStore.getState().save.settings.view === 'third' ? 'third' : 'first';
      chase.current.dist = GAME.THIRD.DIST;   // the dive's camera starts where the scene leaves it
      return;
    }
    const p = session.player;
    const sway = p.sway();
    const reduced = useStore.getState().save.settings.reducedMotion;
    const shake = session.shakeT > 0 && !reduced ? Math.min(1, session.shakeT / 1.5) * 0.22 : 0;
    const st = state.clock.elapsedTime;
    // third person: a real dive, swimming (riding a bird, the dojo and the menu reef keep the first-person camera)
    const third = useStore.getState().save.settings.view === 'third' && !session.demo && !session.arena && !session.ride
      && (session.phase === 'playing' || session.phase === 'paused' || session.phase === 'completing');
    session.viewMode = third ? 'third' : 'first';
    const sx = shake ? Math.sin(st * 37) * shake : 0, sy = shake ? Math.cos(st * 41) * shake : 0, sz = shake ? Math.sin(st * 29 + 1.7) * shake : 0;
    if (third) {
      const c = chase.current;
      chaseCamera(c, p, session.eco?.obstacles ?? [], c.dist, Math.min(0.05, frameDt), chaseSide((camera as THREE.PerspectiveCamera).aspect, useStore.getState().isTouch));
      // at the surface the camera stays above the water with the trainer: looking UP used to swing it down under the
      // swell, where the sky shows through the surface and the swimmer seemed to hang in the air (USER FEEDBACK 2026-12-24)
      { const u = Math.max(0, Math.min(1, (p.y + 0.9) / 0.7)), surf = u * u * (3 - 2 * u); if (surf > 0 && c.y < GAME.THIRD.SURFACE_CAM_Y) c.y += (GAME.THIRD.SURFACE_CAM_Y - c.y) * surf; }
      camera.position.set(c.x + sx, c.y + sy, c.z + sz);
      euler.current.set(p.pitch, p.yaw, 0);
      session.aimOrigin.x = c.x; session.aimOrigin.y = c.y; session.aimOrigin.z = c.z;
      session.aimNear = c.dist + GAME.THIRD.NEAR;
    } else {
      chase.current.dist = GAME.THIRD.MIN_DIST;   // the next switch to third person eases out from the trainer
      camera.position.set(p.x + sx, p.y + (reduced ? 0 : sway.dy) + sy, p.z + sz);
      euler.current.set(p.pitch, p.yaw, reduced ? 0 : sway.roll);
      session.aimOrigin.x = p.x; session.aimOrigin.y = p.y; session.aimOrigin.z = p.z;
      session.aimNear = 0.5;
    }
    camera.quaternion.setFromEuler(euler.current);
    // live projection for the touch throw's hand placement (portrait vs landscape)
    const pc = camera as THREE.PerspectiveCamera;
    session.camFov = pc.fov; session.camAspect = pc.aspect;
    const cam = camera as THREE.PerspectiveCamera;
    const targetFov = (third ? GAME.THIRD.FOV : 70) + Math.min(8, p.speed * 0.6);
    if (Math.abs(cam.fov - targetFov) > 0.05) { cam.fov += (targetFov - cam.fov) * Math.min(1, state.clock.getDelta() * 60 * 0.06 + 0.04); cam.updateProjectionMatrix(); }
    session.camYaw = p.yaw;
  });
  return null;
}
