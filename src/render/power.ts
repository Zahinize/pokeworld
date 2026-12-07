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
