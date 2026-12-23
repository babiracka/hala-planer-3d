import { stationHits } from '../fuel/stations';
import { packTable } from '../data/packCar';
import { forTrafficNear } from '../traffic/trafficSim';
import { isInWorld, isOnSite } from '../city/bounds';
import { hitsCityWall } from '../city/cityWorld';
import { CATALOG, ObjectKind, SceneObject } from '../types';
import { EXTERIOR_OBSTACLES, HALL_WALL_BOXES, WallBox2D } from './geometry';
import { HALINA_CAR_WALLS_OPEN, HALINA_WALL_BOXES_CLOSED } from './halina';
import { isInPoznan, POZNAN_BOXES } from './poznanTrack';
import { rig, TRAILER_L, TRAILER_W, trailerObstacleFor } from './trailer';
import type { RemoteCarLiveState } from './multiplayer';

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
  mazda_mx5_na: 4.5,
  mazda_mx5_na_stock: 4.5,
  trabant: 4.7,
  nissan_cube: 4.65,
  bmw_e46_compact: 5.15,
  bmw_e46_coupe: 5.25,
  subaru_forester_mk2: 5.25,
  bmw_f11_laweta: 5.65,
  range_rover_p38: 5.95,
  mazda_rx7_fc: 4.9,
  nissan_300zx: 5.2,
  mazda_929_hb: 5.1,
  lexus_is200: 5.1,
  honda_nsx: 5.3,
  ...packTable((c) => c.turnRadius),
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

// Pre-built static wall lists for closed vs open gate (zero per-frame allocations!)
const CLOSED_GATE_WALLS: WallBox2D[] = [...HALL_WALL_BOXES, ...EXTERIOR_OBSTACLES, ...HALINA_WALL_BOXES_CLOSED];

const OPEN_GATE_WALLS: WallBox2D[] = [
  ...HALL_WALL_BOXES.flatMap((w) =>
    w.name === 'Ściana lewa'
      ? [
          { xMin: -0.3, xMax: 0, zMin: -0.3, zMax: 5.75, name: 'Ściana lewa (góra)' },
          { xMin: -0.3, xMax: 0, zMin: 8.75, zMax: 14.8, name: 'Ściana lewa (dół)' },
        ]
      : [w]
  ),
  ...EXTERIOR_OBSTACLES,
  ...HALINA_CAR_WALLS_OPEN,
];

// Reusable flat scratch buffers for zero-GC SAT collision tests (4 corners x 2 coords = 8 floats)
const _carA = new Float64Array(8);
const _carB = new Float64Array(8);

function fillRectCorners(
  out: Float64Array,
  x: number,
  z: number,
  cos: number,
  sin: number,
  hw: number,
  hl: number
): void {
  const wCos = hw * cos;
  const wSin = hw * sin;
  const lSin = hl * sin;
  const lCos = hl * cos;
  // FL (+hw, +hl)
  out[0] = x + wCos + lSin;
  out[1] = z - wSin + lCos;
  // FR (-hw, +hl)
  out[2] = x - wCos + lSin;
  out[3] = z + wSin + lCos;
  // RR (-hw, -hl)
  out[4] = x - wCos - lSin;
  out[5] = z + wSin - lCos;
  // RL (+hw, -hl)
  out[6] = x + wCos - lSin;
  out[7] = z - wSin - lCos;
}

/** Zero-allocation SAT overlap test between an oriented rectangle (8 floats) and an AABB */
function obbOverlapsAabb(
  obb: Float64Array,
  obbXMin: number,
  obbXMax: number,
  obbZMin: number,
  obbZMax: number,
  ax1: number,
  az1: number,
  ax2: number,
  az2: number,
  wall: WallBox2D
): boolean {
  // 1. World X/Z axis broadphase (simultaneously checks both AABB normals!)
  if (
    obbXMax <= wall.xMin + 0.02 ||
    wall.xMax <= obbXMin + 0.02 ||
    obbZMax <= wall.zMin + 0.02 ||
    wall.zMax <= obbZMin + 0.02
  ) {
    return false;
  }

  // 2. Check the 2 oriented axes of the OBB against the AABB's 4 corners
  const checkAxis = (nx: number, nz: number): boolean => {
    let minA = Infinity;
    let maxA = -Infinity;
    for (let i = 0; i < 8; i += 2) {
      const p = obb[i] * nx + obb[i + 1] * nz;
      if (p < minA) minA = p;
      if (p > maxA) maxA = p;
    }
    const p0 = wall.xMin * nx + wall.zMin * nz;
    const p1 = wall.xMax * nx + wall.zMin * nz;
    const p2 = wall.xMax * nx + wall.zMax * nz;
    const p3 = wall.xMin * nx + wall.zMax * nz;
    const minB = Math.min(p0, p1, p2, p3);
    const maxB = Math.max(p0, p1, p2, p3);
    return !(maxA <= minB + 0.02 || maxB <= minA + 0.02);
  };

  return checkAxis(ax1, az1) && checkAxis(ax2, az2);
}

/** Zero-allocation SAT overlap test between two oriented rectangles (8 floats each) */
function obbOverlapsObb(a: Float64Array, b: Float64Array): boolean {
  const testAxes = (poly: Float64Array): boolean => {
    // Only 2 unique edge normals for a rectangle (edges 0->1 and 1->2)
    for (let i = 0; i < 4; i += 2) {
      const nx = -(poly[i + 3] - poly[i + 1]);
      const ny = poly[i + 2] - poly[i];
      let minA = Infinity;
      let maxA = -Infinity;
      let minB = Infinity;
      let maxB = -Infinity;
      for (let k = 0; k < 8; k += 2) {
        const pa = a[k] * nx + a[k + 1] * ny;
        if (pa < minA) minA = pa;
        if (pa > maxA) maxA = pa;
        const pb = b[k] * nx + b[k + 1] * ny;
        if (pb < minB) minB = pb;
        if (pb > maxB) maxB = pb;
      }
      if (maxA <= minB + 0.02 || maxB <= minA + 0.02) {
        return false;
      }
    }
    return true;
  };
  return testAxes(a) && testAxes(b);
}

export interface CarCollisionHit {
  /** Unit push-out normal pointing AWAY from the hit car (towards our car) */
  nx: number;
  nz: number;
  /** Overlap penetration depth in meters (> 0) */
  penetration: number;
  /** Hit car's live velocity (0, 0 for parked cars) */
  otherVx: number;
  otherVz: number;
  /** Hit car's center X/Z */
  otherX: number;
  otherZ: number;
  /** Hit car's scene object id */
  otherId: string;
}

/**
 * Computes the Minimum Translation Vector (MTV) between two overlapping OBBs (a = our car, b = other car).
 * Returns null if separated, or { nx, nz, penetration } pointing from b toward a.
 */
function obbOverlapMTV(
  a: Float64Array,
  ax: number,
  az: number,
  b: Float64Array,
  bx: number,
  bz: number
): { nx: number; nz: number; penetration: number } | null {
  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNz = 0;

  const testPolyAxes = (poly: Float64Array): boolean => {
    for (let i = 0; i < 4; i += 2) {
      const rawNx = -(poly[i + 3] - poly[i + 1]);
      const rawNz = poly[i + 2] - poly[i];
      const len = Math.hypot(rawNx, rawNz);
      if (len < 1e-6) continue;
      const nx = rawNx / len;
      const nz = rawNz / len;

      let minA = Infinity;
      let maxA = -Infinity;
      let minB = Infinity;
      let maxB = -Infinity;
      for (let k = 0; k < 8; k += 2) {
        const pa = a[k] * nx + a[k + 1] * nz;
        if (pa < minA) minA = pa;
        if (pa > maxA) maxA = pa;
        const pb = b[k] * nx + b[k + 1] * nz;
        if (pb < minB) minB = pb;
        if (pb > maxB) maxB = pb;
      }

      const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
      if (overlap <= 0.01) {
        return false; // Separating axis found
      }
      if (overlap < minOverlap) {
        minOverlap = overlap;
        bestNx = nx;
        bestNz = nz;
      }
    }
    return true;
  };

  if (!testPolyAxes(a) || !testPolyAxes(b)) return null;

  // Ensure normal points from other car (b) toward our car (a)
  const dirX = ax - bx;
  const dirZ = az - bz;
  if (dirX * bestNx + dirZ * bestNz < 0) {
    bestNx = -bestNx;
    bestNz = -bestNz;
  }

  return { nx: bestNx, nz: bestNz, penetration: minOverlap };
}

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

    // Same OBB-vs-AABB test (and 2 cm tolerance) as live driving; the preview has no gate state,
    // so it keeps treating the hall gate as closed
    const wallCollision = checkWallDrivingCollision(cx, cz, theta, spec.width, spec.length, false);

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
 * Checks ONLY static walls & the limits of the world (no cars): the hall and its surroundings here,
 * buildings of the city off the site.
 */
export function checkWallDrivingCollision(
  x: number,
  z: number,
  rotY: number,
  width: number,
  length: number,
  gateOpen: boolean
): boolean {
  const away = isInPoznan(x, z);
  if (!isInWorld(x, z) || stationHits(x, z, rotY, width, length)) return true;
  if (!away && !isOnSite(x, z)) return hitsCityWall(x, z, rotY, width, length);

  const hw = width * 0.5;
  const hl = length * 0.5;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);

  const rx = hw * absCos + hl * absSin;
  const rz = hw * absSin + hl * absCos;
  const xMin = x - rx;
  const xMax = x + rx;
  const zMin = z - rz;
  const zMax = z + rz;

  fillRectCorners(_carA, x, z, cos, sin, hw, hl);

  const walls = away ? POZNAN_BOXES : gateOpen ? OPEN_GATE_WALLS : CLOSED_GATE_WALLS;
  for (let i = 0; i < walls.length; i++) {
    if (obbOverlapsAabb(_carA, xMin, xMax, zMin, zMax, cos, -sin, sin, cos, walls[i])) {
      return true;
    }
  }
  return false;
}

/**
 * Checks car-to-car SAT overlap against both parked cars AND live moving multiplayer cars.
 * Returns the deepest collision hit with MTV normal, penetration depth, and other car velocity.
 */
export function findCarToCarOverlap(
  carId: string,
  x: number,
  z: number,
  rotY: number,
  width: number,
  length: number,
  allObjects: SceneObject[],
  remoteCars?: Map<string, RemoteCarLiveState>
): CarCollisionHit | null {
  const hw = width * 0.5;
  const hl = length * 0.5;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  fillRectCorners(_carA, x, z, cos, sin, hw, hl);

  const carRadius = Math.sqrt(hw * hw + hl * hl);
  let deepest: CarCollisionHit | null = null;

  for (let i = 0; i < allObjects.length; i++) {
    const obj = allObjects[i];
    // The car strapped onto the trailer is covered by the trailer itself
    if (obj.id === carId || obj.id === rig.load) continue;
    const spec = CATALOG[obj.kind];
    if (spec.category !== 'car') continue;

    // Use live interpolated multiplayer pose when another player is driving this car
    const remote = remoteCars ? remoteCars.get(obj.id) : undefined;
    const ox = remote ? remote.interpX : obj.x;
    const oz = remote ? remote.interpZ : obj.z;
    const oRotY = remote ? remote.interpRotY : obj.rotationY;

    const dx = ox - x;
    const dz = oz - z;
    const maxDist = carRadius + 2.6;
    if (dx * dx + dz * dz > maxDist * maxDist) continue;

    const ohw = spec.width * 0.5;
    const ohl = spec.length * 0.5;
    fillRectCorners(_carB, ox, oz, Math.cos(oRotY), Math.sin(oRotY), ohw, ohl);
    const mtv = obbOverlapMTV(_carA, x, z, _carB, ox, oz);
    if (mtv && (!deepest || mtv.penetration > deepest.penetration)) {
      deepest = {
        nx: mtv.nx,
        nz: mtv.nz,
        penetration: mtv.penetration,
        otherVx: remote ? remote.vx : 0,
        otherVz: remote ? remote.vz : 0,
        otherX: ox,
        otherZ: oz,
        otherId: obj.id,
      };
    }
  }

  const trailer = trailerObstacleFor(carId, x, z, rotY, width, length);
  if (trailer) {
    fillRectCorners(_carB, trailer.x, trailer.z, Math.cos(trailer.yaw), Math.sin(trailer.yaw), TRAILER_W / 2, TRAILER_L / 2);
    const mtv = obbOverlapMTV(_carA, x, z, _carB, trailer.x, trailer.z);
    if (mtv && (!deepest || mtv.penetration > deepest.penetration)) {
      deepest = {
        ...mtv, otherVx: trailer.vx, otherVz: trailer.vz, otherX: trailer.x, otherZ: trailer.z, otherId: 'trailer',
      };
    }
  }

  forTrafficNear(x, z, carRadius + 3, (t) => {
    fillRectCorners(_carB, t.x, t.z, Math.cos(t.yaw), Math.sin(t.yaw), t.width / 2, t.length / 2);
    const mtv = obbOverlapMTV(_carA, x, z, _carB, t.x, t.z);
    if (mtv && (!deepest || mtv.penetration > deepest.penetration)) {
      deepest = { ...mtv, otherVx: t.vx, otherVz: t.vz, otherX: t.x, otherZ: t.z, otherId: t.id };
    }
  });

  return deepest;
}

/**
 * Real-time SAT collision check while driving a car inside the hall OR outside on the Smardzów yard.
 * Allows passing through the 3.0 m entry gate (X <= 0, Z: 5.75..8.75) when `gateOpen` is true.
 * Uses live multiplayer poses from `remoteCars` when other players are driving those cars.
 */
export function checkCarDrivingCollision(
  carId: string,
  x: number,
  z: number,
  rotY: number,
  width: number,
  length: number,
  allObjects: SceneObject[],
  gateOpen: boolean,
  remoteCars?: Map<string, RemoteCarLiveState>
): boolean {
  if (checkWallDrivingCollision(x, z, rotY, width, length, gateOpen)) return true;

  const hw = width * 0.5;
  const hl = length * 0.5;
  fillRectCorners(_carA, x, z, Math.cos(rotY), Math.sin(rotY), hw, hl);

  // 2. Other cars (bounding-radius broadphase rejects 95%+ in 2 multiplications!)
  const carRadius = Math.sqrt(hw * hw + hl * hl);
  for (let i = 0; i < allObjects.length; i++) {
    const obj = allObjects[i];
    // The car strapped onto the trailer is covered by the trailer itself
    if (obj.id === carId || obj.id === rig.load) continue;
    const spec = CATALOG[obj.kind];
    if (spec.category !== 'car') continue;

    const remote = remoteCars ? remoteCars.get(obj.id) : undefined;
    const ox = remote ? remote.interpX : obj.x;
    const oz = remote ? remote.interpZ : obj.z;
    const oRotY = remote ? remote.interpRotY : obj.rotationY;

    const dx = ox - x;
    const dz = oz - z;
    const maxDist = carRadius + 2.6; // Max half-diagonal of any catalog car is ~2.41 m
    if (dx * dx + dz * dz > maxDist * maxDist) continue;

    const ohw = spec.width * 0.5;
    const ohl = spec.length * 0.5;
    fillRectCorners(_carB, ox, oz, Math.cos(oRotY), Math.sin(oRotY), ohw, ohl);
    if (obbOverlapsObb(_carA, _carB)) {
      return true;
    }
  }

  const trailer = trailerObstacleFor(carId, x, z, rotY, width, length);
  if (!trailer) return false;
  fillRectCorners(_carB, trailer.x, trailer.z, Math.cos(trailer.yaw), Math.sin(trailer.yaw), TRAILER_W / 2, TRAILER_L / 2);
  return obbOverlapsObb(_carA, _carB);
}
