import { isInWorld, isOnSite } from '../city/bounds';
import { cityHeightAt, citySurfaceAt, hitsCityWall, isCityBuilding, isCityOpen, isCityWater } from '../city/cityWorld';
import { Surface } from '../utils/surfaces';
import { routes, routesReady } from '../traffic/routes';
import { ENV } from '../utils/envState';

/**
 * Where patrols with a speed gun may stand: next to straight stretches of the traffic's streets. Which of them are
 * taken follows from the room's clock and hour alone, so all players see the same ones without sending anything.
 */
export interface Post { n: number; x: number; z: number; y: number; yaw: number; limit: number }

const EVERY = 160;
const APART = 650;
/** The patrols move on this often (s) */
const SHIFT = 600;
const MANNED = 0.3;
/** At night most of them are off duty; those who stay are some of the day's */
const MANNED_AT_NIGHT = 0.12;
const isNight = (): boolean => ENV.hour >= 22 || ENV.hour < 6;

export function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 4099, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

let posts: Post[] | null = null;
function build(): Post[] {
  const out: Post[] = [];
  const cells = new Map<string, Post[]>();
  routes.forEach((r) => {
    let way = 0;
    for (let i = 1; i < r.n - 2; i++) {
      const [dx, dz] = [r.x[i + 1] - r.x[i], r.z[i + 1] - r.z[i]];
      way += Math.hypot(dx, dz);
      if (way < EVERY) continue;
      const yaw = Math.atan2(dx, dz);
      const before = Math.atan2(r.x[i] - r.x[i - 1], r.z[i] - r.z[i - 1]);
      if (Math.cos(yaw - before) < 0.995 || r.v[i] < 11) continue;
      const [x, z] = [r.x[i], r.z[i]];
      const [cx, cz] = [Math.floor(x / APART), Math.floor(z / APART)];
      let free = true;
      for (let a = -1; a <= 1 && free; a++) for (let b = -1; b <= 1 && free; b++) free = !cells.get(`${cx + a},${cz + b}`)?.some((p) => Math.hypot(p.x - x, p.z - z) < APART);
      if (!free) continue;
      way = 0;
      const post: Post = { n: out.length, x, z, y: r.y[i], yaw, limit: r.limit[i] };
      out.push(post);
      const key = `${cx},${cz}`;
      cells.set(key, [...(cells.get(key) ?? []), post]);
    }
  });
  return out;
}

/** Manned posts within `reach` */
export function mannedNear(x: number, z: number, reach: number, clock: number): Post[] {
  if (!posts) { if (!routesReady()) return []; posts = build(); }
  const shift = Math.floor(clock / SHIFT);
  const manned = isNight() ? MANNED_AT_NIGHT : MANNED;
  return posts.filter((p) => Math.abs(p.x - x) < reach && Math.abs(p.z - z) < reach && hash(p.n, shift) < manned);
}

const isRoad = (x: number, z: number): boolean => { const s = citySurfaceAt(x, z); return s === Surface.Asphalt || s === Surface.Setts; };

/**
 * First free place on the right of a lane for something `width` wide and `length` long. Null = there is none,
 * undefined = the ground is not loaded yet.
 */
export function besideLane(at: { x: number; z: number; y: number; yaw: number }, width: number, length: number, reach: number): { x: number; z: number; y: number } | null | undefined {
  const [rx, rz] = [-Math.cos(at.yaw), Math.sin(at.yaw)];
  const [fx, fz] = [Math.sin(at.yaw), Math.cos(at.yaw)];
  for (let s = 1.5; s <= reach; s += 0.4) {
    const [x, z] = [at.x + rx * (s + width / 2), at.z + rz * (s + width / 2)];
    if (!isCityOpen(x, z)) return undefined;
    if (!isInWorld(x, z) || isOnSite(x, z)) return null;
    let free = true;
    for (const a of [-0.5, 0, 0.5]) for (const b of [-0.5, 0, 0.5]) {
      const [px, pz] = [x + rx * a * width + fx * b * length, z + rz * a * width + fz * b * length];
      if (isRoad(px, pz) || isCityWater(px, pz) || isCityBuilding(px, pz)) free = false;
    }
    if (!free) continue;
    const y = cityHeightAt(x, z, at.y + 0.5);
    // Not down the bank next to a bridge
    if (Math.abs(y - at.y) > 1.5) return null;
    if (!hitsCityWall(x, z, at.yaw, width, length)) return { x, z, y };
  }
  return null;
}
