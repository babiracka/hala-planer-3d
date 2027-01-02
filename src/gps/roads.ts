import { GPS_CITY_JOINTS, GPS_ONEWAY, GPS_POZNAN_GATE, GPS_RING, GPS_STEP } from './gpsFormat';
import { LINE } from '../city/tileFormat';
import type { MapLine, MapPoint } from '../utils/mapLayers';
import { SITE_GATE_ROAD, SITE_ROAD } from '../utils/smardzowSite';
import { krzywaLapLine, RACE_TRACK_ACCESS, RACE_TRACK_ROADS, TOR_KRZYWA_ENTRY_CHUTE } from '../utils/raceTrack';
import { POZNAN_KART_POINTS } from '../utils/kartLine';
import { POZNAN_ACCESS, POZNAN_LINE, POZNAN_PIT_LANE, POZNAN_START } from '../utils/poznanTrack';

export interface Position { x: number; z: number }
export const distance = (a: Position, b: Position) => Math.hypot(a.x - b.x, a.z - b.z);

/** Where one is, and which way and how fast (m/s) one goes there, if that is known */
export interface Traveller extends Position { fx?: number; fz?: number; speed?: number }

export type TurnKind = 'left' | 'right' | 'keep-left' | 'keep-right' | 'back' | 'ring' | 'leave';
export interface Turn {
  kind: TurnKind;
  /** Metres from where the way begins */
  at: number;
  /** Which way out of the roundabout, 1 = the first */
  exit?: number;
}
export interface Way {
  path: Position[];
  /** At the pace of an ordinary drive */
  seconds: number;
  /** The next one, and the one after it */
  turns: Turn[];
}
export const NO_WAY: Way = { path: [], seconds: 0, turns: [] };

/** Pace (m/s) by the kind of a street, with its lights and bends: what makes a main one better than a short cut */
const PACE: Record<number, number> = {
  [LINE.living]: 4, [LINE.residential]: 7, [LINE.tertiary]: 11, [LINE.secondary]: 13, [LINE.primary]: 14.5, [LINE.trunk]: 22, [LINE.motorway]: 30,
};
const YARD = 6;
const ROAD = 13;
const DUAL = 30;

/** What it costs (s) to turn at a junction, to turn round in the road, and to do so where it ends */
const TURN_LEFT = 7;
const TURN_RIGHT = 4;
const TURN_BACK = 45;
const TURN_AT_END = 12;
/** To set off against the way one is going */
const WRONG_WAY = 35;
/** From this speed on (m/s) it is clear which way one is going */
const GOING = 4;
/** How far a street may be (m): out in the fields the rest is a straight line */
const REACH = 1500;
/** Streets this much further off than the nearest may be the one we are on (m) */
const NEARLY = 10;

/** One way along a street, from junction to junction */
interface Edge {
  a: number;
  b: number;
  pts: Position[];
  /** Metres from its start to every point */
  along: number[];
  pace: number;
  ring: boolean;
  /** The other way along the same street */
  back: Edge | null;
  /** Seconds from its start to the goal, and what comes after it; null = the goal is on it */
  left: number;
  next: Edge | null;
  done: boolean;
}
interface Spot { edge: Edge; at: number; d: number; x: number; z: number }

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const lengthOf = (e: Edge): number => e.along[e.along.length - 1];
const timeOf = (e: Edge): number => lengthOf(e) / e.pace;
function pointOn(e: Edge, at: number): Position {
  let i = 1;
  while (i < e.along.length - 1 && e.along[i] < at) i++;
  const t = Math.max(0, Math.min(1, (at - e.along[i - 1]) / (e.along[i] - e.along[i - 1] || 1)));
  const [p, q] = [e.pts[i - 1], e.pts[i]];
  return { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t };
}
/** Turning left makes it grow */
const yaw = (p: Position, q: Position): number => Math.atan2(q.x - p.x, q.z - p.z);
/** Its direction over the last and the first few metres: junctions are drawn with short crooked pieces */
const LOOK = 14;
const yawIn = (e: Edge): number => yaw(pointOn(e, Math.max(0, lengthOf(e) - LOOK)), e.pts[e.pts.length - 1]);
const yawOut = (e: Edge): number => yaw(e.pts[0], pointOn(e, Math.min(lengthOf(e), LOOK)));

/** Smallest `left` first */
class Queue {
  private items: Array<{ e: Edge; key: number }> = [];
  get least(): number { return this.items.length ? this.items[0].key : Infinity; }
  push(e: Edge): void {
    const { items } = this;
    const it = { e, key: e.left };
    let i = items.length;
    while (i) {
      const up = (i - 1) >> 1;
      if (items[up].key <= it.key) break;
      items[i] = items[up];
      i = up;
    }
    items[i] = it;
  }
  pop(): Edge {
    const { items } = this;
    const top = items[0].e;
    const it = items.pop()!;
    const n = items.length;
    if (n) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= n) break;
        if (k + 1 < n && items[k + 1].key < items[k].key) k++;
        if (items[k].key >= it.key) break;
        items[i] = items[k];
        i = k;
      }
      items[i] = it;
    }
    return top;
  }
}

/** Less than this is going on (rad); more than SHARP is a turn, between the two only where another way is straighter */
const BEND = 0.12;
const SHARP = 0.75;
const ROUND = 2.6;
/** Junctions this close are one turn: a dual road is crossed at two (m) */
const SAME_TURN = 32;
/** Turns are looked for this far ahead (m) */
const FORESIGHT = 20_000;

type AddRoad = (points: readonly MapPoint[], speed: number, oneWay?: boolean) => void;

/** Tor Poznań: the lap and the way in, which ends where the streets of the tiles begin */
function addPoznan(road: AddRoad) {
  const { x, z } = POZNAN_START;
  const lap = Array.from(POZNAN_LINE.x, (px, i): MapPoint => [px, POZNAN_LINE.z[i]]);
  const joining = ([px, pz]: MapPoint) => lap.reduce((a, b) => (Math.hypot(b[0] - px, b[1] - pz) < Math.hypot(a[0] - px, a[1] - pz) ? b : a));
  // Through the paddock, past the tower into the pit lane; the wall is in the way of the start line itself
  const pit = POZNAN_PIT_LANE;
  const door: MapPoint = [x + 17, z + 52];
  road([...GPS_POZNAN_GATE, ...POZNAN_ACCESS, [x + 45, z + 52], door], YARD);
  road([joining(pit[0]), ...pit.slice(0, 4), door, ...pit.slice(4), joining(pit[pit.length - 1])], YARD, true);
  road([...lap, lap[0]], YARD);
  const kart = POZNAN_KART_POINTS;
  road([joining(kart[0]), ...kart, joining(kart[kart.length - 1])], YARD, true);
}

/** Tor Krzywa: the way in, the cone lane from the paddock to the roundabout and the lap, and the old airfield road beside */
function addKrzywa(road: AddRoad) {
  const { xCenter: x, zPaddock, zNearRondo } = TOR_KRZYWA_ENTRY_CHUTE;
  const lap = krzywaLapLine();
  const on = lap.reduce((a, b) => (Math.hypot(b[0] - x, b[1] - zNearRondo) < Math.hypot(a[0] - x, a[1] - zNearRondo) ? b : a));
  road([...RACE_TRACK_ACCESS, [x, zPaddock], [x, zNearRondo], on], YARD);
  road([...lap.slice(0, -1), lap[0]], YARD);
  RACE_TRACK_ROADS.forEach((line) => road(line, YARD));
}

/** A file of gpsFormat.ts and the point its coordinates are measured from */
export interface CityStreets { data: ArrayBuffer; origin: Position }

/**
 * Built on first use. Share only explicit junctions, never merge crossing roads at bridges.
 * `streets`: public/gps-city.bin, then `lines` need not have the streets of the city; and gps-poznan.bin.
 */
export function buildRoads(lines: readonly MapLine[], carriageways: ReadonlyArray<readonly MapPoint[]> = [], streets: readonly CityStreets[] = []) {
  const nodes: Position[] = [];
  const into: Edge[][] = [];
  const out: Edge[][] = [];
  /** Not only on side streets of the city */
  const main: boolean[] = [];
  const edges: Edge[] = [];
  const junctions = new Map<string, number>();
  const keyOf = (x: number, z: number) => x + ',' + z;

  function add(x: number, z: number): number {
    nodes.push({ x, z });
    into.push([]);
    out.push([]);
    main.push(false);
    return nodes.length - 1;
  }
  function node(x: number, z: number): number {
    const key = keyOf(x, z);
    let n = junctions.get(key);
    if (n === undefined) junctions.set(key, (n = add(x, z)));
    return n;
  }
  function street(a: number, b: number, inner: readonly Position[], pace: number, oneWay: boolean, ring = false): void {
    const one = (from: number, to: number, pts: Position[]): Edge => {
      const along = [0];
      for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + distance(pts[i - 1], pts[i]));
      const e: Edge = { a: from, b: to, pts, along, pace, ring, back: null, left: Infinity, next: null, done: false };
      out[from].push(e);
      into[to].push(e);
      edges.push(e);
      return e;
    };
    const pts = [nodes[a], ...inner, nodes[b]];
    const there = one(a, b, pts);
    if (oneWay) return;
    there.back = one(b, a, [...pts].reverse());
    there.back.back = there;
  }
  const road: AddRoad = (points, pace, oneWay = false) => {
    let a = -1;
    for (const [x, z] of points) {
      const b = node(x, z);
      main[b] = true;
      if (a >= 0 && a !== b) street(a, b, [], pace, oneWay);
      a = b;
    }
  };

  for (const { data: file, origin } of streets) {
    const data = new Int16Array(file);
    const X = (v: number) => origin.x + v * GPS_STEP;
    const Z = (v: number) => origin.z + v * GPS_STEP;
    const first = nodes.length;
    let i = 1;
    for (let n = data[0]; n > 0; n--, i += 2) {
      const [x, z] = [X(data[i]), Z(data[i + 1])];
      const k = add(x, z);
      if (!junctions.has(keyOf(x, z))) junctions.set(keyOf(x, z), k);
    }
    while (i < data.length) {
      const [a, b, what, count] = data.subarray(i, i + 4);
      i += 4;
      const inner: Position[] = [];
      for (let k = 0; k < count; k++, i += 2) inner.push({ x: X(data[i]), z: Z(data[i + 1]) });
      const flags = what >> 4;
      if ((what & 15) >= LINE.secondary) main[first + a] = main[first + b] = true;
      street(first + a, first + b, inner, PACE[what & 15], !!(flags & GPS_ONEWAY), !!(flags & GPS_RING));
    }
  }

  road(SITE_GATE_ROAD, YARD);
  road(SITE_ROAD, ROAD);
  road([[-24, 7.25], [-9, 7.25], [12, 7.25]], YARD);
  road([[-9, 7.25], [-9, 46.7], [-9, 99.6], SITE_GATE_ROAD[2]], YARD);
  road([[-9, 46.7], [6, 46.7]], YARD);
  addKrzywa(road);
  // Reja carries on to the first main road (city tiles 0_0, -1_0).
  road([SITE_ROAD[0], [28, 301], [14, 327], [-23, 376], GPS_CITY_JOINTS[0]], ROAD);
  // The other way, towards Siechnice, it goes on as the city's
  road([SITE_ROAD[SITE_ROAD.length - 2], [108, -426], GPS_CITY_JOINTS[1]], ROAD);
  for (const line of lines) if (line.kind === 'road') road(line.pts, ROAD);

  addPoznan(road);

  // Their ends join what is there already; a dead end is where one turns round
  const known = nodes.length;
  const joint = ([x, z]: MapPoint): number => {
    let found = -1;
    let best = 100;
    for (let n = 0; n < known; n++) {
      const d = main[n] ? Math.hypot(nodes[n].x - x, nodes[n].z - z) : Infinity;
      if (d < best) { best = d; found = n; }
    }
    return found;
  };
  const ends = carriageways.map((line) => [joint(line[0]), joint(line[line.length - 1])]);
  carriageways.forEach((line, i) => {
    const [from, to] = ends[i];
    const at = line.map(([x, z]) => node(x, z));
    // As one street: nothing joins it on the way
    street(at[0], at[at.length - 1], line.slice(1, -1).map(([x, z]) => ({ x, z })), DUAL, true);
    if (from >= 0 && from !== at[0]) street(from, at[0], [], ROAD, false);
    if (to < 0) road([line[line.length - 1], carriageways[(i + 1) % carriageways.length][0]], ROAD, true);
    else if (to !== at[at.length - 1]) street(at[at.length - 1], to, [], ROAD, false);
  });

  /** Which network a junction belongs to: some streets are cut off from the rest */
  const part = nodes.map((_, n) => n);
  const root = (n: number): number => {
    while (part[n] !== n) n = part[n] = part[part[n]];
    return n;
  };
  for (const e of edges) part[root(e.a)] = root(e.b);

  /** Pieces of streets by the square they are in */
  const CELL = 100;
  const cells = new Map<number, Array<{ edge: Edge; i: number }>>();
  const cell = (cx: number, cz: number) => cx * 10_000 + cz;
  const listed = new Set<Edge>();
  for (const edge of edges) {
    if (edge.back && listed.has(edge.back)) continue;
    listed.add(edge);
    for (let i = 1; i < edge.pts.length; i++) {
      const [p, q] = [edge.pts[i - 1], edge.pts[i]];
      const steps = Math.ceil(distance(p, q) / 40);
      let last = NaN;
      for (let k = 0; k <= steps; k++) {
        const t = steps ? k / steps : 0;
        const c = cell(Math.floor((p.x + (q.x - p.x) * t) / CELL), Math.floor((p.z + (q.z - p.z) * t) / CELL));
        if (c === last) continue;
        last = c;
        const list = cells.get(c);
        if (list) list.push({ edge, i });
        else cells.set(c, [{ edge, i }]);
      }
    }
  }

  /** The nearest point of every street within reach; with `few` only those about as near as the nearest */
  function streetsNear(p: Position, few: boolean): Spot[] {
    const spots = new Map<Edge, Spot>();
    const [cx, cz] = [Math.floor(p.x / CELL), Math.floor(p.z / CELL)];
    let best = REACH;
    // One ring of squares more than it takes: a piece may cut the corner of a square it is not listed in
    for (let r = 0; r <= REACH / CELL + 1 && !(few && (r - 2) * CELL > best + NEARLY); r++) {
      for (let i = -r; i <= r; i++) {
        for (let k = -r; k <= r; k += Math.abs(i) === r ? 1 : 2 * r) {
          for (const { edge, i: n } of cells.get(cell(cx + i, cz + k)) ?? []) {
            const [a, b] = [edge.pts[n - 1], edge.pts[n]];
            const [dx, dz] = [b.x - a.x, b.z - a.z];
            const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
            const [x, z] = [a.x + dx * t, a.z + dz * t];
            const d = Math.hypot(p.x - x, p.z - z);
            if (d > REACH || d >= (spots.get(edge)?.d ?? Infinity)) continue;
            best = Math.min(best, d);
            spots.set(edge, { edge, d, x, z, at: edge.along[n - 1] + (edge.along[n] - edge.along[n - 1]) * t });
          }
          if (!r) break;
        }
      }
    }
    const all = Array.from(spots.values()).sort((a, b) => a.d - b.d);
    return few ? all.filter((s) => s.d <= best + NEARLY) : all;
  }
  const bothWays = (s: Spot): Spot[] => (s.edge.back ? [s, { ...s, edge: s.edge.back, at: lengthOf(s.edge) - s.at }] : [s]);

  const degree = nodes.map((_, n) => new Set([...out[n].map((e) => e.b), ...into[n].map((e) => e.a)]).size);
  function turnCost(from: Edge, to: Edge): number {
    if (to === from.back) return degree[from.b] === 1 ? TURN_AT_END : TURN_BACK;
    if (degree[from.b] < 3 || from.ring || to.ring) return 0;
    const n = from.pts.length;
    const bend = wrap(yaw(to.pts[0], to.pts[1]) - yaw(from.pts[n - 2], from.pts[n - 1]));
    if (Math.abs(bend) < 0.6) return 0;
    return Math.abs(bend) > ROUND ? TURN_BACK : bend > 0 ? TURN_LEFT : TURN_RIGHT;
  }

  /** What is to be said about going from one street into the next, or null. `exit`: the street after the junction */
  function turnAt(path: readonly Edge[], i: number, end: number): Turn['kind'] | null {
    const [from, to] = [path[i], path[end]];
    if (to === path[i].back) return 'back';
    const straight = yawIn(from);
    const bend = wrap(yawOut(to) - straight);
    const others = out[from.b].filter((e) => e !== path[i + 1] && e !== from.back);
    if (end === i + 1 && !others.length) return null;
    // Over both roads of a dual one; a single corner as sharp as that is a hairpin
    if (Math.abs(bend) > ROUND && end > i + 1) return 'back';
    if (Math.abs(bend) > SHARP) return bend > 0 ? 'left' : 'right';
    if (Math.abs(bend) < BEND || end > i + 1) return null;
    const rival = others.map((e) => wrap(yawOut(e) - straight)).find((b) => Math.abs(b) < Math.abs(bend));
    return rival === undefined ? null : bend > rival ? 'keep-left' : 'keep-right';
  }

  /** `path`: streets one after another; `gone`: metres of the first one that are behind us */
  function turnsOf(path: readonly Edge[], gone: number): Turn[] {
    const turns: Turn[] = [];
    let at = -gone;
    for (let i = 0; i < path.length - 1 && turns.length < 2; i++) {
      at += lengthOf(path[i]);
      if (at > FORESIGHT) break;
      const next = path[i + 1];
      if (next.ring) {
        if (path[i].ring) continue;
        let exit = 0;
        let k = i + 1;
        let round = 0;
        for (; k < path.length && path[k].ring; k++) {
          round += lengthOf(path[k]);
          if (out[path[k].b].some((e) => !e.ring)) exit++;
        }
        // The goal is on it: nothing to leave by
        if (k < path.length) turns.push({ kind: 'ring', at, exit });
        at += round;
        i = k - 1;
        continue;
      }
      if (path[i].ring) { turns.push({ kind: 'leave', at }); continue; }
      // The pieces in the middle of a wide junction belong to the turn
      let end = i + 1;
      let inside = 0;
      while (end < path.length - 1 && !path[end + 1].ring && inside + lengthOf(path[end]) < SAME_TURN && path[end] !== path[i].back
        && degree[path[end].b] > 2 && Math.abs(wrap(yawOut(path[end + 1]) - yawIn(path[end]))) > 0.35) inside += lengthOf(path[end++]);
      const kind = turnAt(path, i, end);
      if (kind) turns.push({ kind, at });
      if (kind || end > i + 1) { at += inside; i = end - 1; }
    }
    return turns;
  }

  // Costs are worked out backwards from the goal, as far as anyone has asked: driving off course only needs a new look
  return (goal: Position) => {
    for (const e of edges) { e.left = Infinity; e.next = null; e.done = false; }
    const queue = new Queue();
    const ends = new Map<Edge, Spot>();
    const networks = new Set<number>();
    // The nearest street of every network, so that a yard cut off from the city does not hide the street behind it
    for (const s of streetsNear(goal, false)) {
      const net = root(s.edge.a);
      if (networks.has(net)) continue;
      networks.add(net);
      for (const end of bothWays(s)) {
        ends.set(end.edge, end);
        end.edge.left = end.at / end.edge.pace;
        queue.push(end.edge);
      }
    }
    /** Costs below this are final */
    function settle(limit: number): void {
      while (queue.least < limit) {
        const e = queue.pop();
        if (e.done) continue;
        e.done = true;
        for (const p of into[e.a]) {
          const left = timeOf(p) + turnCost(p, e) + e.left;
          if (p.done || left >= p.left) continue;
          p.left = left;
          p.next = e;
          queue.push(p);
        }
      }
    }
    /** Seconds from a place on a street, and the street after it */
    function onward({ edge, at }: Spot): { left: number; next: Edge | null } {
      const end = ends.get(edge);
      if (end && at <= end.at) return { left: (end.at - at) / edge.pace, next: null };
      let [left, next]: [number, Edge | null] = [Infinity, null];
      for (const e of out[edge.b]) if (e.done && e.left + turnCost(edge, e) < left) { left = e.left + turnCost(edge, e); next = e; }
      return { left: left + (lengthOf(edge) - at) / edge.pace, next };
    }

    return (from: Traveller): Way => {
      if (!networks.size || distance(from, goal) < 15) return NO_WAY;
      const going = (from.speed ?? 0) > GOING && from.fx !== undefined && from.fz !== undefined;
      const best = (spots: Spot[]) => {
        const starts = spots.flatMap(bothWays).map((spot) => {
          const { edge, at } = spot;
          let extra = spot.d ** 2 / 8;
          if (going) {
            const y = yaw(pointOn(edge, Math.min(at, lengthOf(edge) - 1) - 4), pointOn(edge, Math.min(at, lengthOf(edge) - 1) + 4));
            extra += (WRONG_WAY / 2) * (1 - Math.sin(y) * from.fx! - Math.cos(y) * from.fz!);
          }
          return { spot, extra };
        });
        let found: { spot: Spot; next: Edge | null; total: number; left: number } | null = null;
        for (let limit = 60; ; limit *= 1.5) {
          settle(limit);
          for (const { spot, extra } of starts) {
            const { left, next } = onward(spot);
            if (left + extra < (found?.total ?? Infinity)) found = { spot, next, left, total: left + extra };
          }
          // What is not final yet costs more than `limit`
          if ((found && found.total <= limit) || queue.least === Infinity) return found;
        }
      };
      const start = best(streetsNear(from, true)) ?? best(streetsNear(from, false).slice(0, 40));
      if (!start) return NO_WAY;

      const { edge, at } = start.spot;
      const path: Position[] = [{ x: start.spot.x, z: start.spot.z }];
      const way: Edge[] = [edge];
      for (let i = 0; i < edge.pts.length; i++) if (edge.along[i] > at && (start.next || edge.along[i] < ends.get(edge)!.at)) path.push(edge.pts[i]);
      let last = edge;
      for (let e = start.next; e; e = e.next) {
        way.push(e);
        const stop = e.next ? Infinity : ends.get(e)!.at;
        for (let i = 1; i < e.pts.length; i++) if (e.along[i] < stop) path.push(e.pts[i]);
        last = e;
      }
      const end = ends.get(last)!;
      path.push({ x: end.x, z: end.z });
      const turns = turnsOf(way, at);
      if (going) {
        const y = yaw(path[0], path[1]);
        if (Math.sin(y) * from.fx! + Math.cos(y) * from.fz! < -0.6) turns.unshift({ kind: 'back', at: 0 });
      }
      return { path, seconds: start.left, turns };
    };
  };
}
