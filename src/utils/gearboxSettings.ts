import { useEffect, useState } from 'react';

/**
 * Gearbox choice (automatic / manual), remembered on this device, plus the shift requests
 * coming from the keyboard and the on-screen buttons.
 */
const STORAGE_KEY = 'planer_hali_gearbox_v1';

function load(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === 'manual';
  } catch {
    return false;
  }
}

let manual = load();
let pendingShift = 0;
const listeners = new Set<(manual: boolean) => void>();

export function isManualGearbox(): boolean {
  return manual;
}

export function toggleManualGearbox(): void {
  manual = !manual;
  pendingShift = 0;
  try {
    localStorage.setItem(STORAGE_KEY, manual ? 'manual' : 'auto');
  } catch {
    /* private mode: keep it for this session */
  }
  for (const fn of listeners) fn(manual);
}

export function useManualGearbox(): boolean {
  const [value, setValue] = useState(manual);
  useEffect(() => {
    setValue(manual);
    listeners.add(setValue);
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return value;
}

/** Ask for one gear up / down (ignored by the automatic) */
export function requestShift(dir: 1 | -1): void {
  if (manual) pendingShift = Math.max(-3, Math.min(3, pendingShift + dir));
}

/** Next requested step, +1 / -1 / 0 (once per driving frame; quick double taps are queued) */
export function takeShiftRequest(): number {
  const step = Math.sign(pendingShift);
  pendingShift -= step;
  return step;
}

export function clearShiftRequests(): void {
  pendingShift = 0;
}
