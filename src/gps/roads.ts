import type { MapLine, MapPoint } from '../utils/mapLayers';
import { SITE_GATE_ROAD, SITE_ROAD } from '../utils/smardzowSite';
import { RACE_TRACK_ACCESS } from '../utils/raceTrack';
import { POZNAN_ACCESS, POZNAN_LINE, POZNAN_START } from '../utils/poznanTrack';
import { S67_EXIT_X, S67_LINKS, s67Offset, s67SampleAtX, s67Section } from '../utils/s67';

export interface Position { x: number; z: number }
export const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);

interface Junction extends Position {
  incoming: Junction[];
  remaining: number;
  next?: Junction;
  queued?: boolean;
}

type AddRoad = (points: readonly MapPoint[], step?: number, oneWay?: boolean) => void;

/** The S67 and Tor Poznań where they stand now. Once the circuit moves, drop this function and its one call */
function addPoznanTrip(road: AddRoad) {
  // The median and the closure just beyond the northbound exit prevent U-turns.
  for (const link of S67_LINKS) {
    if (link.name === 'access') continue;
    const north = link.name === 'exit';
    const end = north ? S67_EXIT_X : link.pts[link.pts.length - 1][0];
    const lane: MapPoint[] = [SITE_ROAD[0]];
    const last = s67SampleAtX(end);
    for (let i = 1; i <= last; i++) {
      const { inner, outer } = s67Section(i);
      lane.push(s67Offset(i, (north ? 1 : -1) * (inner + outer) / 2));
    }
    const access = S67_LINKS.find((l) => l.name === 'access')!;
    const ramp = north ? link.pts : [...link.pts].reverse();
    const joinZ = ramp[ramp.length - 1][1];
    const route = [...lane, ...ramp, ...access.pts.filter((p) => p[1] < joinZ).reverse(), POZNAN_ACCESS[POZNAN_ACCESS.length - 1]];
    road(north ? route : route.reverse(), 10, true);
  }
  const { x, z } = POZNAN_START;
  road([[x, z], [x, z + 118], ...POZNAN_ACCESS]);
  const lap = Array.from(POZNAN_LINE.x, (px, i): MapPoint => [px, POZNAN_LINE.z[i]]);
  road([...lap, lap[0]]);
}

/** Built on first use. Share only explicit junctions, never merge crossing roads at bridges. */
export function buildRoads(city: readonly MapLine[]) {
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
  // Reja continues under the expressway to the first main road (city tiles 0_0, -1_0).
  road([SITE_ROAD[0], [28, 301], [14, 327], [-23, 376], [-36, 394]]);
  // The other way, towards Siechnice, it goes on as the city's (overview.json)
  road([SITE_ROAD[SITE_ROAD.length - 2], [108, -426]]);
  for (const line of city) if (line.kind === 'road') road(line.pts, 24);

  addPoznanTrip(road);

  function closest(p: Position) {
    let best = 400 ** 2;
    let found: Junction | undefined;
    for (const n of nodes) {
      const d = (p.x - n.x) ** 2 + (p.z - n.z) ** 2;
      if (d < best) { found = n; best = d; }
    }
    return found;
  }

  // Propagate costs backwards once per destination. Driving off course then only needs a new snap.
  return (goal: Position) => {
    const end = closest(goal);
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
      let n = closest(from);
      if (!n?.next || distance(from, goal) < 15) return path;
      if (distance(from, n.next) < distance(n, n.next)) n = n.next;
      while (n) { path.push(n); n = n.next; }
      return path;
    };
  };
}
