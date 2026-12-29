import { CATALOG, HALL, isWallKind, LIFT_SPECS, modelSize, objectSize, shownLabel, type SceneObject } from '../types';
import { OPENINGS, WALLS } from '../installations/walls';
import { HALINA, HALINA_WALL_BOXES_OPEN, halinaToWorld } from '../utils/halina';
import { DECK_Y, resolveTrailer } from '../utils/trailer';
import { TRAILERS } from '../utils/trailerTypes';
import type { LiftOccupancy } from '../utils/liftOccupancy';

/** x, z in the world (m) */
export type Point = readonly [x: number, z: number];
/** Corners of a rectangle on the floor, one after another round it */
export type Rect = readonly Point[];

/** What takes room in the plan: an object, or the trailer of one */
export interface Body {
  /** The object to select */
  id: string;
  label: string;
  /** null: a trailer */
  obj: SceneObject | null;
  outline: Rect;
  /** What is really in the way: a lift is two columns, the corner sofa is not a full rectangle */
  parts: readonly Rect[];
  /** Above the floor (m) */
  bottom: number;
  top: number;
}

export interface WallPart {
  rect: Rect;
  /** Above the floor (m): over a door and over the corridor there is still a wall */
  bottom: number;
}

interface Pose { x: number; z: number; rotationY: number }

/** A rectangle given by its middle and size in the axes of an object */
export function turned(at: Pose, width: number, length: number, mx = 0, mz = 0): Rect {
  const [c, s] = [Math.cos(at.rotationY), Math.sin(at.rotationY)];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]): Point => {
    const [x, z] = [mx + (i * width) / 2, mz + (j * length) / 2];
    return [at.x + x * c + z * s, at.z - x * s + z * c];
  });
}

const box = (b: { xMin: number; xMax: number; zMin: number; zMax: number }): Rect =>
  [[b.xMin, b.zMin], [b.xMax, b.zMin], [b.xMax, b.zMax], [b.xMin, b.zMax]];

/** Our hall and the old one, without the gate and the doors */
export const WALL_PARTS: readonly WallPart[] = [
  ...WALLS.flatMap((w): WallPart[] => {
    const door = OPENINGS.find((o) => w.low === 0 && o.low === 0 && o.axis === w.axis && o.at >= w[`${w.axis}Min`] && o.at <= w[`${w.axis}Max`]);
    if (!door) return [{ rect: box(w), bottom: w.low }];
    const piece = (from: number, to: number) => box(w.axis === 'x' ? { ...w, zMin: from, zMax: to } : { ...w, xMin: from, xMax: to });
    const [from, to] = w.axis === 'x' ? [w.zMin, w.zMax] : [w.xMin, w.xMax];
    return [
      { rect: piece(from, door.from), bottom: 0 },
      { rect: piece(door.from, door.to), bottom: door.high },
      { rect: piece(door.to, to), bottom: 0 },
    ];
  }),
  ...HALINA_WALL_BOXES_OPEN.map((w) => ({
    rect: box(w).map(([x, z]): Point => { const p = halinaToWorld(x, z); return [p.x, p.z]; }),
    bottom: 0,
  })),
];

/** Lower than this (m) one drives and walks over it: a mat */
const FLAT = 0.05;
/** What sticks out of the wall less than this (m) hangs behind things: a poster, a TV */
const THIN = 0.15;

/** As in FurnitureModel: width, length and middle of what is not a full rectangle */
const PARTS: Partial<Record<SceneObject['kind'], ReadonlyArray<readonly [number, number, number, number]>>> = {
  // The long seat, the short one and the table between them
  sofa: [[0.9, 3, -0.55, 0], [2, 0.9, 0, -1.05], [0.68, 1.1, 0.42, 0.42]],
  // The post in the corner; its feet are flat
  corner_led_lamp: [[0.06, 0.06, -0.155, -0.155]],
  // The pot; leaves give way
  potted_plant: [[0.45, 0.45, 0, 0]],
};

function partsOf(obj: SceneObject, outline: Rect): Rect[] {
  const { width, length } = objectSize(obj);
  if (obj.kind === 'ravaglioli_kps32') {
    const side = (LIFT_SPECS.TOTAL_WIDTH - LIFT_SPECS.COLUMN_WIDTH) / 2;
    return [-side, side].map((x) => turned(obj, LIFT_SPECS.COLUMN_WIDTH, 0.36, x));
  }
  const parts = PARTS[obj.kind];
  const [w, l] = [width / CATALOG[obj.kind].width, length / CATALOG[obj.kind].length];
  return parts ? parts.map(([a, b, x, z]) => turned(obj, a * w, b * l, x * w, z * l)) : [outline];
}

/** Everything that can stand in the way of something else */
export function bodiesOf(objects: SceneObject[], liftCars: LiftOccupancy): Body[] {
  const trailer = resolveTrailer(objects);
  const raised = new Map<string, number>();
  for (const o of objects) {
    const car = liftCars.get(o.id);
    if (car) raised.set(car, o.liftHeight ?? 0);
  }
  const out: Body[] = [];
  for (const obj of objects) {
    // The car on the trailer lies within it
    if (obj.kind === 'installation' || obj.kind === 'rent' || obj.id === trailer?.load) continue;
    const { width, length, height } = objectSize(obj);
    const hangs = isWallKind(obj.kind);
    if (height < FLAT || (hangs && length < THIN)) continue;
    const outline = turned(obj, width, length);
    const up = raised.get(obj.id) ?? 0;
    out.push({
      id: obj.id,
      label: shownLabel(obj),
      obj,
      outline,
      parts: partsOf(obj, outline),
      bottom: hangs ? height - modelSize(obj)[2] : up,
      top: height + up,
    });
  }
  if (trailer) {
    const type = TRAILERS[trailer.type];
    const load = objects.find((o) => o.id === trailer.load);
    const outline = turned({ x: trailer.x, z: trailer.z, rotationY: trailer.rotY }, type.w, type.l);
    out.push({
      id: trailer.ownerId, label: type.name, obj: null, outline, parts: [outline], bottom: 0,
      top: DECK_Y + (load ? CATALOG[load.kind].height : 0),
    });
  }
  return out;
}

/** Outlines the measuring tape catches: also what hangs on walls. The side of a mat, a few cm from the wall, would always win with it */
export const outlinesOf = (objects: SceneObject[]): Rect[] =>
  objects.filter((o) => o.kind !== 'installation' && o.kind !== 'rent' && objectSize(o).height >= FLAT).map((o) => {
    const { width, length } = objectSize(o);
    return turned(o, width, length);
  });

/** Inside our hall or the old one (its own axes) */
export const inHall = ([x, z]: Point): boolean => x > 0 && x < HALL.LENGTH && z > 0 && z < HALL.WIDTH;
export const inHalina = ({ x, z }: { x: number; z: number }): boolean => x > HALINA.X_MIN && x < HALINA.X_MAX && z > HALINA.Z_MIN && z < HALINA.Z_MAX;

/** How deep two rectangles go into each other (m); below 0 they are apart, by at least that much */
export function overlap(a: Rect, b: Rect): number {
  let least = Infinity;
  for (const r of [a, b]) {
    for (const i of [0, 1]) {
      const [dx, dz] = [r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]];
      const d = Math.hypot(dx, dz) || 1;
      const along = (p: Point): number => (p[0] * dx + p[1] * dz) / d;
      const [pa, pb] = [a.map(along), b.map(along)];
      least = Math.min(least, Math.max(...pa) - Math.min(...pb), Math.max(...pb) - Math.min(...pa));
      if (least < -1) return least;
    }
  }
  return least;
}

/** The point of a side nearest to `p` */
export function onSide(p: Point, a: Point, b: Point): Point {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return [a[0] + dx * t, a[1] + dz * t];
}

export const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const onRect = (p: Point, r: Rect): Point =>
  r.map((a, i) => onSide(p, a, r[(i + 1) % 4])).reduce((best, q) => (distance(p, q) < distance(p, best) ? q : best));

export interface Gap {
  a: Point;
  b: Point;
  width: number;
  /** Half of the length along which the two face each other (m) */
  half: number;
}

/** The narrowest place between two rectangles that are apart; between parallel sides in the middle of them */
export function gapBetween(a: Rect, b: Rect): Gap {
  const pairs = [...a.map((p) => [p, onRect(p, b)] as const), ...b.map((p) => [onRect(p, a), p] as const)];
  const width = Math.min(...pairs.map(([p, q]) => distance(p, q)));
  const ends = pairs.filter(([p, q]) => distance(p, q) < width + 0.002);
  const middle = (i: 0 | 1): Point => {
    const xs = ends.map((e) => e[i][0]);
    const zs = ends.map((e) => e[i][1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  };
  const at = middle(0);
  return { a: at, b: middle(1), width, half: Math.max(...ends.map((e) => distance(e[0], at))) };
}

/** Is a round thing of this radius clear of the rectangle? */
export const clearOf = (p: Point, radius: number, r: Rect): boolean => !isWithin(p, r) && distance(p, onRect(p, r)) >= radius;

export function isWithin(p: Point, r: Rect): boolean {
  return r.every((a, i) => {
    const b = r[(i + 1) % 4];
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0;
  });
}
