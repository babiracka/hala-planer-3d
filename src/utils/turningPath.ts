import { stationContact, stationHits } from '../fuel/stations';
import { packTable } from '../data/packCar';
import { forParkedBeside } from '../city/parkedCars';
import { shrugsOff } from '../chameleon/round';
import { forTrafficNear } from '../traffic/trafficSim';
import { isInKrzywa, isInWorld, isLevel, isOnSite } from '../city/bounds';
import { findCityContact, hitsCityWall, isAboveCircuit, isClosedCity } from '../city/cityWorld';
import { boxContact, deeper, type CarContact } from './carContact';
import { structureContact } from '../haliniarstwo/walls';
import { CATALOG, HALL, ObjectKind, SceneObject } from '../types';
import { EXTERIOR_OBSTACLES, HALL_WALL_BOXES, WallBox2D } from './geometry';
import { HALINA_CAR_WALLS_OPEN, HALINA_PLACE, HALINA_WALL_BOXES_CLOSED, halinaToWorld, isNearHalina } from './halina';
import { isInPoznan, POZNAN_BOXES } from './poznanTrack';
import { TOR_KRZYWA_OBSTACLES } from './raceTrack';
import { rig, trailerType, trailerObstacleFor } from './trailer';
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
  gokart_rental: 2.1,
  gokart_racing: 2.1,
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
const CLOSED_GATE_WALLS: WallBox2D[] = [...HALL_WALL_BOXES, ...EXTERIOR_OBSTACLES];

/** Buildings and walls of the circuit this point is on */
const circuitBoxes = (x: number, z: number): readonly WallBox2D[] => (!isInPoznan(x, z) ? TOR_KRZYWA_OBSTACLES : isAboveCircuit(x, z) ? [] : POZNAN_BOXES);

const OPEN_GATE_WALLS: WallBox2D[] = [
  ...HALL_WALL_BOXES.flatMap((w) =>
    w.name === 'Ściana lewa'
      ? [
          { xMin: -0.3, xMax: 0, zMin: -0.3, zMax: HALL.GATE_Z_MIN, name: 'Ściana lewa (góra)' },
          { xMin: -0.3, xMax: 0, zMin: HALL.GATE_Z_MAX, zMax: HALL.WIDTH + 0.3, name: 'Ściana lewa (dół)' },
        ]
      : [w]
  ),
  ...EXTERIOR_OBSTACLES,
];

/** Walls of the old hall, which stands at an angle in the city */
const inWorld = (w: WallBox2D) => ({
  ...halinaToWorld((w.xMin + w.xMax) / 2, (w.zMin + w.zMax) / 2), hw: (w.xMax - w.xMin) / 2, hl: (w.zMax - w.zMin) / 2,
});
const HALINA_OPEN = HALINA_CAR_WALLS_OPEN.map(inWorld);
const HALINA_CLOSED = HALINA_WALL_BOXES_CLOSED.map(inWorld);
const HALINA_SIN = Math.sin(HALINA_PLACE.rotY);
const HALINA_COS = Math.cos(HALINA_PLACE.rotY);

/** Deepest contact of a car with the old hall, or null */
function halinaContact(x: number, z: number, rotY: number, width: number, length: number, gateOpen: boolean): CarContact | null {
  if (!isNearHalina(x, z)) return null;
  const sin = Math.sin(rotY);
  const cos = Math.cos(rotY);
  let best: CarContact | null = null;
  for (const w of gateOpen ? HALINA_OPEN : HALINA_CLOSED) {
    best = deeper(best, boxContact(x, z, sin, cos, width / 2, length / 2, w.x, w.z, HALINA_SIN, HALINA_COS, w.hw, w.hl));
  }
  return best;
}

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
  const away = isLevel(x, z);
  if (!isInWorld(x, z) || stationHits(x, z, rotY, width, length)) return true;
  // Woods and houses of the tiles stand around Tor Poznań too
  if (isInPoznan(x, z) && hitsCityWall(x, z, rotY, width, length)) return true;
  if (structureContact(x, z, rotY, width, length, gateOpen) !== null) return true;
  if (!away && !isOnSite(x, z)) return hitsCityWall(x, z, rotY, width, length) || halinaContact(x, z, rotY, width, length, gateOpen) !== null;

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

  const walls = away ? circuitBoxes(x, z) : gateOpen ? OPEN_GATE_WALLS : CLOSED_GATE_WALLS;
  for (let i = 0; i < walls.length; i++) {
    if (obbOverlapsAabb(_carA, xMin, xMax, zMin, zMax, cos, -sin, sin, cos, walls[i])) {
      return true;
    }
  }
  return false;
}

/** Middle of a car where it can never be: off the map or inside a building of the city */
export function isCarOutOfBounds(x: number, z: number): boolean {
  if (!isInWorld(x, z)) return true;
  return !isInKrzywa(x, z) && !isOnSite(x, z) && isClosedCity(x, z);
}

/** Deepest contact of a driven car with walls and other things that never move */
export function findWallContact(x: number, z: number, rotY: number, width: number, length: number, gateOpen: boolean): CarContact | null {
  let best = deeper(stationContact(x, z, rotY, width, length), structureContact(x, z, rotY, width, length, gateOpen));
  const away = isLevel(x, z);
  if (!away && !isOnSite(x, z)) {
    return deeper(deeper(best, findCityContact(x, z, rotY, width, length)), halinaContact(x, z, rotY, width, length, gateOpen));
  }
  if (isInPoznan(x, z)) best = deeper(best, findCityContact(x, z, rotY, width, length));
  const walls = away ? circuitBoxes(x, z) : gateOpen ? OPEN_GATE_WALLS : CLOSED_GATE_WALLS;
  const sin = Math.sin(rotY);
  const cos = Math.cos(rotY);
  const hw = width / 2;
  const hl = length / 2;
  const rx = hw * Math.abs(cos) + hl * Math.abs(sin);
  const rz = hw * Math.abs(sin) + hl * Math.abs(cos);
  let deepest = best;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (x + rx <= w.xMin || w.xMax <= x - rx || z + rz <= w.zMin || w.zMax <= z - rz) continue;
    deepest = deeper(deepest, boxContact(
      x, z, sin, cos, hw, hl, (w.xMin + w.xMax) / 2, (w.zMin + w.zMax) / 2, 0, 1, (w.xMax - w.xMin) / 2, (w.zMax - w.zMin) / 2
    ));
  }
  return deepest;
}

/** Part of a blow our car takes: the other player's car takes the rest at theirs, traffic is thrown aside */
const SHARE = { parked: 1, player: 0.5, traffic: 0.6, lorry: 0.85 };

/** Deepest contact with other cars: parked, driven by other players or in the traffic, and the trailer */
export function findCarContact(
  carId: string,
  x: number,
  z: number,
  rotY: number,
  width: number,
  length: number,
  allObjects: SceneObject[],
  remoteCars?: Map<string, RemoteCarLiveState>
): CarContact | null {
  const hw = width * 0.5;
  const hl = length * 0.5;
  const sin = Math.sin(rotY);
  const cos = Math.cos(rotY);
  const carRadius = Math.sqrt(hw * hw + hl * hl);
  let deepest: CarContact | null = null;
  const test = (ox: number, oz: number, yaw: number, w: number, l: number, vx: number, vz: number, id: string, share: number): void => {
    const c = boxContact(x, z, sin, cos, hw, hl, ox, oz, Math.sin(yaw), Math.cos(yaw), w / 2, l / 2);
    if (c && (!deepest || c.pen > deepest.pen)) deepest = { ...c, otherVx: vx, otherVz: vz, otherId: id, share, kind: 'metal' };
  };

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
    if (Math.hypot(ox - x, oz - z) > carRadius + 2.8 || (remote && shrugsOff(carId, remote.vx, remote.vz))) continue;
    test(
      ox, oz, remote ? remote.interpRotY : obj.rotationY, spec.width, spec.length,
      remote ? remote.vx : 0, remote ? remote.vz : 0, obj.id, remote ? SHARE.player : SHARE.parked
    );
  }

  const trailer = trailerObstacleFor(carId, x, z, rotY, width, length);
  if (trailer) test(trailer.x, trailer.z, trailer.yaw, trailerType().w, trailerType().l, trailer.vx, trailer.vz, 'trailer', SHARE.parked);

  forTrafficNear(x, z, carRadius + 3, (t) => {
    const share = !/^(traffic|racer):/.test(t.id) ? SHARE.parked : t.length > 7 ? SHARE.lorry : SHARE.traffic;
    test(t.x, t.z, t.yaw, t.width, t.length, t.vx, t.vz, t.id, share);
  });
  forParkedBeside(x, z, carRadius + 3, (p) => { test(p.x, p.z, p.yaw, p.width, p.length, 0, 0, p.id, SHARE.parked); });

  return deepest;
}

/**
 * Real-time SAT collision check while driving a car inside the hall OR outside on the Smardzów yard.
 * Allows passing through the 3.0 m entry gate (X <= 0) when `gateOpen` is true.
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
  fillRectCorners(_carB, trailer.x, trailer.z, Math.cos(trailer.yaw), Math.sin(trailer.yaw), trailerType().w / 2, trailerType().l / 2);
  return obbOverlapsObb(_carA, _carB);
}
