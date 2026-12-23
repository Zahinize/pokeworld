/**
 * Underwater swimming controller. Framework-agnostic: consumes an InputState and produces a pose.
 * Acceleration/inertia/damping give the "swimming, not walking" feel; camera sway is gentle.
 */
import { GAME } from '@/data/gameConfig';
import { SKY } from '@/data/sky';
import { floorY } from '../world/terrain';
import type { Obstacle } from '../world/terrain';

export interface InputState {
  forward: number;   // -1..1
  strafe: number;    // -1..1
  up: number;        // -1..1
  sprint: boolean;
  lookDX: number;    // accumulated mouse/touch delta (pixels) since last frame
  lookDY: number;
}

export class PlayerController {
  x = 0; y = -14; z = 0;
  vx = 0; vy = 0; vz = 0;
  yaw = 0;        // radians, around Y
  pitch = 0;      // radians
  speed = 0;
  swayT = 0;
  /** Sustained-movement timer driving auto-sprint (no sprint button needed). */
  sustainT = 0;
  /** Auto-sprint latch with hysteresis: engages after AUTO_SPRINT_AFTER, and only lets go
   *  once the timer has drained well below it — joystick re-grips never cause speed sags. */
  private autoSprint = false;
  private maxCur: number = GAME.SWIM_SPEED;
  sensitivity = 0.0022;
  invertY = false;
  /** Mounted on a sky legendary: its cruise speed (m/s). null = swimming. While set, the
   *  player flies — surface buoyancy is off and altitude is clamped to the ride band. */
  rideSpeed: number | null = null;

  reset(x: number, y: number, z: number, yaw = 0) {
    this.x = x; this.y = y; this.z = z; this.vx = this.vy = this.vz = 0; this.yaw = yaw; this.pitch = 0;
    this.sustainT = 0; this.autoSprint = false; this.maxCur = GAME.SWIM_SPEED; this.rideSpeed = null;
  }

  /** How far above the waterline the player point may rise when not riding (the session lowers it in third person,
   *  where the point is the visible trainer's chest: SKY.SURFACE_MAX_THIRD_Y). */
  surfaceMaxY: number = SKY.SURFACE_MAX_Y;

  update(dt: number, input: InputState, obstacles: Obstacle[]) {
    dt = Math.min(dt, 0.05);
    // Look
    this.yaw -= input.lookDX * this.sensitivity;
    this.pitch -= input.lookDY * this.sensitivity * (this.invertY ? -1 : 1);
    const lim = Math.PI / 2 - 0.05;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));

    // Movement directions (forward follows the look direction including pitch — you swim where you look)
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const fx = -sy * cp, fy = sp, fz = -cy * cp;
    const rx = cy, rz = -sy;
    // Auto-sprint, one rule only: keep swimming for AUTO_SPRINT_AFTER seconds and you speed
    // up — exactly like the old sprint button, just held for you. Stop, and drag slows you.
    const mag = Math.hypot(input.forward, input.strafe, input.up);
    this.sustainT = mag > 0.5
      ? Math.min(GAME.AUTO_SPRINT_AFTER + 0.5, this.sustainT + dt)
      : Math.max(0, this.sustainT - 1.5 * dt);
    if (this.sustainT > GAME.AUTO_SPRINT_AFTER) this.autoSprint = true;
    else if (this.sustainT < GAME.AUTO_SPRINT_OFF) this.autoSprint = false;
    const effSprint = input.sprint || this.autoSprint;
    const riding = this.rideSpeed != null;
    const targetMax: number = riding
      ? this.rideSpeed! * (effSprint ? SKY.RIDE.SPRINT_MULT : 1)
      : effSprint ? GAME.SWIM_SPRINT : GAME.SWIM_SPEED;
    // speeding up is eager; the cap never snaps down mid-swim
    const tau = targetMax >= this.maxCur ? GAME.SPEED_RAMP_TAU : GAME.SPEED_RAMP_TAU_DOWN;
    this.maxCur += (targetMax - this.maxCur) * (1 - Math.exp(-dt / tau));
    const max = this.maxCur;
    let ax = fx * input.forward + rx * input.strafe;
    let ay = fy * input.forward + input.up * 0.85;
    let az = fz * input.forward + rz * input.strafe;
    const al = Math.hypot(ax, ay, az);
    if (al > 1) { ax /= al; ay /= al; az /= al; }
    const accel = (effSprint ? GAME.SWIM_SPRINT_ACCEL : GAME.SWIM_ACCEL) * (riding ? 2.2 : 1);
    this.vx += ax * accel * dt; this.vy += ay * accel * dt; this.vz += az * accel * dt;
    // Damping (water resistance; thinner in the air so a mount glides)
    const damp = Math.exp(-GAME.SWIM_DAMPING * (riding ? 0.55 : 1) * dt);
    this.vx *= damp; this.vy *= damp; this.vz *= damp;
    const sp2 = Math.hypot(this.vx, this.vy, this.vz);
    if (sp2 > max) { const f = max / sp2; this.vx *= f; this.vy *= f; this.vz *= f; }
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;
    this.speed = Math.hypot(this.vx, this.vy, this.vz);

    // Constraints
    const fy0 = floorY(this.x, this.z) + 1.2;
    if (this.y < fy0) { this.y = fy0; if (this.vy < 0) this.vy = 0; }
    if (riding) {
      // On the wing: no buoyancy — fly free between just above the swell and the flock band
      if (this.y < SKY.RIDE.ALT_MIN) { this.y = SKY.RIDE.ALT_MIN; if (this.vy < 0) this.vy = 0; }
      if (this.y > SKY.RIDE.ALT_MAX) { this.y = SKY.RIDE.ALT_MAX; if (this.vy > 0) this.vy = 0; }
    } else {
      // Surface: a buoyancy spring lets the swimmer break the waterline and bob there, but never fly
      if (this.y > SKY.BUOYANCY_BAND_Y) this.vy -= (this.y - SKY.BUOYANCY_BAND_Y) * SKY.BUOYANCY_K * dt;
      // near the surface the wetsuit floats: bob at the waterline hands-free (a held dive key still wins)
      else if (this.y > SKY.FLOAT_ZONE_Y && input.up >= 0) this.vy += (SKY.BUOYANCY_BAND_Y - this.y) * SKY.FLOAT_K * dt;
      if (this.y > this.surfaceMaxY) { this.y = this.surfaceMaxY; if (this.vy > 0) this.vy = 0; }
    }
    const r = Math.hypot(this.x, this.z);
    if (r > GAME.PLAYER_BOUNDS_RADIUS) { const f = GAME.PLAYER_BOUNDS_RADIUS / r; this.x *= f; this.z *= f; }
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const dx = this.x - o.x, dy = this.y - o.y, dz = this.z - o.z;
      const rr = o.r + 0.9;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < rr * rr) { const d = Math.sqrt(d2) || 0.01; const push = rr - d; this.x += (dx / d) * push; this.y += (dy / d) * push; this.z += (dz / d) * push; }
    }
    this.swayT += dt * (0.6 + this.speed * 0.08);
  }

  /** Forward unit vector of the look direction. */
  forward(): [number, number, number] {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    return [-sy * cp, sp, -cy * cp];
  }

  /** Gentle camera sway offsets (position, roll) — subtle to avoid motion sickness. */
  sway(): { dy: number; roll: number } {
    const a = 0.035 + Math.min(0.05, this.speed * 0.006);
    // riding the swell: extra bob while the head is near the waterline
    const surf = Math.max(0, 1 - Math.abs(this.y) * 1.1);
    const bob = Math.sin(this.swayT * Math.PI * 2 * SKY.SURFACE_BOB_HZ) * SKY.SURFACE_BOB_AMP * surf;
    // at the waterline the eyes ride above the swell instead of straddling the interface
    const lift = surf * 0.34;
    return { dy: Math.sin(this.swayT * 1.1) * a + bob + lift, roll: Math.sin(this.swayT * 0.7) * 0.004 * (1 + surf) };
  }
}
