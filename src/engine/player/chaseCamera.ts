/**
 * The third-person chase camera (2026-12-21). Pure: from the trainer's pose it gives the point the camera sits at —
 * behind, above and to the right of them along their own look direction — pulled in when sand or rock is in the way.
 * The camera keeps the trainer's exact yaw and pitch, so the crosshair's ray is parallel to where they swim.
 */
import { GAME } from '@/data/gameConfig';
import { floorY } from '../world/terrain';
import type { Obstacle } from '../world/terrain';

export interface ChasePose { x: number; y: number; z: number; yaw: number; pitch: number }
export interface ChaseOut { x: number; y: number; z: number; dist: number }

/** How far to the side of the trainer the camera sits, as a multiple of GAME.THIRD.RIGHT: the full offset on a wide
 *  screen, a third on a portrait one, and well over double on a wide TOUCH screen — there the ball counter sits in
 *  the middle of the screen, so the trainer stands left of it instead of under it. */
export const chaseSide = (aspect: number, touch: boolean): number => (aspect < 1 ? 0.35 : touch ? 2.3 : 1);

/** Whether a point is inside the sand or a rock (with the camera's padding). */
function blocked(x: number, y: number, z: number, obstacles: Obstacle[]): boolean {
  const pad = GAME.THIRD.PAD;
  if (y < floorY(x, z) + pad) return true;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i], r = o.r + pad;
    const dx = x - o.x, dy = y - o.y, dz = z - o.z;
    if (dx * dx + dy * dy + dz * dz < r * r) return true;
  }
  return false;
}

/** The camera's offset from the trainer at distance `d` (side scales the shoulder offset: 0 on a portrait screen). */
function at(out: ChaseOut, p: ChasePose, d: number, side: number): ChaseOut {
  const T = GAME.THIRD;
  const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
  const fx = -sy * cp, fy = sp, fz = -cy * cp;       // forward
  const rx = cy, rz = -sy;                            // right
  const ux = sy * sp, uy = cp, uz = cy * sp;          // up = right × forward
  const k = d / T.DIST;                               // the shoulder offset shrinks with the pull-in
  out.x = p.x - fx * d + rx * T.RIGHT * side * k + ux * T.UP * k;
  out.y = p.y - fy * d + uy * T.UP * k;
  out.z = p.z - fz * d + rz * T.RIGHT * side * k + uz * T.UP * k;
  out.dist = d;
  return out;
}

/**
 * Where the camera goes this frame. `prevDist` is last frame's distance: the camera snaps IN the moment something
 * is in the way and eases back OUT, so it never pops through a rock and never bounces.
 */
export function chaseCamera(out: ChaseOut, p: ChasePose, obstacles: Obstacle[], prevDist: number, dt: number, side = 1): ChaseOut {
  const T = GAME.THIRD;
  // walk from the trainer outward: the last clear step is as far as the camera may sit
  let clear: number = T.MIN_DIST;
  const STEPS = 12;
  for (let i = 1; i <= STEPS; i++) {
    const d = T.MIN_DIST + ((T.DIST - T.MIN_DIST) * i) / STEPS;
    at(out, p, d, side);
    if (blocked(out.x, out.y, out.z, obstacles)) break;
    clear = d;
  }
  const d = clear < prevDist ? clear : Math.min(clear, prevDist + T.EASE_OUT * dt);
  at(out, p, d, side);
  // a last guard on the sand itself (the walk tests points, the slope between them can still rise)
  const fl = floorY(out.x, out.z) + T.PAD;
  if (out.y < fl) out.y = fl;
  return out;
}
