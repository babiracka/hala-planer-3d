import { shareOf } from '../traffic/popularity.ts';
import { FLEET } from '../traffic/trafficFleet.ts';
import { AREA, LINE, TILE_SIZE, type CityTile, type Ring } from './tileFormat.ts';

/**
 * Cars parked on the car parks of the map. Worked out from the tile alone (in the tile worker), so everybody in a
 * room sees the same ones and nothing has to be downloaded: along the lanes that are mapped through a car park, else
 * in rows along its longest side. No three.js: numbers in, numbers out.
 */
/** Numbers per car: x, z (m from the tile centre), heading, model (trafficFleet.ts), colour, height of its floor (NaN = on the ground) */
export const PARKED_SIZE = 6;
const BAY = 2.6;
const DEPTH = 5;
const AISLE = 6;
/** How full: small ones in the city are busier than a field in front of a mall */
const FULL = 0.6;
const FULL_LARGE = 0.35;
const FULL_FLOOR = 0.4;
const LARGE = 120;
/** Ordinary cars whose models are light enough to stand there by the dozen */
const MODELS: readonly number[] = [0, 1, 6, 8, 10, 12, 14, 26, 28, 29, 30, 32, 34, 60, 61, 62, 63, 66, 67, 68, 69, 70, 71, 72, 74, 76, 82];
export const PARKED_COLORS = 10;
const HALF = TILE_SIZE / 2;

type Spot = [x: number, z: number, yaw: number];
interface Segment { ax: number; az: number; bx: number; bz: number; half: number; lane: boolean }

const SHARES = MODELS.reduce((s, m) => s + shareOf(FLEET[m].id), 0);
function pick(r: number): number {
  let left = r * SHARES;
  return MODELS.find((m) => (left -= shareOf(FLEET[m].id)) < 0) ?? MODELS[0];
}

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(c + 1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function inRing(x: number, z: number, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
}
function toSegment(x: number, z: number, s: Segment): number {
  const [dx, dz] = [s.bx - s.ax, s.bz - s.az];
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1e-9)));
  return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
}
/** Of a car: its middle, sides and corners */
const BODY = [-0.95, 0, 0.95].flatMap((a) => [-2.25, 0, 2.25].map((b) => [a, b] as const));

/** `free`: is there nothing but the car park at a point: no building, water, bridge or kerb */
export function parkCars(tile: CityTile, ix: number, iz: number, free: (x: number, z: number) => boolean): Float32Array {
  const out: number[] = [];
  const park = ([x, z, yaw]: Spot, full: number, group: number, n: number, y: number): void => {
    const r = (k: number) => hash((ix + 512) * 1024 + iz + 512, group * 8 + k, n);
    if (r(0) > full) return;
    const back = r(1) < 0.3 ? Math.PI : 0;
    const [s, c, shift] = [Math.sin(yaw), Math.cos(yaw), (r(2) - 0.5) * 0.3];
    const deep = (r(3) - 0.5) * 0.3;
    out.push(x + shift * c + deep * s, z - shift * s + deep * c, yaw + back + (r(4) - 0.5) * 0.05, pick(r(5)), Math.floor(r(6) * PARKED_COLORS), y);
  };
  let lot = 0;
  for (const area of tile.areas) {
    if (area.kind !== AREA.parking) continue;
    lot++;
    const ring = area.rings[0];
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    let size = 0;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      size += (ring[i] * ring[j + 1] - ring[j] * ring[i + 1]) / 2;
      x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]);
      z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]);
    }
    size = Math.abs(size);
    if (size < 25) continue;
    const streets: Segment[] = [];
    for (const l of tile.lines) {
      if (l.kind < LINE.rail) continue;
      const half = l.width / 2;
      for (let i = 0; i + 3 < l.pts.length; i += 2) {
        const [ax, az, bx, bz] = [l.pts[i], l.pts[i + 1], l.pts[i + 2], l.pts[i + 3]];
        if (Math.max(ax, bx) < x0 - 8 || Math.min(ax, bx) > x1 + 8 || Math.max(az, bz) < z0 - 8 || Math.min(az, bz) > z1 + 8) continue;
        streets.push({ ax, az, bx, bz, half: Math.max(half, l.kind <= LINE.tram ? 1.8 : 0.5), lane: l.kind === LINE.service });
      }
    }
    const trees: Array<[number, number]> = [];
    for (let i = 0; i < tile.trees.length; i += 2) {
      const [x, z] = [tile.trees[i], tile.trees[i + 1]];
      if (x > x0 - 1 && x < x1 + 1 && z > z0 - 1 && z < z1 + 1) trees.push([x, z]);
    }
    const fits = ([x, z, yaw]: Spot): boolean => {
      if (!inRing(x, z, ring)) return false;
      const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
      for (const [a, b] of BODY) {
        const [px, pz] = [x + a * c + b * s, z - a * s + b * c];
        if (Math.abs(px) >= HALF || Math.abs(pz) >= HALF || !inRing(px, pz, ring) || !free(px, pz)) return false;
        if (tile.taken?.some((r) => inRing(px, pz, r))) return false;
        for (let k = 1; k < area.rings.length; k++) if (inRing(px, pz, area.rings[k])) return false;
        for (const r of streets) if (toSegment(px, pz, r) < r.half + 0.1) return false;
        for (const [tx, tz] of trees) if (Math.hypot(tx - px, tz - pz) < 1.2) return false;
      }
      return true;
    };

    const taken: Spot[] = [];
    /** Two of different rows must not stand in each other */
    const add = (spot: Spot, list: Spot[]): void => {
      for (const o of list) {
        const [dx, dz] = [spot[0] - o[0], spot[1] - o[1]];
        if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
        const across = Math.abs(Math.sin(spot[2] - o[2])) > 0.2;
        const [s, c] = [Math.sin(o[2]), Math.cos(o[2])];
        if (Math.abs(dx * c - dz * s) < (across ? 3.6 : BAY - 0.1) && Math.abs(dx * s + dz * c) < (across ? 3.6 : DEPTH - 0.2)) return;
      }
      if (fits(spot)) list.push(spot);
    };
    for (const r of streets) {
      if (!r.lane) continue;
      const len = Math.hypot(r.bx - r.ax, r.bz - r.az);
      const [ux, uz] = [(r.bx - r.ax) / (len || 1), (r.bz - r.az) / (len || 1)];
      const off = r.half + 0.3 + DEPTH / 2;
      for (const side of [-1, 1]) for (let d = BAY / 2; d < len; d += BAY) {
        add([r.ax + ux * d - uz * off * side, r.az + uz * d + ux * off * side, Math.atan2(-uz * side, ux * side)], taken);
      }
    }
    // Lanes that leave most of it empty are only the way in
    if (taken.length * 60 < size) {
      let long = 0;
      let turn = 0;
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const d = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]);
        if (d > long) { long = d; turn = Math.atan2(ring[j] - ring[i], ring[j + 1] - ring[i + 1]); }
      }
      // u runs along that side, v across it
      const [ux, uz] = [Math.sin(turn), Math.cos(turn)];
      let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < ring.length; i += 2) {
        const [u, v] = [ring[i] * ux + ring[i + 1] * uz, ring[i] * uz - ring[i + 1] * ux];
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
      }
      const rows = (first: number[], step: number, bay: number, across: boolean, start: number): Spot[] => {
        const list = taken.slice();
        for (let base = v0 + start; base < v1; base += step) for (const [k, f] of first.entries()) for (let u = u0 + bay / 2 + 0.2; u < u1; u += bay) {
          const v = base + f;
          add([u * ux + v * uz, u * uz - v * ux, across ? turn + (k ? -Math.PI / 2 : Math.PI / 2) : turn], list);
        }
        return list;
      };
      const pair = [DEPTH / 2 + 0.1, DEPTH * 1.5 + AISLE + 0.1];
      const across = [0, -DEPTH - AISLE, -DEPTH - 0.1].map((s) => rows(pair, 2 * DEPTH + AISLE, BAY, true, s));
      const strip = rows([1.2], 2.2 + AISLE, 5.8, false, 0);
      const best = [...across, strip].reduce((a, b) => (b.length > a.length ? b : a));
      if (best.length > taken.length) taken.splice(0, taken.length, ...best);
    }

    const full = taken.length > LARGE ? FULL_LARGE : FULL;
    taken.forEach((spot, n) => park(spot, full, lot, n, NaN));
  }
  // The floors of the shopping centres (landmarks/carParks.ts); last, so that the others keep their numbers
  const bays = tile.bays ?? [];
  for (let i = 0; i < bays.length; i += 4) park([bays[i], bays[i + 1], bays[i + 2]], FULL_FLOOR, 1000, i / 4, bays[i + 3]);
  return Float32Array.from(out);
}
