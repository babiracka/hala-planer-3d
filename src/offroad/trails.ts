/**
 * Off-road trails (trails.json, written by scripts/city/build-trails.ts; © OpenStreetMap contributors). The tile worker
 * treads them into the ground (trailGround.ts), a race along one is an ordinary route of gates, so the referee and the
 * room need to know nothing about them. Used by the worker too: no three.js, no React.
 */
import type { RacePoint, RaceRoute } from '../race/types';
import data from './trails.json';

export interface Trail {
  /** Part of the saved records: never change it */
  id: string;
  name: string;
  place: string;
  /** More than one: a loop */
  laps: number;
  /** Metres, of one lap */
  length: number;
  /** So much of it lies before the start line, and behind the finish */
  run: number;
  climb: number;
  /** Metres from the start, x, z ...; a loop ends where it began */
  line: number[];
  /** Stretches of mud: from, to ... (m) */
  mud: number[];
  /** Middles of the rows of earth waves (m) */
  waves: number[];
  route: RaceRoute;
}

export const TRAIL_HALF = 3;

export const TRAILS: readonly Trail[] = data.map(({ gates, ...t }) => ({
  ...t,
  route: {
    name: t.name, mode: t.laps > 1 ? 'circuit' : 'sprint', laps: t.laps,
    points: Array.from({ length: gates.length / 2 }, (_, i): RacePoint => ({ x: gates[i * 2], z: gates[i * 2 + 1] })),
  },
}));

const ends = (r: RaceRoute): string => [r.mode, r.laps, r.points.length, r.points[0].x, r.points[0].z, r.points[r.points.length - 1].x, r.points[r.points.length - 1].z].join();
const byEnds = new Map(TRAILS.map((t) => [ends(t.route), t]));
/** The trail a race goes along, whoever announced it */
export const trailOf = (route: RaceRoute): Trail | null => byEnds.get(ends(route)) ?? null;

/** Place on a trail and its direction there; `way` in metres from the start */
export function trailAt({ line, length, laps }: Trail, way: number): { x: number; z: number; dx: number; dz: number } {
  const at = laps > 1 ? ((way % length) + length) % length : way;
  let i = 3;
  while (i < line.length - 3 && line[i] < at) i += 3;
  const [a, ax, az, b, bx, bz] = line.slice(i - 3, i + 3);
  const t = (at - a) / (b - a);
  const l = Math.hypot(bx - ax, bz - az) || 1;
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / l, dz: (bz - az) / l };
}

/** Free places behind the start line, two abreast, for a car brought there from the map */
export const trailGrid = (t: Trail): Array<{ x: number; z: number; rotY: number }> => Array.from({ length: 6 }, (_, i) => {
  // The referee wants them within 20 m of the line
  const { x, z, dx, dz } = trailAt(t, t.run - 5 - (i >> 1) * 6.5);
  const side = i % 2 ? 1.6 : -1.6;
  return { x: x - dz * side, z: z + dx * side, rotY: Math.atan2(dx, dz) };
});

export const trailFacts = (t: Trail): string =>
  `${((t.length - 2 * t.run) / 1000).toFixed(1).replace('.', ',')} km${t.laps > 1 ? `, ${t.laps} okr.` : ''}${t.climb >= 40 ? `, ${t.climb} m w górę` : ''}`;

export const trailLine = ({ line }: Trail): RacePoint[] => Array.from({ length: line.length / 3 }, (_, i) => ({ x: line[i * 3 + 1], z: line[i * 3 + 2] }));

/** For the GPS */
export const trailGoal = (t: Trail): { x: number; z: number; name: string; radius: number } => ({ ...t.route.points[0], name: `Start: ${t.name}`, radius: 20 });
