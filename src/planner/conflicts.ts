import { useSyncExternalStore } from 'react';
import { CATALOG, isWallKind, type SceneObject } from '../types';
import type { LiftOccupancy } from '../utils/liftOccupancy';
import { resolveTrailer } from '../utils/trailer';
import { worldToHalina } from '../utils/halina';
import { bodiesOf, clearOf, gapBetween, inHalina, inHall, overlap, WALL_PARTS, type Body, type Gap, type Point, type Rect } from './shapes';

const KEY = 'planer_hali_conflicts';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

let shown = load();
const listeners = new Set<() => void>();
export function toggleConflicts(): void {
  shown = !shown;
  try {
    localStorage.setItem(KEY, shown ? '1' : '0');
  } catch { /* until the page is closed */ }
  listeners.forEach((l) => l());
}
export const useConflictsShown = (): boolean =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, () => shown);

/** Things may go into each other this much (m): sizes are rounded, bumpers and handles are not boxes */
const TOUCH = 0.03;
/** Narrower than this (m) they stand side by side on purpose */
const SIDE_BY_SIDE = 0.08;
/** A person needs this much to pass (m) */
const PASS = 0.8;
/** Room to stand in at both ends of a way (m, radius) */
const STAND = 0.25;
/** A way leads round what is lower or higher than this (m) */
const STEP_OVER = 0.3;
const HEAD = 1.9;

export interface Collision {
  a: Body;
  /** null: a wall */
  b: Body | null;
}

export interface Conflicts {
  collisions: readonly Collision[];
  passages: readonly Gap[];
}

const isCar = (b: Body): boolean => b.obj !== null && CATALOG[b.obj.kind].category === 'car';
const is = (b: Body, kind: SceneObject['kind']): boolean => b.obj?.kind === kind;

const touching = (a: readonly Rect[], b: readonly Rect[]): boolean => a.some((p) => b.some((q) => overlap(p, q) > TOUCH));

/** The biggest distance from the middle to a corner */
const reach = (b: Body): number => Math.hypot(b.outline[0][0] - b.outline[2][0], b.outline[0][1] - b.outline[2][1]) / 2;
const middle = (r: Rect): Point => [(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2];

const boxOf = (r: Rect): [number, number, number, number] => {
  const [xs, zs] = [r.map((p) => p[0]), r.map((p) => p[1])];
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
};
const WALL_BOXES = WALL_PARTS.map((w) => boxOf(w.rect));
/** Quick test before the exact one: a thing is moved many times a second */
const mayMeet = ([x, z]: Point, within: number, [x0, x1, z0, z1]: readonly number[]): boolean =>
  x > x0 - within && x < x1 + within && z > z0 - within && z < z1 + within;

function find(objects: SceneObject[], liftCars: LiftOccupancy): Conflicts {
  const bodies = bodiesOf(objects, liftCars);
  const at = bodies.map((b) => middle(b.outline));
  const size = bodies.map(reach);
  const hitch = resolveTrailer(objects)?.hitch;
  const collisions: Collision[] = [];
  const gaps: Gap[] = [];

  /** One belongs in, under or behind the other */
  const together = (a: Body, b: Body): boolean =>
    liftCars.get(a.id) === b.id || liftCars.get(b.id) === a.id
    || (!a.obj && b.id === hitch) || (!b.obj && a.id === hitch)
    // The crane reaches over the engine, its legs go under the car
    || (is(a, 'engine_crane') && (isCar(b) || is(b, 'engine_stand'))) || (is(b, 'engine_crane') && (isCar(a) || is(a, 'engine_stand')))
    || (is(a, 'armchair') && is(b, 'office_desk')) || (is(b, 'armchair') && is(a, 'office_desk'));

  const inTheWay = (b: Body): boolean => b.top > STEP_OVER && b.bottom < HEAD && !is(b, 'corner_led_lamp');
  const indoors = bodies.map((_, i) => inHall(at[i]) || inHalina(worldToHalina(...at[i])));
  const narrow = (a: readonly Rect[], b: readonly Rect[]): void => {
    let best: Gap | null = null;
    for (const p of a) {
      for (const q of b) {
        if (overlap(p, q) < -PASS) continue;
        const gap = gapBetween(p, q);
        if (!best || gap.width < best.width) best = gap;
      }
    }
    if (best && best.width > SIDE_BY_SIDE && best.width < PASS - 0.005) gaps.push(best);
  };

  bodies.forEach((a, i) => {
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      const apart = Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) - size[i] - size[j];
      if (apart > PASS || together(a, b)) continue;
      const level = a.bottom < b.top - TOUCH && b.bottom < a.top - TOUCH;
      if (level && touching(a.parts, b.parts)) collisions.push({ a, b });
      else if (indoors[i] && indoors[j] && inTheWay(a) && inTheWay(b) && !touching(a.parts, b.parts)) narrow(a.parts, b.parts);
    }
    // What hangs on a wall has its back in it
    if (a.obj && isWallKind(a.obj.kind)) return;
    const walls = WALL_PARTS.filter((w, k) => mayMeet(at[i], size[i] + PASS, WALL_BOXES[k]) && overlap(a.outline, w.rect) > -PASS);
    if (walls.some((w) => a.top > w.bottom + TOUCH && touching(a.parts, [w.rect]))) collisions.push({ a, b: null });
    else if (indoors[i] && inTheWay(a)) for (const w of walls) if (w.bottom === 0) narrow(a.parts, [w.rect]);
  });

  const solid = [...bodies.filter(inTheWay).flatMap((b) => b.parts), ...WALL_PARTS.filter((w) => w.bottom === 0).map((w) => w.rect)];
  const boxes = solid.map(boxOf);
  const passages: Gap[] = [];
  for (const g of gaps.sort((p, q) => p.width - q.width)) {
    const m: Point = [(g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2];
    const near = solid.filter((_, k) => mayMeet(m, g.half + 1, boxes[k]));
    // Something else stands in it, or a narrower place is right beside
    if (near.some((r) => !clearOf(m, 0.01, r)) || passages.some((p) => Math.hypot(p.a[0] + p.b[0] - 2 * m[0], p.a[1] + p.b[1] - 2 * m[1]) < 0.8)) continue;
    // A way has two ends; a nook in a corner does not count
    const [ax, az] = [(g.b[1] - g.a[1]) / g.width, (g.a[0] - g.b[0]) / g.width];
    const out = g.half + STAND + 0.1;
    if ([-out, out].every((d) => near.every((r) => clearOf([m[0] + ax * d, m[1] + az * d], STAND, r)))) passages.push(g);
  }
  return { collisions, passages };
}

let last: { objects: SceneObject[]; liftCars: LiftOccupancy; found: Conflicts } | null = null;

/** The scene and the list ask for the same layout, so the last answer is kept */
export function findConflicts(objects: SceneObject[], liftCars: LiftOccupancy): Conflicts {
  if (last?.objects !== objects || last.liftCars !== liftCars) last = { objects, liftCars, found: find(objects, liftCars) };
  return last.found;
}
