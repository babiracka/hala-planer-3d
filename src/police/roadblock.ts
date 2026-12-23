import { isInWorld, isOnSite } from '../city/bounds';
import { cityHeightAt, citySurfaceAt, hitsCityWall, isCityOpen } from '../city/cityWorld';
import { Surface } from '../utils/surfaces';
import { routes } from '../traffic/routes';
import { lanesNear } from './lanes';

/** Roadblocks: where they fit on the way ahead of the player, and the strips of spikes across it */
export interface Site {
  /** Middle of the blocked half of the road */
  x: number; z: number; y: number; yaw: number;
  /** Half of its width (m) */
  half: number;
  /** The middle of the right lane there */
  lane: { x: number; z: number; y: number; yaw: number };
}

/** Not closer than one can see and still stop, not further than the ground is usually loaded */
const NEAREST = 170;
const FURTHEST = 300;
const isRoad = (x: number, z: number): boolean => { const s = citySurfaceAt(x, z); return s === Surface.Asphalt || s === Surface.Setts; };

/** How wide the road goes on from a point (m) */
function extent(x: number, z: number, dx: number, dz: number, most: number): number {
  let d = 0;
  while (d < most && isRoad(x + dx * (d + 0.25), z + dz * (d + 0.25))) d += 0.25;
  return d;
}

/** All lanes of one direction at a point of a route; null = no good place */
function siteAt(route: number, i: number): Site | null {
  const r = routes[route];
  const [x, z, y] = [r.x[i], r.z[i], r.y[i]];
  const yaw = Math.atan2(r.x[i + 1] - x, r.z[i + 1] - z);
  const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
  if (!isCityOpen(x, z) || !isInWorld(x, z) || isOnSite(x, z)) return null;
  const right = extent(x, z, -fz, fx, 6);
  if (right < 1 || right >= 6) return null;
  const second = r.left[i];
  const road = extent(x, z, fz, -fx, 12);
  // A wide carriageway up to its far kerb, else only the lanes known to go this way
  let left = second > 0 && road <= second + 5.5 ? road : Math.min(road, second + 1.75);
  for (const l of lanesNear(x, z, y, 12)) if (l.ux * fx + l.uz * fz < -0.7) left = Math.min(left, Math.max(1.5, l.d / 2));
  const mid = (right - left) / 2;
  const site: Site = { x: x - fz * mid, z: z + fx * mid, y, yaw, half: (left + right) / 2, lane: { x, z, y, yaw } };
  if (hitsCityWall(site.x, site.z, yaw, site.half * 2 - 0.4, 6)) return null;
  site.y = cityHeightAt(site.x, site.z, y + 0.5);
  return Math.abs(site.y - y) > 1.5 ? null : site;
}

/** A place on the street the player is driving along, some way ahead; null = none for now */
export function siteAhead(x: number, z: number, y: number, ux: number, uz: number): Site | null {
  const lane = lanesNear(x, z, y, 8).find((l) => l.ux * ux + l.uz * uz > 0.7);
  if (!lane) return null;
  const r = routes[lane.route];
  let way = 0;
  let checked = 0;
  for (let i = lane.i, k = 0; k < 400 && way < FURTHEST; k++) {
    const next = (i + 1) % (r.n - 1);
    way += Math.hypot(r.x[next] - r.x[i], r.z[next] - r.z[i]);
    i = next;
    if (way < NEAREST || way - checked < 12 || Math.hypot(r.x[i] - x, r.z[i] - z) < NEAREST * 0.7) continue;
    checked = way;
    const site = siteAt(lane.route, i);
    if (site) return site;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Spikes
// ---------------------------------------------------------------------------

export interface Strip { x: number; z: number; y: number; yaw: number; half: number; since: number; guest: boolean; side: number[] }
/** By id: `own`, or `g<slot>` for those of the others */
export const strips = new Map<string, Strip>();
export function layStrip(id: string, at: { x: number; z: number; y: number; yaw: number; half: number }, now: number, guest: boolean): void {
  const old = strips.get(id);
  if (old && Math.hypot(old.x - at.x, old.z - at.z) < 1) { old.since = now; return; }
  strips.set(id, { x: at.x, z: at.z, y: at.y, yaw: at.yaw, half: at.half, since: now, guest, side: [] });
}

/** Which wheels of a car (0 left front, 1 right front, 2 left rear, 3 right rear) went over spikes since the last call */
export function wheelsOnSpikes(car: { x: number; z: number; y: number; rotY: number; length: number }): number[] {
  const out: number[] = [];
  const [s, c] = [Math.sin(car.rotY), Math.cos(car.rotY)];
  strips.forEach((p) => {
    if (Math.hypot(p.x - car.x, p.z - car.z) > 30 || Math.abs(p.y - car.y) > 2) { p.side = []; return; }
    const [ux, uz] = [Math.sin(p.yaw), Math.cos(p.yaw)];
    for (let w = 0; w < 4; w++) {
      const along = (w < 2 ? 0.3 : -0.3) * car.length;
      const left = w % 2 ? -0.75 : 0.75;
      const [dx, dz] = [car.x + s * along + c * left - p.x, car.z + c * along - s * left - p.z];
      const before = p.side[w];
      const at = dx * ux + dz * uz;
      p.side[w] = at;
      if (before !== undefined && before < 0 !== at < 0 && Math.abs(dx * uz - dz * ux) < p.half && !out.includes(w)) out.push(w);
    }
  });
  return out;
}

const listeners = new Set<(wheels: readonly number[]) => void>();
/** The player's own car drove over spikes with these wheels */
export function onSpikes(fn: (wheels: readonly number[]) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export const tellSpikes = (wheels: readonly number[]): void => listeners.forEach((fn) => fn(wheels));
