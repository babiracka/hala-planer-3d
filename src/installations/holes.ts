import { HALL, type SceneObject } from '../types';
import { getGroundY } from '../utils/geometry';
import { fittingSize, fittingType, isHole, ROUND_HOLE, RECT_HOLE, sanitizeFitting, type Fitting, type FittingPose } from './fitting';
import { runSize, runType, worldPoints } from './run';
import { wallPasses, WALLS, type Wall } from './walls';

/** The wall behind a hole that stands at x, z and faces +Z of its own. `y`: height in the world */
export function wallOf(x: number, z: number, rotationY: number, y: number): { wall: Wall; front: number; back: number } | null {
  const nx = Math.round(Math.sin(rotationY));
  const nz = Math.round(Math.cos(rotationY));
  const axis = nx ? 'x' : 'z';
  if (Math.abs(nx) + Math.abs(nz) !== 1) return null;
  const n = nx || nz;
  // The outer faces that catch fittings lie 5 cm before the drawn ones
  const px = x - nx * 0.08;
  const pz = z - nz * 0.08;
  const wall = WALLS.find((w) => w.axis === axis && px >= w.xMin && px <= w.xMax && pz >= w.zMin && pz <= w.zMax && y > w.low);
  if (!wall) return null;
  const here = axis === 'x' ? x : z;
  const [a, b] = [(wall[`${axis}Min`] - here) * n, (wall[`${axis}Max`] - here) * n];
  return { wall, front: Math.max(a, b), back: Math.min(a, b) };
}

/** Our two long walls touch the neighbours' halls: there is only their wall behind a hole */
export const isAgainstNeighbour = (w: Wall): boolean => w.axis === 'z' && (w.zMin < 0 || w.zMax > HALL.WIDTH);

/** Room around a duct, its collars and a pipe (m) */
const CLEARANCE = 0.03;
/** Cables are drawn thicker than they are */
const THINNEST = 0.02;

type NewHole = Omit<FittingPose, 'duct'> & { fitting: Fitting };

/** Holes a route needs */
function holesFor(obj: SceneObject): NewHole[] {
  if (!obj.run) return [];
  const floor = getGroundY(obj.x, obj.z);
  const size = runSize(obj.run);
  const round = runType(obj.run).shape === 'round';
  const points = worldPoints(obj).map(([x, y, z]): [number, number, number] => [x, y + floor, z]);
  return wallPasses(points).flatMap(({ wall, along, y, slantAlong, slantY }): NewHole[] => {
    const inX = wall.axis === 'x';
    const [min, max] = inX ? [wall.xMin, wall.xMax] : [wall.zMin, wall.zMax];
    const need = (across: number, slant: number) =>
      Math.ceil((Math.max(across, THINNEST) * Math.hypot(1, slant) + (max - min) * slant + CLEARANCE) * 200 - 1e-6) / 200;
    const w = need(size.w, slantAlong);
    const h = need(size.h, slantY);
    // On the side of the hall, where the floor is
    const out = max > (inX ? HALL.LENGTH : HALL.WIDTH) ? -1 : 1;
    const face = Math.round((out > 0 ? max : min) * 100) / 100;
    const a = Math.round(along * 100) / 100;
    const place = inX
      ? { x: face, z: a, rotationY: (out * Math.PI) / 2 }
      : { x: a, z: face, rotationY: out > 0 ? 0 : Math.PI };
    const d = Math.max(w, h);
    const fitting = sanitizeFitting({
      ...(round && d <= 0.5 ? { type: ROUND_HOLE, w: d } : { type: RECT_HOLE, w, h }),
      y: y - getGroundY(place.x, place.z),
    });
    return fitting ? [{ ...place, y: fitting.y, fitting }] : [];
  });
}

/** Holes for a route added to the plan; the same list when it has them all. Those that got too small grow */
export function drillFor(id: string, objects: SceneObject[]): SceneObject[] {
  const run = objects.find((o) => o.id === id);
  let next = objects;
  for (const { fitting, x, z, rotationY } of run ? holesFor(run) : []) {
    const wall = wallOf(x, z, rotationY, fitting.y + getGroundY(x, z))?.wall;
    const { w, h } = fittingSize(fitting);
    const old = next.find((o) => {
      if (!o.fitting || !isHole(o.fitting)) return false;
      const s = fittingSize(o.fitting);
      const y = o.fitting.y + getGroundY(o.x, o.z);
      return wallOf(o.x, o.z, o.rotationY, y)?.wall === wall
        && Math.abs(wall?.axis === 'x' ? o.z - z : o.x - x) < s.w / 2 && Math.abs(y - fitting.y - getGroundY(x, z)) < s.h / 2;
    });
    if (old?.fitting) {
      const s = fittingSize(old.fitting);
      if (s.w >= w - 0.001 && s.h >= h - 0.001) continue;
      next = next.map((o) => (o === old ? { ...o, x, z, rotationY, fitting } : o));
      continue;
    }
    const count = next.filter((o) => o.fitting?.type === fitting.type).length + 1;
    next = [...next, {
      id: `installation-${Date.now()}-${next.length}`, kind: 'installation', label: `${fittingType(fitting).name} #${count}`, x, z, rotationY, fitting,
    }];
  }
  return next;
}
