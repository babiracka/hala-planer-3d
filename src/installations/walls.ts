import { HALL } from '../types';
import { HALL_WALL_BOXES } from '../utils/geometry';
import type { RunPoint } from './run';

/** A wall of our hall as it is drawn */
export interface Wall {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  /** Where it begins above the floor (m): the lintels of the partitions hang over the corridor */
  low: number;
  /** Axis it stands across */
  axis: 'x' | 'z';
}

/** The outer walls are drawn thinner than the boxes that stop people (m) */
const OUTER = 0.25;

/** The partitions over the corridor */
export const LINTELS = HALL.PARTITIONS.map((p) => ({ xMin: p.xMin, xMax: p.xMax, zMin: p.gapMin, zMax: p.gapMax, low: HALL.LINTEL_Y_MIN }));

export const WALLS: readonly Wall[] = [
  ...HALL_WALL_BOXES.map((w) => ({
    xMin: Math.max(w.xMin, -OUTER),
    xMax: Math.min(w.xMax, HALL.SHELL_LENGTH + OUTER),
    zMin: Math.max(w.zMin, -OUTER),
    zMax: Math.min(w.zMax, HALL.WIDTH + OUTER),
    low: 0,
  })),
  ...LINTELS,
].map((w) => ({ ...w, axis: w.xMax - w.xMin < w.zMax - w.zMin ? 'x' : 'z' }));

/** The gate, the windows beside it and the doors of the office and the WC: no wall there */
export const OPENINGS = [
  { axis: 'x', at: 0, from: HALL.GATE_Z_MIN, to: HALL.GATE_Z_MAX, low: 0, high: HALL.GATE_HEIGHT },
  { axis: 'x', at: 0, from: 1.5, to: 3.5, low: 1.1, high: 2.5 },
  { axis: 'x', at: 0, from: 11.4, to: 13.2, low: 1.1, high: 2.5 },
  { axis: 'z', at: HALL.OFFICE_Z_MIN, from: HALL.OFFICE_DOOR.xMin, to: HALL.OFFICE_DOOR.xMax, low: 0, high: 2.1 },
  { axis: 'z', at: HALL.WC_Z_MIN, from: HALL.WC_DOOR.xMin, to: HALL.WC_DOOR.xMax, low: 0, high: 2.1 },
];

export const isOpening = (w: Wall, along: number, y: number): boolean =>
  OPENINGS.some((o) => o.axis === w.axis && o.at >= w[`${w.axis}Min`] && o.at <= w[`${w.axis}Max`]
    && along > o.from && along < o.to && y > o.low && y < o.high);

export interface WallPass {
  wall: Wall;
  /** Place on the wall, height as the points have it */
  along: number;
  y: number;
  /** How much the route moves along the wall and up while it goes 1 m through it */
  slantAlong: number;
  slantY: number;
}

/** Where a route goes through walls of the hall: holes to drill. Running along a wall does not count */
export function wallPasses(points: readonly RunPoint[]): WallPass[] {
  const out: WallPass[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    for (const wall of WALLS) {
      const [axis, other] = wall.axis === 'x' ? [0, 2] : [2, 0];
      const at = (wall[`${wall.axis}Min`] + wall[`${wall.axis}Max`]) / 2;
      const through = b[axis] - a[axis];
      // One end counts, or a point in the very middle of a wall would be missed
      if (a[axis] === at || (a[axis] - at) * (b[axis] - at) > 0 || through === 0) continue;
      const t = (at - a[axis]) / through;
      const along = a[other] + (b[other] - a[other]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      const [from, to] = wall.axis === 'x' ? [wall.zMin, wall.zMax] : [wall.xMin, wall.xMax];
      if (along <= from || along >= to || y <= wall.low || y >= HALL.HEIGHT || isOpening(wall, along, y)) continue;
      out.push({ wall, along, y, slantAlong: Math.abs((b[other] - a[other]) / through), slantY: Math.abs((b[1] - a[1]) / through) });
    }
  }
  return out;
}
