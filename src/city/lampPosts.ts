import { isGateway } from './landmarks/sites';
import { decodeLamps, LAMP_N } from './lampFormat.ts';
import { TILE_SIZE } from './tileFormat.ts';

/**
 * Street lamps of the city: where they are, and what happens when somebody drives into one. All of them lie in one
 * small file (lampFormat.ts), loaded when the city wakes up. A lamp stops a slow car like a wall does; a fast one
 * knocks it over, and it stands up again after a while. Only this player sees that.
 */
const RADIUS = 0.16;
/** Knocked over from here on (m/s) */
export const FELL_SPEED = 11;
const FALL_TIME = 0.55;
const LIE = 14;
const RISE_TIME = 1.2;

export interface FallenLamp { x: number; z: number; since: number; /** Direction it falls in */ yaw: number; until: number; rising: boolean }

let tiles = new Map<number, Float64Array>();
let requested = false;
/** On phones every other lamp is left out, for the eye and the bumper alike */
let every = 1;
export const fallen = new Map<string, FallenLamp>();
const keyOf = (ix: number, iz: number): number => (ix + 512) * 1024 + (iz + 512);
const nameOf = (x: number, z: number): string => `${x.toFixed(1)},${z.toFixed(1)}`;

function withoutGateways(l: Float64Array): Float64Array {
  const keep: number[] = [];
  for (let i = 0; i < l.length; i += LAMP_N) if (!isGateway(l[i], l[i + 1])) keep.push(i);
  if (keep.length * LAMP_N === l.length) return l;
  return Float64Array.from(keep.flatMap((i) => [...l.subarray(i, i + LAMP_N)]));
}

export function loadLamps(sparse: boolean): void {
  if (requested) return;
  requested = true;
  every = sparse ? 2 : 1;
  fetch(`${import.meta.env.BASE_URL}lamps-city.bin`)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
    .then((b) => {
      const next = new Map<number, Float64Array>();
      decodeLamps(b).forEach((l, name) => { const [ix, iz] = name.split('_').map(Number); next.set(keyOf(ix, iz), withoutGateways(l)); });
      tiles = next;
    })
    .catch(() => window.setTimeout(() => { requested = false; }, 10_000));
}
export const lampsReady = (): boolean => tiles.size > 0;

/** Calls `fn` with every lamp in the box until it returns true. Numbers of a lamp: see lampFormat.ts */
export function someLamp(x0: number, z0: number, x1: number, z1: number, fn: (l: Float64Array, i: number) => boolean): boolean {
  for (let ix = Math.floor(x0 / TILE_SIZE); ix <= Math.floor(x1 / TILE_SIZE); ix++) for (let iz = Math.floor(z0 / TILE_SIZE); iz <= Math.floor(z1 / TILE_SIZE); iz++) {
    const l = tiles.get(keyOf(ix, iz));
    if (!l) continue;
    for (let i = 0; i < l.length; i += LAMP_N * every) if (l[i] >= x0 && l[i] <= x1 && l[i + 1] >= z0 && l[i + 1] <= z1 && fn(l, i)) return true;
  }
  return false;
}

const stands = (l: Float64Array, i: number, y: number): boolean => Math.abs(l[i + 2] - y) < 1.8 && !(fallen.size && fallen.has(nameOf(l[i], l[i + 1])));

/** Does a car (rectangle) at height `y` touch a lamp post that stands? */
export function hitsLamp(x: number, z: number, y: number, rotY: number, width: number, length: number): boolean {
  if (!tiles.size) return false;
  const [cos, sin, hw, hl] = [Math.cos(rotY), Math.sin(rotY), width / 2 + RADIUS, length / 2 + RADIUS];
  const r = Math.hypot(hw, hl);
  return someLamp(x - r, z - r, x + r, z + r, (l, i) => {
    const [dx, dz] = [l[i] - x, l[i + 1] - z];
    return Math.abs(dx * cos - dz * sin) < hw && Math.abs(dx * sin + dz * cos) < hl && stands(l, i, y);
  });
}

/** Pushes somebody on foot (a circle) out of lamp posts */
export function clampLamps(p: [number, number], y: number, radius: number): void {
  if (!tiles.size) return;
  const r = radius + RADIUS;
  const [x, z] = p;
  someLamp(x - r, z - r, x + r, z + r, (l, i) => {
    const [dx, dz] = [p[0] - l[i], p[1] - l[i + 1]];
    const d = Math.hypot(dx, dz);
    if (d >= r || d < 1e-6 || !stands(l, i, y)) return false;
    p[0] += (dx / d) * (r - d);
    p[1] += (dz / d) * (r - d);
    return false;
  });
}

export interface MovingCar { x: number; z: number; y: number; vx: number; vz: number; rotY: number; width: number; length: number }

/**
 * A fast car is about to run into a lamp: it falls before the car gets there, so that the car is not stopped.
 * True if one fell.
 */
export function fellLamps(c: MovingCar, now: number): boolean {
  const speed = Math.hypot(c.vx, c.vz);
  if (speed < FELL_SPEED || !tiles.size) return false;
  // Where the car will be within the next frames
  const ahead = speed * 0.09 + 0.25;
  const [ux, uz] = [c.vx / speed, c.vz / speed];
  const [cos, sin, hw, hl] = [Math.cos(c.rotY), Math.sin(c.rotY), c.width / 2 + RADIUS + 0.05, c.length / 2 + RADIUS + 0.05];
  const r = Math.hypot(hw, hl) + ahead;
  let any = false;
  someLamp(c.x - r, c.z - r, c.x + r, c.z + r, (l, i) => {
    for (let s = 0; s <= ahead + 0.2; s += 0.2) {
      const [dx, dz] = [l[i] - c.x - ux * s, l[i + 1] - c.z - uz * s];
      if (Math.abs(dx * cos - dz * sin) >= hw || Math.abs(dx * sin + dz * cos) >= hl) continue;
      if (!stands(l, i, c.y)) break;
      fallen.set(nameOf(l[i], l[i + 1]), { x: l[i], z: l[i + 1], since: now, yaw: Math.atan2(ux, uz), until: now + LIE, rising: false });
      any = true;
      break;
    }
    return false;
  });
  return any;
}

/** Those that have lain long enough stand up again, unless `busy`: somebody is in the way */
export function raiseLamps(now: number, busy: (x: number, z: number) => boolean): void {
  fallen.forEach((f, key) => {
    if (now < f.until) return;
    if (f.rising && now < f.until + RISE_TIME) return;
    if (busy(f.x, f.z)) { f.until = now + 1; f.rising = false; return; }
    if (f.rising) fallen.delete(key);
    else { f.rising = true; f.until = now; }
  });
}
/** Is one of them on its way down or up? */
export function lampsMove(now: number): boolean {
  let any = false;
  fallen.forEach((f) => { any ||= f.rising || now - f.since < FALL_TIME + 0.1; });
  return any;
}

/** How far over a lamp leans (rad), and which way; null = it stands */
export function leanOf(x: number, z: number, now: number): { angle: number; yaw: number } | null {
  if (!fallen.size) return null;
  const f = fallen.get(nameOf(x, z));
  if (!f) return null;
  const down = Math.min(1, (now - f.since) / FALL_TIME) ** 2;
  const up = Math.max(0, Math.min(1, (now - f.until) / RISE_TIME));
  return { angle: 1.52 * down * (1 - up * up * (3 - 2 * up)), yaw: f.yaw };
}
