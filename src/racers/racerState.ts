import type * as THREE from 'three';
import type { RemoteCarLiveState } from '../utils/multiplayer';

/** cruise = minds its own business, tease = comes up to the player, race = against the player */
export type Mood = 'cruise' | 'tease' | 'race';

export interface Racer {
  /** Starts with `racer:` */
  id: string;
  name: string;
  width: number; length: number;
  /** Not in town now: neither drawn nor solid */
  here: boolean;
  backAt: number;
  /** Its lane (a place in `routes`) and the time on it, only to say where along it */
  route: number; tau: number; hint: number;
  /** Metres above the yard of the hall, like in the traffic */
  x: number; z: number; y: number; yaw: number;
  vx: number; vz: number;
  /** Speed along the lane (m/s), what it wants, and what the next bends and cars allow */
  v: number; want: number; allowed: number;
  /** Bend ahead (1/m, + = left) */
  bend: number;
  /** Direction of the lane, smoothed */
  dir: number;
  /** To the left of the middle of the lane (m), how fast, and where it wants to be */
  off: number; offV: number; offWant: number;
  /** Angle between the nose and the way it goes (rad, + = nose to the left) */
  slip: number;
  /** Left over from changing to another lane, dies down */
  jump: { x: number; z: number };
  /** Knocked aside: how far, how fast, and turned by how much */
  shove: { x: number; z: number; vx: number; vz: number; turn: number; spin: number };
  stunned: number;
  /** Stands behind something since then (s), 0 = it does not; it pushes through the traffic until `bold` */
  stuck: number; bold: number;
  braking: boolean;
  mood: Mood;
  since: number;
  /** Side by side with the player since then, 0 = not yet, and their lowest speed meanwhile */
  beside: number; base: number;
  /** The player ahead of it along the road (m), the last time both were on the same one, and when */
  gap: number; metAt: number;
  calmUntil: number;
}

export const racers: Racer[] = [];
/** The same cars as other players' cars look to the sound, the smoke and the lights */
export const racerStates = new Map<string, RemoteCarLiveState>();
/** Models of those in sight */
export const racerGroups: Record<string, THREE.Group | null> = {};

/** For collisions, like `forPoliceNear`. `y`: level of the one who asks */
export function forRacersNear(x: number, z: number, y: number, radius: number, fn: (r: Racer) => void): void {
  for (const r of racers) {
    if (r.here && Math.abs(r.x - x) < radius && Math.abs(r.z - z) < radius && !(Math.abs(r.y - y) > 2.2)) fn(r);
  }
}

/** The player's car ran into it: (dx, dz) points from them to it */
export function hitRacer(id: string, speed: number, dx: number, dz: number, fromX: number, fromZ: number): void {
  const r = racers.find((c) => c.id === id);
  if (!r || speed < 1.5) return;
  const push = Math.min(12, speed * 0.55);
  const s = r.shove;
  s.vx += dx * push;
  s.vz += dz * push;
  // Off the middle: it spins
  s.spin = Math.max(-4, Math.min(4, s.spin + ((r.z - fromZ) * dx - (r.x - fromX) * dz) * push * -0.14));
  r.v *= 1 - Math.min(0.7, speed / 25);
  if (speed > 11) r.stunned = performance.now() + 2500;
}
