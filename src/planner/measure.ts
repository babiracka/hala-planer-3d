import { useSyncExternalStore } from 'react';
import { cancelDrawing } from '../installations/draw';
import { cancelCarry } from './carry';
import { distance, onSide, WALL_PARTS, type Point, type Rect } from './shapes';

/** The measuring tape of the planner. Nothing here is saved or shared */
interface Measure {
  on: boolean;
  /** The first end, waiting for the second one */
  from: Point | null;
  lines: ReadonlyArray<readonly [Point, Point]>;
}

const OFF: Measure = { on: false, from: null, lines: [] };
let state = OFF;
const listeners = new Set<() => void>();

function set(next: Measure): void {
  if (next === state) return;
  state = next;
  listeners.forEach((l) => l());
}

export const getMeasure = (): Measure => state;
export const useMeasure = (): Measure =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, getMeasure);

export function startMeasuring(): void {
  cancelCarry();
  cancelDrawing();
  set({ ...OFF, on: true });
}
export const stopMeasuring = (): void => set(OFF);
export const clearMeasures = (): void => set({ ...OFF, on: state.on });

export function addEnd(p: Point): void {
  const { from, lines } = state;
  if (!from) set({ ...state, from: p });
  else if (distance(from, p) > 0.005) set({ ...state, from: null, lines: [...lines, [from, p]] });
}

/** Escape: first the line that was begun, then the tool with all the lines */
export const stepBack = (): void => set(state.from ? { ...state, from: null } : OFF);

/** How near a point catches a corner or a side (m) */
const REACH = 0.15;

/** Things stand a few cm from the walls: the wall is caught even when it is this much further (m) */
const WALL_FIRST = 0.06;

type Side = readonly [Point, Point];
export const sidesOf = (outlines: readonly Rect[]): Side[] => outlines.flatMap((r) => r.map((p, i): Side => [p, r[(i + 1) % r.length]]));
const WALL_SIDES = sidesOf(WALL_PARTS.filter((w) => w.bottom === 0).map((w) => w.rect));

/** Where two lines cross; null: they run side by side */
function crossing([a, b]: Side, [c, d]: Side): Point | null {
  const [ux, uz, vx, vz] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const det = ux * vz - uz * vx;
  if (Math.abs(det) < 1e-3 * Math.hypot(ux, uz) * Math.hypot(vx, vz)) return null;
  const t = ((c[0] - a[0]) * vz - (c[1] - a[1]) * vx) / det;
  return [a[0] + ux * t, a[1] + uz * t];
}

/** The nearest of the points within reach */
function nearest(p: Point, walls: ReadonlyArray<Point | null>, things: ReadonlyArray<Point | null>): Point | null {
  let best: Point | null = null;
  let least = Infinity;
  const look = (points: ReadonlyArray<Point | null>, less: number) => {
    for (const q of points) {
      const d = q ? distance(p, q) : Infinity;
      if (d > REACH || d - less >= least) continue;
      best = q;
      least = d - less;
    }
  };
  look(walls, WALL_FIRST);
  look(things, 0);
  return best;
}

/** Where the end of the tape goes: `straight` along X or Z from the first end, `free`: it catches nothing. `sides` are those of the objects */
export function endAt(p: Point, sides: readonly Side[], from: Point | null, straight: boolean, free: boolean): Point {
  if (from && straight) {
    const alongX = Math.abs(p[0] - from[0]) > Math.abs(p[1] - from[1]);
    const at: Point = alongX ? [p[0], from[1]] : [from[0], p[1]];
    if (free) return at;
    const line: Side = [from, alongX ? [from[0] + 1, from[1]] : [from[0], from[1] + 1]];
    const met = (s: Side): Point | null => {
      const q = crossing(line, s);
      // Only where the side really is
      return q && distance(q, onSide(q, ...s)) < 0.01 ? q : null;
    };
    return nearest(at, WALL_SIDES.map(met), sides.map(met)) ?? at;
  }
  if (free) return p;
  const close = (s: Side): boolean => distance(p, onSide(p, ...s)) <= REACH;
  const [walls, things] = [WALL_SIDES.filter(close), sides.filter(close)];
  // The corner of a room is where two walls meet
  const corners = walls.flatMap((s, i) => [...s, ...walls.slice(i + 1).map((o) => crossing(s, o))]);
  const foot = (s: Side): Point => onSide(p, ...s);
  return nearest(p, corners, things.flat()) ?? nearest(p, walls.map(foot), things.map(foot)) ?? p;
}
