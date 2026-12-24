import type { MapLine, MapPoint } from '../utils/mapLayers';
import { SITE_GATE_ROAD, SITE_ROAD } from '../utils/smardzowSite';
import { RACE_TRACK_ACCESS } from '../utils/raceTrack';
import { GOKART_ACCESS, POZNAN_KART_POINTS } from '../utils/kartLine';
import { POZNAN_ACCESS, POZNAN_LINE, POZNAN_PIT_LANE, POZNAN_START } from '../utils/poznanTrack';

export interface Position { x: number; z: number }
export const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);

interface Junction extends Position {
  incoming: Junction[];
  remaining: number;
  next?: Junction;
  queued?: boolean;
  /** On a carriageway */
  lane?: boolean;
}

type AddRoad = (points: readonly MapPoint[], step?: number, oneWay?: boolean) => void;

/** Tor Poznań: the lap and the way in, which ends where the streets of the tiles begin */
function addPoznan(road: AddRoad) {
  const { x, z } = POZNAN_START;
  const lap = Array.from(POZNAN_LINE.x, (px, i): MapPoint => [px, POZNAN_LINE.z[i]]);
  const joining = ([px, pz]: MapPoint) => lap.reduce((a, b) => (Math.hypot(b[0] - px, b[1] - pz) < Math.hypot(a[0] - px, a[1] - pz) ? b : a));
  // Through the paddock, past the tower into the pit lane; the wall is in the way of the start line itself
  const pit = POZNAN_PIT_LANE;
  const door: MapPoint = [x + 17, z + 52];
  road([...POZNAN_ACCESS, [x + 45, z + 52], door]);
  road([joining(pit[0]), ...pit.slice(0, 4), door, ...pit.slice(4), joining(pit[pit.length - 1])], 7, true);
  road([...lap, lap[0]]);
  const kart = POZNAN_KART_POINTS;
  road([joining(kart[0]), ...kart, joining(kart[kart.length - 1])], 7, true);
}

/** Built on first use. Share only explicit junctions, never merge crossing roads at bridges. */
export function buildRoads(city: readonly MapLine[], carriageways: ReadonlyArray<readonly MapPoint[]> = []) {
  const nodes: Junction[] = [];
  const junctions = new Map<string, Junction>();
  function node(x: number, z: number) {
    const n: Junction = { x, z, incoming: [], remaining: Infinity };
    nodes.push(n);
    return n;
  }
  function road(points: readonly MapPoint[], step = 7, oneWay = false) {
    let a: Junction | undefined;
    for (const [x, z] of points) {
      const key = x + ',' + z;
      const b = junctions.get(key) ?? node(x, z);
      junctions.set(key, b);
      if (a && a !== b) {
        // Intermediate samples for snapping on long, straight streets.
        const count = Math.ceil(distance(a, b) / step);
        for (let i = count; i > 0; i--) {
          const p: Junction = i === 1 ? b : node(a.x + (x - a.x) / i, a.z + (z - a.z) / i);
          p.incoming.push(a);
          if (!oneWay) a.incoming.push(p);
          a = p;
        }
      }
      a = b;
    }
  }

  road(SITE_GATE_ROAD);
  road(SITE_ROAD);
  road([[-24, 7.25], [-9, 7.25], [12, 7.25]]);
  road([[-9, 7.25], [-9, 46.7], [-9, 99.6], SITE_GATE_ROAD[2]]);
  road([[-9, 46.7], [6, 46.7]]);
  road([...RACE_TRACK_ACCESS, [94, 170.7], [88, 185.4], [79.7, 191.9]]);
  road(GOKART_ACCESS);
  // Reja carries on to the first main road (city tiles 0_0, -1_0).
  road([SITE_ROAD[0], [28, 301], [14, 327], [-23, 376], [-36, 394]]);
  // The other way, towards Siechnice, it goes on as the city's (overview.json)
  road([SITE_ROAD[SITE_ROAD.length - 2], [108, -426]]);
  for (const line of city) if (line.kind === 'road') road(line.pts, 24);

  addPoznan(road);

  function closest(p: Position, reach = 400, fits?: (n: Junction) => boolean) {
    let best = reach ** 2;
    let found: Junction | undefined;
    for (const n of nodes) {
      if (fits && !fits(n)) continue;
      const d = (p.x - n.x) ** 2 + (p.z - n.z) ** 2;
      if (d < best) { found = n; best = d; }
    }
    return found;
  }

  // Their ends join what is there already; a dead end is where one turns round
  const ends = carriageways.map((line) => [line[0], line[line.length - 1]].map(([x, z]) => closest({ x, z }, 100)));
  for (const n of ends.flat()) if (n) junctions.set(n.x + ',' + n.z, n);
  const others = nodes.length;
  carriageways.forEach((line, i) => {
    road(line, 8, true); // close enough together to tell one carriageway from the other
    const [from, to] = ends[i];
    if (from) road([[from.x, from.z], line[0]]);
    if (to) road([line[line.length - 1], [to.x, to.z]]);
    else road([line[line.length - 1], carriageways[(i + 1) % carriageways.length][0]], 24, true);
  });

  const lanes = nodes.slice(others);
  for (const n of lanes) n.lane = true;
  /** Two carriageways can be a lane apart: of those about as near as the nearest, the one that leads there sooner */
  function onRoad(p: Position) {
    let found = closest(p);
    // Only the main streets are known, and some are cut off from the rest: then from the nearest that leads there
    if (found && found.remaining === Infinity) found = closest(p, 400, (n) => n.remaining < Infinity);
    if (!found?.lane) return found;
    const reach = distance(p, found) + 9;
    for (const n of lanes) if (Math.abs(n.x - p.x) < reach && distance(p, n) < reach && n.remaining + 30 < found!.remaining) found = n;
    return found;
  }

  /** The network most of the streets belong to */
  let main: Set<Junction> | undefined;
  function largest(): Set<Junction> {
    const next = new Map<Junction, Junction[]>(nodes.map((n) => [n, [...n.incoming]]));
    for (const n of nodes) for (const p of n.incoming) next.get(p)!.push(n);
    const seen = new Set<Junction>();
    let most = new Set<Junction>();
    for (const start of nodes) {
      if (seen.has(start)) continue;
      const part = new Set([start]);
      for (const n of part) for (const p of next.get(n)!) part.add(p);
      part.forEach((n) => seen.add(n));
      if (part.size > most.size) most = part;
    }
    return most;
  }

  // Propagate costs backwards once per destination. Driving off course then only needs a new snap.
  // `joined`: to the nearest street that one can get to from the rest of the city
  return (goal: Position, joined = false) => {
    const end = closest(goal, 400, joined ? (n) => (main ??= largest()).has(n) : undefined);
    if (!end) return () => [];
    for (const n of nodes) { n.remaining = Infinity; n.next = undefined; }
    end.remaining = 0;
    const queue = [end];
    for (let i = 0; i < queue.length; i++) {
      const n = queue[i];
      n.queued = false;
      for (const prev of n.incoming) {
        const d = n.remaining + distance(n, prev);
        if (d >= prev.remaining) continue;
        prev.remaining = d;
        prev.next = n;
        if (!prev.queued) { queue.push(prev); prev.queued = true; }
      }
    }
    return (from: Position): Position[] => {
      const path: Position[] = [];
      let n = onRoad(from);
      if (!n?.next || distance(from, goal) < 15) return path;
      if (distance(from, n.next) < distance(n, n.next)) n = n.next;
      while (n) { path.push(n); n = n.next; }
      return path;
    };
  };
}
