import { CATALOG, ObjectKind, SceneObject } from '../types';
import { EXTERIOR_OBSTACLES, HALL_WALL_BOXES, WallBox2D, YARD } from './geometry';

export type TurnDirection = 'left' | 'right';

export interface PathPose {
  /** Progress along path [0..1] */
  t: number;
  /** Car geometric center X */
  x: number;
  /** Car geometric center Z */
  z: number;
  /** Car yaw angle around Y (radians, local +Z = forward) */
  rotationY: number;
  /** 4 world corners in XZ: [FL, FR, RR, RL] */
  corners: Array<[number, number]>;
  /** True if car overlaps any wall at this pose */
  wallCollision: boolean;
  /** True if car overlaps another car at this pose */
  carCollision: boolean;
}

export interface TurningPathResult {
  poses: PathPose[];
  /** Outer swept boundary polyline (for clear outline visualization) */
  outerEdge: Array<[number, number]>;
  /** Inner swept boundary polyline */
  innerEdge: Array<[number, number]>;
  /** Centerline polyline */
  centerLine: Array<[number, number]>;
  /** Turning radius (meters, rear axle center) */
  turnRadius: number;
  /** Whether any point along the trajectory collides with walls or other cars */
  hasWallCollision: boolean;
  hasCarCollision: boolean;
}

/** Realistic minimum turning radius (rear-axle center, meters) per car model */
export const CAR_TURN_RADIUS: Partial<Record<ObjectKind, number>> = {
  mini_cooper_2000: 4.3,
  mazda_mx5_nb: 4.55,
  trabant: 4.7,
  nissan_cube: 4.65,
  bmw_e46_compact: 5.15,
  bmw_e46_coupe: 5.25,
  subaru_forester_mk2: 5.25,
};

/** Transform local (lx, lz) point to world (wx, wz) for car pose (x, z, rotY) */
function localToWorld(
  x: number,
  z: number,
  rotY: number,
  lx: number,
  lz: number
): [number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [x + lx * c + lz * s, z - lx * s + lz * c];
}

/** 4 corners of an oriented 2D rectangle: [FL, FR, RR, RL] */
export function getCarCorners(
  x: number,
  z: number,
  rotY: number,
  width: number,
  length: number
): Array<[number, number]> {
  const hw = width / 2;
  const hl = length / 2;
  return [
    localToWorld(x, z, rotY, +hw, +hl), // Front-Left
    localToWorld(x, z, rotY, -hw, +hl), // Front-Right
    localToWorld(x, z, rotY, -hw, -hl), // Rear-Right
    localToWorld(x, z, rotY, +hw, -hl), // Rear-Left
  ];
}

/** Separating Axis Theorem (SAT) overlap test between two convex 2D polygons */
function polygonsOverlap(
  polyA: Array<[number, number]>,
  polyB: Array<[number, number]>
): boolean {
  const checkAxes = (poly: Array<[number, number]>) => {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      // Edge normal
      const nx = -(y2 - y1);
      const ny = x2 - x1;

      let minA = Infinity;
      let maxA = -Infinity;
      for (const [px, py] of polyA) {
        const proj = px * nx + py * ny;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }

      let minB = Infinity;
      let maxB = -Infinity;
      for (const [px, py] of polyB) {
        const proj = px * nx + py * ny;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }

      // Small 2 cm tolerance to avoid false positives on grazing edges
      if (maxA <= minB + 0.02 || maxB <= minA + 0.02) {
        return false; // Separating axis found
      }
    }
    return true;
  };

  return checkAxes(polyA) && checkAxes(polyB);
}

function wallToPoly(w: WallBox2D): Array<[number, number]> {
  return [
    [w.xMin, w.zMin],
    [w.xMax, w.zMin],
    [w.xMax, w.zMax],
    [w.xMin, w.zMax],
  ];
}

const WALL_POLYS = HALL_WALL_BOXES.map(wallToPoly);
const EXTERIOR_POLYS = EXTERIOR_OBSTACLES.map(wallToPoly);

/**
 * Compute realistic 3-phase Ackermann exit path for a selected car:
 *   Phase 1: Pull straight forward (`straightDist` meters) to clear side obstacles
 *   Phase 2: Full-lock 90° Ackermann turn around rear-axle ICR (`left` or `right`)
 *   Phase 3: Straighten out along the corridor (`exitDist` meters)
 */
export function computeCarTurningPath(
  car: SceneObject,
  allObjects: SceneObject[],
  direction: TurnDirection,
  straightDist = 1.4,
  exitDist = 2.6
): TurningPathResult {
  const spec = CATALOG[car.kind];
  const R = CAR_TURN_RADIUS[car.kind] ?? 5.0;
  const rearAxleOffset = -0.3 * spec.length; // Rear axle sits ~30% behind geometric center
  const sign = direction === 'left' ? 1 : -1;

  // Other cars' polygons for collision testing
  const otherCarPolys = allObjects
    .filter((o) => o.id !== car.id && CATALOG[o.kind].category === 'car')
    .map((o) => {
      const s = CATALOG[o.kind];
      return getCarCorners(o.x, o.z, o.rotationY, s.width, s.length);
    });

  // Arc length of 90° turn
  const arcLen = (Math.PI / 2) * R;
  const totalLen = Math.max(0.01, straightDist + arcLen + exitDist);

  // Starting rear axle world position
  const theta0 = car.rotationY;
  const rx0 = car.x + rearAxleOffset * Math.sin(theta0);
  const rz0 = car.z + rearAxleOffset * Math.cos(theta0);

  // End of Phase 1 (start of turn)
  const rx1 = rx0 + straightDist * Math.sin(theta0);
  const rz1 = rz0 + straightDist * Math.cos(theta0);

  // Instantaneous Center of Rotation (ICR) perpendicular to rear axle
  const icrX = rx1 + sign * R * Math.cos(theta0);
  const icrZ = rz1 - sign * R * Math.sin(theta0);

  // End of Phase 2 (end of 90° turn)
  const thetaEnd = theta0 + sign * (Math.PI / 2);
  const rx2 = icrX - sign * R * Math.cos(thetaEnd);
  const rz2 = icrZ + sign * R * Math.sin(thetaEnd);

  const steps = 48;
  const poses: PathPose[] = [];
  const outerEdge: Array<[number, number]> = [];
  const innerEdge: Array<[number, number]> = [];
  const centerLine: Array<[number, number]> = [];

  let hasWallCollision = false;
  let hasCarCollision = false;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s = t * totalLen;

    let rx: number;
    let rz: number;
    let theta: number;

    if (s <= straightDist) {
      rx = rx0 + s * Math.sin(theta0);
      rz = rz0 + s * Math.cos(theta0);
      theta = theta0;
    } else if (s <= straightDist + arcLen) {
      const alpha = ((s - straightDist) / arcLen) * (Math.PI / 2);
      theta = theta0 + sign * alpha;
      rx = icrX - sign * R * Math.cos(theta);
      rz = icrZ + sign * R * Math.sin(theta);
    } else {
      const rem = s - straightDist - arcLen;
      theta = thetaEnd;
      rx = rx2 + rem * Math.sin(thetaEnd);
      rz = rz2 + rem * Math.cos(thetaEnd);
    }

    // Geometric center from rear axle
    const cx = rx - rearAxleOffset * Math.sin(theta);
    const cz = rz - rearAxleOffset * Math.cos(theta);
    const corners = getCarCorners(cx, cz, theta, spec.width, spec.length);

    let wallCollision = false;
    for (const wp of WALL_POLYS) {
      if (polygonsOverlap(corners, wp)) {
        wallCollision = true;
        break;
      }
    }

    let carCollision = false;
    for (const cp of otherCarPolys) {
      if (polygonsOverlap(corners, cp)) {
        carCollision = true;
        break;
      }
    }

    if (wallCollision) hasWallCollision = true;
    if (carCollision) hasCarCollision = true;

    poses.push({
      t,
      x: cx,
      z: cz,
      rotationY: theta,
      corners,
      wallCollision,
      carCollision,
    });

    // Outer front bumper & inner rear corner trace the swept envelope cleanly:
    // corners = [FL (0), FR (1), RR (2), RL (3)]
    // When turning LEFT: outer corner is Front-Right (1), inner corner is Rear-Left (3)
    // When turning RIGHT: outer corner is Front-Left (0), inner corner is Rear-Right (2)
    outerEdge.push(direction === 'left' ? corners[1] : corners[0]);
    innerEdge.push(direction === 'left' ? corners[3] : corners[2]);
    centerLine.push([cx, cz]);
  }

  return {
    poses,
    outerEdge,
    innerEdge,
    centerLine,
    turnRadius: R,
    hasWallCollision,
    hasCarCollision,
  };
}

/** Sample interpolated pose at exact t ∈ [0..1] */
export function sampleTurningPose(
  result: TurningPathResult,
  t: number
): PathPose {
  const clamped = Math.max(0, Math.min(1, t));
  const idx = Math.round(clamped * (result.poses.length - 1));
  return result.poses[idx];
}

/**
 * Real-time SAT collision check while driving a car inside the hall OR outside on the Smardzów yard.
 * Allows passing through the 3.0 m entry gate (X <= 0, Z: 5.75..8.75) when `gateOpen` is true.
 */
export function checkCarDrivingCollision(
  carId: string,
  x: number,
  z: number,
  rotY: number,
  width: number,
  length: number,
  allObjects: SceneObject[],
  gateOpen: boolean
): boolean {
  // Keep within exterior Smardzów complex bounds (concrete yard, plaza, courtyard & road edge)
  if (x < YARD.X_MIN || x > YARD.X_MAX || z < YARD.Z_MIN || z > YARD.Z_MAX) return true;

  const corners = getCarCorners(x, z, rotY, width, length);

  for (let i = 0; i < HALL_WALL_BOXES.length; i++) {
    const wall = HALL_WALL_BOXES[i];
    // When the double-leaf entry gate is open, allow driving through the 3.0 m doorway (Z: 5.75..8.75)
    if (gateOpen && wall.name === 'Ściana lewa') {
      const topSeg: Array<[number, number]> = [
        [-0.3, -0.3],
        [0, -0.3],
        [0, 5.75],
        [-0.3, 5.75],
      ];
      const botSeg: Array<[number, number]> = [
        [-0.3, 8.75],
        [0, 8.75],
        [0, 14.8],
        [-0.3, 14.8],
      ];
      if (polygonsOverlap(corners, topSeg) || polygonsOverlap(corners, botSeg)) {
        return true;
      }
      continue;
    }

    if (polygonsOverlap(corners, WALL_POLYS[i])) {
      return true;
    }
  }

  for (let i = 0; i < EXTERIOR_POLYS.length; i++) {
    if (polygonsOverlap(corners, EXTERIOR_POLYS[i])) {
      return true;
    }
  }

  for (const obj of allObjects) {
    if (obj.id === carId) continue;
    const spec = CATALOG[obj.kind];
    if (spec.category !== 'car') continue;
    const otherCorners = getCarCorners(obj.x, obj.z, obj.rotationY, spec.width, spec.length);
    if (polygonsOverlap(corners, otherCorners)) {
      return true;
    }
  }

  return false;
}
