import { isInArea, type WorldArea } from './bounds';
import { decodeRoad, F_LAST, RoadIndex, roadRails, type MountainRoad } from './mountainRoad';
import { makeBarrierSet, pushOutOfBarriers, resolveSegmentBarriers, type BarrierCar, type BarrierSet, type SegmentBarrier } from '../utils/segmentBarriers';

/**
 * The road of a mountain region (surface, crash barriers, closed ends) for physics and drawing. The tiles around it
 * are ordinary city tiles (cityWorld.ts asks here first). Loaded and let go by `CityTiles`, one region at a time;
 * everything is NaN, -1 or false without it.
 */

/**
 * Where the map ends, a road ends behind a wall of concrete blocks this many sections (3 m each) before the end of its
 * strip: the first of the region at its beginning, the last one at its end. Elsewhere the streets of the tiles go on.
 */
const CLOSED = 8;
/** Half length of that wall (m) */
export const CLOSED_HALF = 7;

export interface MountainRegion {
  area: WorldArea;
  version: string;
  index: RoadIndex;
  /** Sections at which the road is closed */
  ends: readonly [number, number];
  barriers: BarrierSet;
}

let region: MountainRegion | null = null;
let wanted: WorldArea | null = null;

export interface AreaIndex { v: string; rows: Record<string, number[]>; edge: Record<string, number[]> }
export const areaUrl = (dir: string, file: string): string => `${import.meta.env.BASE_URL}city/${dir}${file}`;

async function get(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(`HTTP ${res.status}`);
  return res;
}

export const getMountains = (): MountainRegion | null => region;

export const fetchRoad = async (area: WorldArea, version: string): Promise<MountainRoad> =>
  decodeRoad(await get(areaUrl(area.dir, `road.bin?${version}`)).then((r) => r.arrayBuffer()));

export async function loadMountains(area: WorldArea, version: string): Promise<void> {
  wanted = area;
  const road = await fetchRoad(area, version);
  if (wanted !== area) return;
  const items: SegmentBarrier[] = [];
  for (const { from, pts } of roadRails(road)) {
    for (let i = 1; i < pts.length; i++) items.push({ x0: pts[i - 1][0], z0: pts[i - 1][1], x1: pts[i][0], z1: pts[i][1], r: 0.12, kind: 'rail', i: from + i - 1 });
  }
  const ends = [CLOSED, road.n - 1 - CLOSED] as const;
  for (const i of ends) {
    const [x, z, dx, dz] = [road.xz[i * 2], road.xz[i * 2 + 1], road.dir[i * 2], road.dir[i * 2 + 1]];
    items.push({ x0: x + dz * CLOSED_HALF, z0: z - dx * CLOSED_HALF, x1: x - dz * CLOSED_HALF, z1: z + dx * CLOSED_HALF, r: 0.3, kind: 'wall', i });
  }
  region = { area, version, index: new RoadIndex(road), ends, barriers: makeBarrierSet(items) };
}

export function releaseMountains(area: WorldArea): void {
  if (wanted === area) wanted = null;
  if (region?.area === area) region = null;
}

function nearestSection(xz: Float64Array, x: number, z: number): number {
  let best = 0;
  let d = Infinity;
  for (let i = 0; i < xz.length; i += 2) {
    const q = (xz[i] - x) ** 2 + (xz[i + 1] - z) ** 2;
    if (q < d) { d = q; best = i / 2; }
  }
  return best;
}

/** Height of the road, its verges and ditches (m above the hall), NaN beside them */
export const mountainHeight = (x: number, z: number): number => (region && isInArea(region.area, x, z) ? region.index.heightAt(x, z) : NaN);

/** In the ditch beside a mountain road */
export const mountainDitch = (x: number, z: number): boolean => region !== null && isInArea(region.area, x, z) && region.index.inDitch(x, z);

/** `Surface` of the carriageway, -1 beside it */
export const mountainSurface = (x: number, z: number): number => (region && isInArea(region.area, x, z) ? region.index.surfaceAt(x, z) : -1);

/** Place in the right-hand lane at a section, facing the way the road goes (or against it) */
export function lanePose(section: number, back = false): { x: number; z: number; rotY: number } {
  const { road } = region!.index;
  const i = Math.max(0, Math.min(road.n - 1, section));
  const [dx, dz] = [road.dir[i * 2], road.dir[i * 2 + 1]];
  const d = (back ? -1 : 1) * road.half[i] * 0.5;
  return { x: road.xz[i * 2] - dz * d, z: road.xz[i * 2 + 1] + dx * d, rotY: back ? Math.atan2(-dx, -dz) : Math.atan2(dx, dz) };
}

/**
 * Places at the start of a stage for those who come from the map, one behind the other, so friends who come together do
 * not land in one another. `back`: it goes against the direction of the strip
 */
export function startLane(x: number, z: number, back = false): Array<{ x: number; z: number; rotY: number }> {
  if (!region) return [];
  const { flags } = region.index.road;
  const out = [];
  for (let i = nearestSection(region.index.road.xz, x, z), n = 0; i > region.ends[0] && i < region.ends[1] && n < 40; n++) {
    if (n % 4 === 0) out.push(lanePose(i, back));
    // The road behind may be another one
    if (flags[back ? i : i - 1] & F_LAST) break;
    i += back ? 1 : -1;
  }
  return out;
}

/** The road next to a point, for a car that has to be put back on it; null when it is further than `reach` */
export function nearestMountainRoad(x: number, z: number, reach = Infinity): { x: number; z: number; rotY: number } | null {
  if (!region || !isInArea(region.area, x, z)) return null;
  const { xz } = region.index.road;
  const i = nearestSection(xz, x, z);
  if (Math.hypot(xz[i * 2] - x, xz[i * 2 + 1] - z) > reach) return null;
  return lanePose(Math.max(region.ends[0] + 4, Math.min(region.ends[1] - 4, i)));
}

/** Crash barriers and the closed ends, for a driven car; the way since the last call is swept */
export const resolveMountainBarriers = (car: BarrierCar, prevX: number, prevZ: number, width: number, length: number): boolean =>
  region !== null && resolveSegmentBarriers(region.barriers, car, prevX, prevZ, width, length);

/** The same for somebody on foot */
export function pushOutOfMountainBarriers(radius: number, out: [number, number]): void {
  if (region && isInArea(region.area, out[0], out[1])) pushOutOfBarriers(region.barriers, radius, out);
}
