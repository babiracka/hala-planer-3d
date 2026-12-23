import { isInMountains, SOWIE } from './bounds';
import { decodeRoad, RoadIndex, roadRails } from './mountainRoad';
import { makeBarrierSet, pushOutOfBarriers, resolveSegmentBarriers, type BarrierCar, type BarrierSet, type SegmentBarrier } from '../utils/segmentBarriers';

/**
 * The mountain region: its road (surface, crash barriers, closed ends) for physics and drawing. The tiles around it
 * are ordinary city tiles (cityWorld.ts asks here first). Everything is NaN, -1 or false until `loadMountains` is done.
 */

/** Start of the rally stage Walim - Rościszów, the junction in Walim (hall coordinates) */
export const STAGE_START = { x: 38842, z: 42577 } as const;
/** The road ends behind a wall of concrete blocks this many sections (3 m each) before the end of its strip */
const CLOSED = 8;
/** Half length of that wall (m) */
export const CLOSED_HALF = 7;

export interface MountainRegion {
  version: string;
  index: RoadIndex;
  /** Sections at which the road is closed */
  ends: readonly [number, number];
  /** Section where the stage starts */
  start: number;
  barriers: BarrierSet;
}

let region: MountainRegion | null = null;
let loading: Promise<MountainRegion> | null = null;

export interface AreaIndex { v: string; rows: Record<string, number[]>; edge: Record<string, number[]> }
export const areaUrl = (dir: string, file: string): string => `${import.meta.env.BASE_URL}city/${dir}${file}`;

async function get(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(`HTTP ${res.status}`);
  return res;
}

export const getMountains = (): MountainRegion | null => region;

/** Safe to call every time; after a failure the next call tries again */
export function loadMountains(): Promise<MountainRegion> {
  return (loading ??= (async () => {
    const { v } = (await get(areaUrl(SOWIE.dir, 'index.json')).then((r) => r.json())) as AreaIndex;
    const road = decodeRoad(await get(areaUrl(SOWIE.dir, `road.bin?${v}`)).then((r) => r.arrayBuffer()));
    const items: SegmentBarrier[] = [];
    for (const { from, pts } of roadRails(road)) {
      for (let i = 1; i < pts.length; i++) items.push({ x0: pts[i - 1][0], z0: pts[i - 1][1], x1: pts[i][0], z1: pts[i][1], r: 0.12, kind: 'rail', i: from + i - 1 });
    }
    const ends = [CLOSED, road.n - 1 - CLOSED] as const;
    for (const i of ends) {
      const [x, z, dx, dz] = [road.xz[i * 2], road.xz[i * 2 + 1], road.dir[i * 2], road.dir[i * 2 + 1]];
      items.push({ x0: x + dz * CLOSED_HALF, z0: z - dx * CLOSED_HALF, x1: x - dz * CLOSED_HALF, z1: z + dx * CLOSED_HALF, r: 0.3, kind: 'wall', i });
    }
    region = { version: v, index: new RoadIndex(road), ends, start: nearestSection(road.xz, STAGE_START.x, STAGE_START.z), barriers: makeBarrierSet(items) };
    return region;
  })().catch((e) => { loading = null; throw e; }));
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
export const mountainHeight = (x: number, z: number): number => (region && isInMountains(x, z) ? region.index.heightAt(x, z) : NaN);

/** `Surface` of the carriageway, -1 beside it */
export const mountainSurface = (x: number, z: number): number => (region && isInMountains(x, z) ? region.index.surfaceAt(x, z) : -1);

/** Place in the right-hand lane at a section, facing the way the road goes (or against it) */
export function lanePose(section: number, back = false): { x: number; z: number; rotY: number } {
  const { road } = region!.index;
  const i = Math.max(0, Math.min(road.n - 1, section));
  const [dx, dz] = [road.dir[i * 2], road.dir[i * 2 + 1]];
  const d = (back ? -1 : 1) * road.half[i] * 0.5;
  return { x: road.xz[i * 2] - dz * d, z: road.xz[i * 2 + 1] + dx * d, rotY: back ? Math.atan2(-dx, -dz) : Math.atan2(dx, dz) };
}

/** The road next to a point, for a car that has to be put back on it */
export function nearestMountainRoad(x: number, z: number): { x: number; z: number; rotY: number } | null {
  if (!region) return null;
  const i = nearestSection(region.index.road.xz, x, z);
  return lanePose(Math.max(region.ends[0] + 4, Math.min(region.ends[1] - 4, i)));
}

/** Crash barriers and the closed ends, for a driven car; the way since the last call is swept */
export const resolveMountainBarriers = (car: BarrierCar, prevX: number, prevZ: number, width: number, length: number): boolean =>
  region !== null && resolveSegmentBarriers(region.barriers, car, prevX, prevZ, width, length);

/** The same for somebody on foot */
export function pushOutOfMountainBarriers(radius: number, out: [number, number]): void {
  if (region && isInMountains(out[0], out[1])) pushOutOfBarriers(region.barriers, radius, out);
}
