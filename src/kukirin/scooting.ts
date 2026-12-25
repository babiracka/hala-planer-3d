import { useSyncExternalStore } from 'react';
import type { Rider } from './riders';

/**
 * Riding a scooter taken from its rider. To the rest of the game we are on foot and fast: walls, doors and the room
 * need to know nothing new. Leaf module: the walking step (Scene.tsx) moves it, ScooterHud gets on and off.
 */
/** 40 km/h, as unlocked ones do (m/s) */
const TOP = 11;
const [PULL, ROLL, BRAKE] = [3.5, 1.2, 9];
/** Backwards only on one foot */
const BACK = 1.2;
/** Steering with the keys (rad/s) */
const STEER = 1.7;
/** The deck lifts the eyes this much (m) */
export const DECK = 0.15;

interface Ridden {
  /** Whose it was: left somewhere, it lies there as his */
  from: Rider;
  /** m/s, forwards */
  speed: number;
  x: number; z: number; yaw: number;
}
let ridden: Ridden | null = null;
const listeners = new Set<() => void>();

export const getScooter = (): Ridden | null => ridden;
export const useScooting = (): boolean =>
  useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => ridden !== null);
export function setScooter(next: Ridden | null): void {
  ridden = next;
  listeners.forEach((fn) => fn());
}

/** Before the walking step. gas: 1 = go, -1 = brake. Returns how far to turn (rad) */
export function driveScooter(s: Ridden, gas: number, steer: number, dt: number): number {
  const goal = gas > 0 ? TOP * gas : gas < 0 ? BACK * gas : 0;
  const rate = gas > 0 && s.speed < goal ? PULL : gas < 0 && s.speed > 0 ? BRAKE : ROLL;
  s.speed += Math.max(-rate * dt, Math.min(rate * dt, goal - s.speed));
  return -steer * STEER * Math.min(1, 0.35 + Math.abs(s.speed) / 4) * dt;
}

/** After it: walls and cars take the speed away */
export function scooterMoved(s: Ridden, x: number, z: number, yaw: number, dt: number): void {
  const went = dt > 0 ? Math.hypot(x - s.x, z - s.z) / dt : 0;
  if (went < Math.abs(s.speed) - 1) s.speed = Math.sign(s.speed) * went;
  s.x = x;
  s.z = z;
  s.yaw = yaw;
}
