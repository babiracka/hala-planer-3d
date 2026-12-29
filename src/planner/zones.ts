import { CATALOG, isWallKind, LIFT_SPECS, objectSize, type ObjectKind, type SceneObject } from '../types';
import { doorRoom } from '../utils/doorRoom';
import type { LiftOccupancy } from '../utils/liftOccupancy';
import { resolveTrailer } from '../utils/trailer';
import { belongTogether, boxOf, HEAD, mayMeet, middle, STEP_OVER, WALL_BOXES } from './conflicts';
import { bodiesOf, isWithin, turned, WALL_PARTS, type Body, type Point, type Rect } from './shapes';
import { savedSwitch } from './toggle';

/** Off at first: in our hall cars stand right at the benches, so there is always something to report */
export const { toggle: toggleZones, use: useZonesShown } = savedSwitch('planer_hali_zones', false);

/** Free floor in front of (+Z) and behind (-Z) a thing, along its whole width (m). A kind that is not here needs none */
const ROOM: Partial<Record<ObjectKind, { front?: number; back?: number }>> = {
  workbench: { front: 0.9 },
  milling_machine: { front: 0.9 },
  // An open drawer and a person
  tool_cabinet: { front: 0.8 },
  tire_rack: { front: 0.8 },
  parts_rack_bay: { front: 0.8 },
  // Its front is closed by the TV wall
  tire_rack_tv: { back: 0.8 },
  // A hand pallet truck. The other side may stand against a wall
  pallet_rack: { front: 1.5 },
  bhp_lockers: { front: 0.7 },
  office_desk: { front: 0.8 },
  // The stove door
  workshop_heater: { front: 0.8 },
};
/** Beside the columns of a lift (m) */
const LIFT_SIDE = 0.6;

/** A zone is broken when this part of it is taken (what is left of 0.9 m is then too narrow), or this much floor (m²) of a big one */
const TAKEN = 1 / 3;
const TAKEN_AREA = 0.6;
/** Points across a zone in which it is checked */
const GRID = 12;

/** Rectangles that should stay free, in the axes of the object: width, length and middle (m) */
export function zonesOf(obj: SceneObject): Array<readonly [width: number, length: number, x: number, z: number]> {
  const { width, length } = objectSize(obj);
  if (obj.kind === 'ravaglioli_kps32') {
    const w = LIFT_SPECS.COLUMN_WIDTH + LIFT_SIDE;
    return [-1, 1].map((side) => [w, length, side * ((LIFT_SPECS.COLUMN_CLEARANCE + w) / 2), 0] as const);
  }
  if (CATALOG[obj.kind].category === 'car') {
    const door = doorRoom(obj.kind);
    return door ? [-1, 1].map((side) => [door.swing, door.length, side * ((width + door.swing) / 2), door.z] as const) : [];
  }
  const { front, back } = ROOM[obj.kind] ?? {};
  return [
    ...(front ? [[width, front, 0, (length + front) / 2] as const] : []),
    ...(back ? [[width, back, 0, -(length + back) / 2] as const] : []),
  ];
}

export interface Zone {
  owner: Body;
  rect: Rect;
  broken: boolean;
}

/** An object without enough room, and what takes it; null: a wall */
export interface Cramped {
  owner: Body;
  by: ReadonlyArray<Body | null>;
}

export interface Zones {
  zones: readonly Zone[];
  cramped: readonly Cramped[];
}

function find(objects: SceneObject[], liftCars: LiftOccupancy): Zones {
  const bodies = bodiesOf(objects, liftCars);
  const hitch = resolveTrailer(objects)?.hitch;
  // bodiesOf has already left out mats, pipes and notes
  const solid = [
    ...bodies.filter((b) => b.top > STEP_OVER && b.bottom < HEAD && !(b.obj && (b.obj.kind === 'corner_led_lamp' || isWallKind(b.obj.kind))))
      .flatMap((body) => body.parts.map((rect) => ({ body, rect, box: boxOf(rect) }))),
    ...WALL_PARTS.flatMap((w, k) => (w.bottom < HEAD ? [{ body: null, rect: w.rect, box: WALL_BOXES[k] }] : [])),
  ];
  const zones: Zone[] = [];
  const cramped: Cramped[] = [];
  for (const owner of bodies) {
    // Nobody gets into a car that hangs on a lift
    if (!owner.obj || owner.bottom > STEP_OVER) continue;
    const by = new Set<Body | null>();
    for (const [width, length, x, z] of zonesOf(owner.obj)) {
      const rect = turned(owner.obj, width, length, x, z);
      const near = solid.filter(({ body, box }) =>
        body !== owner && mayMeet(middle(rect), Math.hypot(width, length) / 2, box) && !(body && belongTogether(owner, body, liftCars, hitch)));
      const hits = near.map(() => 0);
      let taken = 0;
      if (near.length > 0) {
        const [o, a, , b] = rect;
        for (let i = 0; i < GRID * GRID; i++) {
          const [u, v] = [((i % GRID) + 0.5) / GRID, (Math.floor(i / GRID) + 0.5) / GRID];
          const p: Point = [o[0] + (a[0] - o[0]) * u + (b[0] - o[0]) * v, o[1] + (a[1] - o[1]) * u + (b[1] - o[1]) * v];
          let hit = false;
          near.forEach((s, k) => {
            if (!isWithin(p, s.rect)) return;
            hits[k]++;
            hit = true;
          });
          if (hit) taken++;
        }
      }
      const part = taken / (GRID * GRID);
      const broken = part >= TAKEN || part * width * length >= TAKEN_AREA;
      zones.push({ owner, rect, broken });
      // Not what only touches the edge of it
      if (broken) near.forEach((s, k) => { if (hits[k] >= taken * 0.2) by.add(s.body); });
    }
    if (by.size > 0) cramped.push({ owner, by: [...by] });
  }
  return { zones, cramped };
}

let last: { objects: SceneObject[]; liftCars: LiftOccupancy; found: Zones } | null = null;

/** The scene and the list ask for the same layout, so the last answer is kept */
export function findZones(objects: SceneObject[], liftCars: LiftOccupancy): Zones {
  if (last?.objects !== objects || last.liftCars !== liftCars) last = { objects, liftCars, found: find(objects, liftCars) };
  return last.found;
}
