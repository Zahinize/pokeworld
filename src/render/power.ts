/**
 * Battery awareness. Chrome exposes navigator.getBattery(); Safari and Firefox do not, so the game also
 * adapts from frame time (AdaptiveDpr in Scene.tsx) — this module only decides the *battery saver* tier.
 */
import { useSyncExternalStore } from 'react';

export interface PowerState { discharging: boolean; level: number; known: boolean }

let state: PowerState = { discharging: false, level: 1, known: false };
const listeners = new Set<() => void>();
let started = false;

function publish(next: PowerState) { state = next; for (const l of listeners) l(); }

interface BatteryLike extends EventTarget { charging: boolean; level: number }

/** Start watching the battery (idempotent, no-op where the API is missing). */
export function watchPower() {
  if (started) return;
  started = true;
  const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryLike> };
  if (!nav.getBattery) return;
  nav.getBattery().then((b) => {
    const sync = () => publish({ discharging: !b.charging, level: b.level, known: true });
    b.addEventListener('chargingchange', sync);
    b.addEventListener('levelchange', sync);
    sync();
  }).catch(() => {});
}

export function powerState(): PowerState { return state; }

export type BatterySaverSetting = 'auto' | 'on' | 'off';

/** Auto: a laptop or phone running down (discharging at or under 30%). */
export const SAVER_AUTO_LEVEL = 0.3;

export function batterySaverActive(setting: BatterySaverSetting, p: PowerState = state): boolean {
  if (setting === 'on') return true;
  if (setting === 'off') return false;
  return p.known && p.discharging && p.level <= SAVER_AUTO_LEVEL;
}

export function usePowerState(): PowerState {
  return useSyncExternalStore((cb) => { watchPower(); listeners.add(cb); return () => { listeners.delete(cb); }; }, powerState, powerState);
}

/** The render tier for a quality setting: an explicit choice stands; Auto reads the device, and the battery saver steps Auto down one tier. */
export function resolveQuality(setting: 'auto' | 'high' | 'medium' | 'low', isTouch: boolean, saver = false): 'high' | 'medium' | 'low' {
  if (setting !== 'auto') return setting;
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as any).deviceMemory ?? 8;
  const tier = isTouch ? (mem >= 6 && cores >= 6 ? 'medium' : 'low') : cores >= 6 ? 'high' : 'medium';
  // the battery saver steps Auto down one tier (a chosen tier is the player's call and stays)
  return saver ? (tier === 'high' ? 'medium' : 'low') : tier;
}
