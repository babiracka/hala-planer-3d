import { isInMountains, SOWIE } from '../city/bounds';
import { lanePose, areaUrl, fetchRoad, getMountains, type AreaIndex } from '../city/mountains';
import type { MountainRoad } from '../city/mountainRoad';
import type { RacePoint, RaceRoute } from '../race/types';
import { requestTripTo } from '../travel/regionTrip';
import { requestTeleport } from '../travel/teleport';
import { buildNotes, nearestOn, stagePath, type Note, type StagePath } from './notes';
import { isJumpTooFar, leadInstead } from '../mode/lineUp';

/** What a stage needs from the road itself, on the side of the game (the referee knows only gates) */
export interface StageRoad { road: MountainRoad; path: StagePath; notes: Note[] }

let fetched: Promise<MountainRoad> | null = null;
let far: MountainRoad | null = null;
/** Also far away from the mountains, to lay out a stage on the map */
export function loadStageRoad(): Promise<MountainRoad> {
  const here = getMountains()?.index.road;
  if (here) return Promise.resolve(here);
  fetched ??= fetch(areaUrl(SOWIE.dir, 'index.json')).then((r) => r.json() as Promise<AreaIndex>)
    .then(({ v }) => fetchRoad(SOWIE, v)).then((r) => (far = r)).catch((e) => { fetched = null; throw e; });
  return fetched;
}

let line: { road: MountainRoad; first: RacePoint; points: RacePoint[] } | null = null;
/** The road between start and finish, for the map; empty until it is loaded */
export function stageLine({ points }: RaceRoute): RacePoint[] {
  const road = getMountains()?.index.road ?? far;
  if (!road) {
    loadStageRoad().catch(() => {});
    return [];
  }
  if (line?.road !== road || line.first !== points[0]) {
    const [a, b] = [nearestOn(road, points[0]).i, nearestOn(road, points[points.length - 1]).i];
    const from = Math.min(a, b);
    // Every fourth section is enough for a map
    line = { road, first: points[0], points: Array.from({ length: Math.floor(Math.abs(b - a) / 4) + 1 }, (_, k) => ({ x: road.xz[(from + k * 4) * 2], z: road.xz[(from + k * 4) * 2 + 1] })) };
  }
  return line.points;
}

let known: { road: MountainRoad; key: string; stage: StageRoad } | null = null;
/** Null until the road is loaded */
export function stageRoadOf(route: RaceRoute): StageRoad | null {
  const road = getMountains()?.index.road;
  if (!road) return null;
  const [a, b] = [route.points[0], route.points[route.points.length - 1]];
  const key = `${a.x},${a.z},${b.x},${b.z}`;
  if (known?.road !== road || known.key !== key) {
    const path = stagePath(road, nearestOn(road, a).i, nearestOn(road, b).i);
    known = { road, key, stage: { road, path, notes: buildNotes(road, path) } };
  }
  return known.stage;
}

/** Sections of the same road that every stage has beyond its lines */
const ROOM = 35;
/** Metres driven from the start line (negative behind it) and from the axis of the road */
export function placeOnStage({ road, path }: StageRoad, p: RacePoint): { way: number; off: number } {
  // Not the whole road: another stretch of it may pass close by. Some way beyond both lines, for the queue
  const { i, d } = nearestOn(road, p, Math.max(0, Math.min(path.from, path.to) - ROOM), Math.min(road.n - 1, Math.max(path.from, path.to) + ROOM));
  const along = (p.x - road.xz[i * 2]) * road.dir[i * 2] + (p.z - road.xz[i * 2 + 1]) * road.dir[i * 2 + 1];
  return { way: path.step * (road.way[i] + along - road.way[path.from]), off: d };
}

/** Both lanes behind the start line, front row first */
function queuePlaces(route: RaceRoute): Array<{ x: number; z: number; rotY: number }> {
  const s = stageRoadOf(route);
  if (!s) return [];
  const { from, step } = s.path;
  return Array.from({ length: 12 }, (_, i) => {
    const section = from - step * (2 + 3 * (i >> 1));
    const lane = lanePose(section, step < 0);
    if (i % 2 === 0) return lane;
    const other = lanePose(section, step > 0);
    return { ...other, rotY: lane.rotY };
  });
}

/** Our car to the start of the stage, from wherever it is. `skip`: places left to others who set off together with us */
export function driveToStart(route: RaceRoute, car: RacePoint, skip = 0): void {
  const [start] = route.points;
  if (isJumpTooFar(car, start)) return leadInstead({ x: start.x, z: start.z, name: 'Start odcinka', radius: 20 });
  const jump = { x: start.x, z: start.z, places: () => { const all = queuePlaces(route); return [...all.slice(skip), ...all.slice(0, skip)]; } };
  if (isInMountains(car.x, car.z)) requestTeleport(jump, 'Na start odcinka…');
  else requestTripTo(SOWIE, jump);
}

/** Back on the road where it was left, for a penalty the referee adds by itself */
export function recover(route: RaceRoute, car: RacePoint): void {
  const s = stageRoadOf(route);
  if (!s) return;
  const { road, path } = s;
  const { i } = nearestOn(road, car, Math.min(path.from, path.to), Math.max(path.from, path.to));
  requestTeleport({
    x: road.xz[i * 2], z: road.xz[i * 2 + 1], places: () => [0, 2, 4].map((k) => lanePose(i - path.step * k, path.step < 0)),
  }, 'Kibice wypychają auto na drogę: +30 s');
}
