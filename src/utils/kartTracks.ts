/**
 * Every kart track of its own (the one at Tor Poznań belongs to that circuit: poznanTrack.ts), each where it really is.
 *
 * Bielany is 1:1 from OpenStreetMap (way 1018366482, © OpenStreetMap contributors; closed down in 2026). Of the indoor
 * ones the map knows the building only: their lines are made up to fill it, no plan of the real ones is public.
 * No three.js: the tile worker reads the rooms from here (city/landmarks/kartHalls.ts).
 */
import { levelAt } from '../city/level.ts';
import {
  GOKART, GOKART_BARRIERS, GOKART_CENTER, GOKART_PARKING, isAtGokart, KartLine, kartTyres, makeRoad, type KartProjection, type KartRoad,
} from './kartLine.ts';
import { makeBarrierSet, pushOutOfBarriers, resolveSegmentBarriers, type BarrierCar, type BarrierSet, type SegmentBarrier } from './segmentBarriers.ts';

export type KartSiteId = 'gokart' | 'lemans' | 'top1' | 'pitlane' | 'buforowa' | 'bielany';
type P2 = readonly [number, number];
interface Spot { x: number; z: number; rotY: number }

export interface KartSite {
  id: KartSiteId;
  name: string;
  road: KartRoad;
  /** Start line, metres along the lap */
  start: number;
  /** Where karts wait */
  parking: readonly Spot[];
  /** Where the GPS leads a car: in front of the gate */
  gate: { x: number; z: number };
  center: P2;
  /** Height of its ground above the yard of the hall (m) */
  y: number;
  /** In a building: a floor all around the track, light at any hour */
  indoor: boolean;
  barriers: () => readonly SegmentBarrier[];
  /** On its ground, and on its level */
  isAt: (x: number, z: number) => boolean;
}

/** Own axes of a place: `u` along (ux, uz), `v` to the left of that as seen on the map */
interface Frame { x: number; z: number; ux: number; uz: number }
const toWorld = ({ x, z, ux, uz }: Frame, [u, v]: P2): [number, number] => [x + ux * u + uz * v, z + uz * u - ux * v];
/** Heading (rotY) of a direction given in own axes */
const heading = ({ ux, uz }: Frame, [u, v]: P2): number => Math.atan2(ux * u + uz * v, uz * u - ux * v);

/** A closed line round the given corners, with a point at least every 3 m */
function rounded(corners: readonly P2[], radius: number): [number, number][] {
  const n = corners.length;
  const out: [number, number][] = [];
  const add = (x: number, y: number) => {
    const last = out[out.length - 1];
    const d = last ? Math.hypot(x - last[0], y - last[1]) : 0;
    const m = Math.ceil(d / 3);
    for (let k = 1; k < m; k++) out.push([last[0] + ((x - last[0]) * k) / m, last[1] + ((y - last[1]) * k) / m]);
    if (!last || d > 0.2) out.push([x, y]);
  };
  for (let i = 0; i < n; i++) {
    const [p, a, b] = [corners[(i + n - 1) % n], corners[i], corners[(i + 1) % n]];
    const [l0, l1] = [Math.hypot(a[0] - p[0], a[1] - p[1]), Math.hypot(b[0] - a[0], b[1] - a[1])];
    // All corners are right angles: the arc starts and ends a radius away
    const r = Math.min(radius, l0 / 2, l1 / 2);
    const [ix, iy, ox, oy] = [(a[0] - p[0]) / l0, (a[1] - p[1]) / l0, (b[0] - a[0]) / l1, (b[1] - a[1]) / l1];
    for (let k = 0; k <= 5; k++) {
      const t = (k / 5) * (Math.PI / 2);
      const [s, c] = [r * (1 - Math.sin(t)), r * (1 - Math.cos(t))];
      add(a[0] - ix * s + ox * c, a[1] - iy * s + oy * c);
    }
  }
  const [f, l] = [out[0], out[out.length - 1]];
  add(f[0], f[1]);
  if (Math.hypot(out[out.length - 1][0] - f[0], out[out.length - 1][1] - f[1]) < 0.3 || l === f) out.pop();
  return out;
}

const pts = (text: string): P2[] => text.trim().split(/\s+/).map((t) => t.split(',').map(Number) as [number, number]);
function inRing(x: number, z: number, r: readonly P2[]): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (r[i][1] > z !== r[j][1] > z && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) hit = !hit;
  }
  return hit;
}

interface Spec {
  id: KartSiteId; name: string; frame: Frame; y: number;
  /** Corners of the lap and how round they are; or its mapped points in world coordinates */
  lap: { corners: string; radius: number } | { world: string };
  half: number;
  /** Tyre walls: this far from the centreline */
  off: number;
  start: P2;
  room: string;
  /** Karts stand here ... */
  karts: string;
  /** ... facing the way in: from, to, half of its width */
  way: [P2, P2, number];
  /** Middle of the gate in the wall */
  gate: P2;
  /** The way in outside of it: where cars are led */
  door: P2;
  /** Clear height of the room */
  ceil?: number;
  /** Below this height one is in it, above on the street over it */
  below?: number;
}

export interface KartRoom { ring: number[]; y: number; ceil: number; gate: P2; pillars: P2[]; lamps: P2[] }

const rooms: Partial<Record<KartSiteId, () => KartRoom>> = {};
/** The room of an indoor track, for the model and the walls of the building */
export const kartRoom = (id: KartSiteId): KartRoom => rooms[id]!();

function build(s: Spec): KartSite {
  const at = (p: P2) => toWorld(s.frame, p);
  const line = new KartLine('world' in s.lap ? pts(s.lap.world) : rounded(pts(s.lap.corners), s.lap.radius).map(at), true, 1);
  const road = makeRoad(line, s.half, 0.45, 12);
  const ring = pts(s.room).map(at);
  const proj: KartProjection = { s: 0, d: 0, i: -1 };
  const [from, to] = [at(s.way[0]), at(s.way[1])];
  const [wx, wz] = [to[0] - from[0], to[1] - from[1]];
  const offWay = (x: number, z: number): number => {
    const t = Math.max(0, Math.min(1, ((x - from[0]) * wx + (z - from[1]) * wz) / (wx * wx + wz * wz)));
    return Math.hypot(x - from[0] - wx * t, z - from[1] - wz * t);
  };
  let tyres: readonly SegmentBarrier[] | undefined;
  const x0 = Math.min(...ring.map((p) => p[0])), x1 = Math.max(...ring.map((p) => p[0]));
  const z0 = Math.min(...ring.map((p) => p[1])), z1 = Math.max(...ring.map((p) => p[1]));
  const [sx, sz] = at(s.start);
  const [gx, gz] = at(s.door);
  const { ceil } = s;
  if (ceil) rooms[s.id] = () => {
    const all = pts(s.room);
    const [umax, vmax] = [Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))];
    const pillars: P2[] = [];
    const lamps: P2[] = [];
    for (let u = 4.5; u < umax; u += 9) for (let v = 4.5; v < vmax; v += 9) {
      if (inRing(u, v, all)) lamps.push(at([u, v]));
      // One pillar per field, where it is furthest from the lanes: among the tyres, never in the open
      let best: P2 | null = null;
      let most = s.half + 0.75;
      for (let i = -4; i <= 4; i += 2) for (let j = -4; j <= 4; j += 2) {
        const p: P2 = [u + i, v + j];
        const [x, z] = at(p);
        const d = Math.abs(line.project(x, z, proj).d);
        if (d > most && d < s.off + 1.2 && inRing(p[0], p[1], all) && offWay(x, z) > s.way[2] + 1) { best = [x, z]; most = d; }
      }
      if (best && pillars.every((p) => Math.hypot(p[0] - best[0], p[1] - best[1]) > 5)) pillars.push(best);
    }
    return { ring: ring.flat(), y: s.y, ceil, gate: at(s.gate), pillars, lamps };
  };
  return {
    id: s.id, name: s.name, road, y: s.y, indoor: ceil !== undefined,
    start: line.project(sx, sz, proj).s,
    parking: pts(s.karts).map((p) => { const [x, z] = at(p); return { x, z, rotY: heading(s.frame, [s.way[1][0] - s.way[0][0], s.way[1][1] - s.way[0][1]]) }; }),
    gate: { x: gx, z: gz },
    center: [(x0 + x1) / 2, (z0 + z1) / 2],
    barriers: () => (tyres ??= kartTyres(line, s.off, 0.45, 1, (x, z) => offWay(x, z) > s.way[2])),
    isAt: (x, z) => x > x0 && x < x1 && z > z0 && z < z1 && inRing(x, z, ring) && !(s.below !== undefined && levelAt(x, z) > s.below),
  };
}

const unit = (x0: number, z0: number, x1: number, z1: number): Frame => { const l = Math.hypot(x1 - x0, z1 - z0); return { x: x0, z: z0, ux: (x1 - x0) / l, uz: (z1 - z0) / l }; };
const WORLD: Frame = { x: 0, z: 0, ux: 1, uz: 0 };
/** Own axes of a place in world coordinates: v runs towards -z */
const w = (x: number, z: number): P2 => [x, -z];

/** Le Mans: ground floor of the multi-storey car park beside the stadium (relation 9324924), without its eastern tip */
const LEMANS_FRAME = unit(-12219.1, 9495.5, -12073.9, 9552.2);
/** Top1 Karting has a hall of its own in Rakietowa (way 1172858393). The real one has a second level and a loop outdoors */
const TOP1_FRAME = unit(-7082.5, 10152, -7002, 10158.3);
/** Pitlane: level -2 of the Wroclavia shopping centre, reached by a ramp from Sucha */
const PITLANE_FRAME: Frame = { x: -7345, z: 2894, ux: 1, uz: 0 };
/** Wrocław Racing Center, Buforowa 2: which of the halls there is not on the map; this is the largest one (way 100836810) */
const BUFOROWA_FRAME = unit(-4443.8, 1126.4, -4449, 1040);

export const KART_SITES: readonly KartSite[] = [
  {
    id: 'gokart', name: 'GoKart Poznań', road: GOKART, start: 3, parking: GOKART_PARKING, center: GOKART_CENTER, y: 0, indoor: false,
    gate: { x: GOKART_CENTER[0], z: GOKART_CENTER[1] }, barriers: () => GOKART_BARRIERS, isAt: isAtGokart,
  },
  build({
    id: 'lemans', name: 'Le Mans, Tarczyński Arena', frame: LEMANS_FRAME, y: -13.8, half: 2.8, off: 3.4, ceil: 3.1,
    lap: {
      radius: 3.9,
      corners: `4.4,158 12.2,158 12.2,118 27.8,118 27.8,110.2 12.2,110.2 12.2,102.4 27.8,102.4 27.8,79 56,79 56,71.2 20,71.2 20,94.6 12.2,94.6
        12.2,63.4 69.5,63.4 69.5,55.6 20,55.6 20,47.8 86.5,47.8 86.5,40 40,40 40,32.2 107.6,32.2 107.6,4.4 99.8,4.4 99.8,24.4 92,24.4 92,4.4
        84.2,4.4 84.2,24.4 32.2,24.4 32.2,40 14,40 14,16.6 76.4,16.6 76.4,8.8 4.4,8.8`,
    },
    start: [4.4, 90], room: '0.5,0.5 111.6,0.5 111.6,36.8 97,44.8 81.4,57 60,80.4 40.2,110.4 25.3,139.5 15.8,163.3 0.5,192',
    karts: '37,90.2 37,93.8', way: [[35, 92], [27.8, 92], 3.6], gate: [49.4, 96.4], door: [57, 101.4],
  }),
  build({
    id: 'top1', name: 'Top1 Karting', frame: TOP1_FRAME, y: -8.23, half: 2.2, off: 2.75, ceil: 5.6,
    lap: {
      radius: 3.2,
      corners: `3.8,37 77,37 77,3.8 70.6,3.8 70.6,30.6 64.4,30.6 64.4,3.8 43,3.8 43,10.4 58,10.4 58,17 36,17 36,23.8 58,23.8 58,30.6
        10.2,30.6 10.2,24 29.6,24 29.6,17.2 10.2,17.2 10.2,3.8 3.8,3.8`,
    },
    start: [40, 37], room: '0.4,0.4 80.3,0.4 80.3,40.5 0.4,40.5',
    karts: '20,5.4 20,8.8', way: [[18, 7.1], [10.2, 7.1], 3.3], gate: [27.6, 0.4], door: [27.6, -9],
  }),
  build({
    id: 'pitlane', name: 'Pitlane, Wroclavia', frame: PITLANE_FRAME, y: -15.6, half: 2.2, off: 2.75, ceil: 3.1, below: -12.4,
    lap: {
      radius: 3.2,
      corners: `3.8,42 91,42 91,3.8 84.6,3.8 84.6,35.6 50,35.6 50,29.2 78.2,29.2 78.2,16.4 56.4,16.4 56.4,22.8 43.6,22.8 43.6,35.6 37.2,35.6
        37.2,10.2 50,10.2 50,3.8 24.4,3.8 24.4,29.2 30.8,29.2 30.8,35.6 10.2,35.6 10.2,29.2 18,29.2 18,22.8 10.2,22.8 10.2,16.4 18,16.4 18,3.8 3.8,3.8`,
    },
    start: [50, 42], room: '0,0 95,0 95,46 0,46',
    karts: '61.3,6 64.7,6', way: [[63, 8], [63, 16.4], 3.3], gate: [76.5, 0], door: [69.7, -61],
  }),
  build({
    id: 'buforowa', name: 'Wrocław Racing Center', frame: BUFOROWA_FRAME, y: -6.83, half: 2.3, off: 2.85, ceil: 6,
    lap: {
      radius: 3.3,
      corners: `4,68 84,68 84,4 77.4,4 77.4,61 70.8,61 70.8,30 57,30 57,4 40,4 40,23.5 50.4,23.5 50.4,36.6 64.2,36.6 64.2,61 43.8,61 43.8,54.4
        57.6,54.4 57.6,43.2 37,43.2 37,61 10.6,61 10.6,50 30.4,50 30.4,30 20,30 20,43.4 10.6,43.4 10.6,20 4,20`,
    },
    start: [44, 68], room: '0,0.6 88,0.6 88,71.8 0,71.8',
    karts: '23.3,20 26.7,20', way: [[25, 22], [25, 30], 3.3], gate: [20, 0.6], door: [20, -9],
  }),
  build({
    id: 'bielany', name: 'Le Mans Bielany', frame: WORLD, y: 6.5, half: 1.9, off: 2.35,
    lap: {
      world: `-1472.9,7808.7 -1472.6,7804.6 -1473.9,7796.5 -1476.4,7787.9 -1478.7,7772.7 -1479.7,7754.5 -1480.3,7749.3 -1481,7747.6 -1482,7746.1 -1482.9,7745.3
        -1483.9,7744.8 -1485.2,7744.3 -1486.5,7744 -1490.3,7743.5 -1493.5,7743.3 -1500.3,7743.2 -1503,7743.1 -1504.7,7743.5 -1506.3,7744.2 -1507.1,7745.2 -1507.5,7746.3
        -1507.5,7748.8 -1506.2,7750.4 -1504.1,7751.4 -1501.6,7751.4 -1488.5,7750.6 -1486.2,7750.7 -1485.5,7751.5 -1485.1,7752.8 -1484.9,7755.6 -1483.9,7767.2
        -1483.5,7774.5 -1483.4,7780.5 -1483.5,7782.1 -1483.9,7783.4 -1485.4,7784 -1487,7784.3 -1489.4,7784.5 -1491.7,7784.5 -1495.8,7784.2 -1497.4,7783.9
        -1498.9,7783.2 -1500.4,7782.2 -1501.3,7780 -1501.1,7777.7 -1499.4,7776.5 -1497.2,7776.1 -1493.6,7776.1 -1492,7775.7 -1491.1,7774.7 -1490.7,7773.5 -1490.6,7771.9
        -1490.8,7766.1 -1491,7764.3 -1491.4,7762.4 -1492.7,7760.9 -1493.6,7760.3 -1494.6,7760 -1495.8,7759.6 -1496.9,7759.5 -1501.3,7759.6 -1503.8,7759.9 -1504.8,7760.1
        -1505.6,7760.4 -1506.5,7761 -1507.3,7761.8 -1508,7763.1 -1508.5,7764.5 -1508.8,7767.6 -1508.9,7773.9 -1508.4,7785.2 -1508.1,7787.5 -1507.6,7789.1 -1506.7,7790.2
        -1505.2,7791.2 -1503.3,7791.4 -1498.1,7791.5 -1487.1,7791.5 -1484.7,7792 -1482.4,7793.1 -1481,7794.1 -1480.2,7796 -1479.2,7798.9 -1479.2,7802.3 -1479.1,7804.9
        -1479.6,7806.9 -1480.5,7807.7 -1481.4,7808.2 -1482.9,7808.6 -1484.4,7808.7 -1486.1,7808.7 -1487.8,7808.4 -1489.1,7808 -1490.2,7807.2 -1491.4,7805.3 -1491.8,7803.4
        -1492.2,7800.6 -1492.5,7799.4 -1493.1,7798.5 -1493.7,7797.7 -1495.1,7797.2 -1501,7797.3 -1502.5,7797.3 -1503.8,7797.9 -1504.4,7798.8 -1504.6,7800.1 -1504.3,7802.7
        -1503.7,7806.3 -1503.2,7808.2 -1502.6,7810.1 -1502.2,7811.3 -1501.2,7812.6 -1499.7,7813.2 -1496.3,7813.7 -1491.6,7813.7 -1487.4,7813.5 -1483.9,7813.4 -1481.1,7813.1
        -1477.7,7812 -1475.3,7811.3 -1473.9,7810.3`,
    },
    start: w(-1479.2, 7763), room: '-1512.3,-7739.5 -1459.5,-7739.5 -1459.5,-7817 -1505,-7817 -1512.3,-7802',
    karts: '-1464,-7776.2 -1464,-7779.8', way: [w(-1466, 7778), w(-1477.9, 7778), 3.4], gate: w(-1459.5, 7778), door: w(-1454.5, 7771),
  }),
];

/** The kart track whose ground (x, z) is on, or null. Called for every wheel */
export function kartSiteAt(x: number, z: number): KartSite | null {
  for (let i = 0; i < KART_SITES.length; i++) if (KART_SITES[i].isAt(x, z)) return KART_SITES[i];
  return null;
}

/** A kart in the cellar of Wroclavia without a height (from a link) stands on its floor, not on the ground above it */
export function keepKartsBelow<O extends { kind: string; x: number; z: number; y?: number }>(objects: O[]): O[] {
  const below = KART_SITES.find((s) => s.id === 'pitlane')!;
  return objects.map((o) => (o.kind.startsWith('gokart_') && o.y === undefined && below.isAt(o.x, o.z) ? { ...o, y: below.y - 0.8 } : o));
}

const sets = new Map<KartSiteId, BarrierSet>();
function setOf(s: KartSite): BarrierSet {
  let set = sets.get(s.id);
  if (!set) sets.set(s.id, (set = makeBarrierSet(s.barriers())));
  return set;
}

/** Tyre walls of the kart tracks against a car; false = not there or no contact */
export function resolveKartBarriers(car: BarrierCar, prevX: number, prevZ: number, width: number, length: number): boolean {
  const s = kartSiteAt(car.x, car.z);
  return s !== null && resolveSegmentBarriers(setOf(s), car, prevX, prevZ, width, length);
}

/** ...and against somebody on foot */
export function clampKartWalker(radius: number, out: [number, number]): void {
  const s = kartSiteAt(out[0], out[1]);
  if (s) pushOutOfBarriers(setOf(s), radius, out);
}
