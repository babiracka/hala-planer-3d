import { CATALOG, objectSize, HALL, LIFT_SPECS, type SceneObject } from '../types';
import { freeDistance, getCarThreat, HIT_MIN_SPEED } from './carHitDetection';
import { clampWalkthroughPosition } from './geometry';
import { computeLiftOccupancy, liftOfCar } from './liftOccupancy';
import { getLiftHeight } from './liftMotion';
import type { RemoteCarLiveState } from './multiplayer';
import { forParkedBeside } from '../city/parkedCars';
import { scrapSolids } from '../economy/scrapyards';
import { hospitalSolids } from '../kukirin/hospitals';
import { barnSolids } from '../barn/places';
import { lotSolids } from '../dealer/lot';
import { partyniceSolids } from '../horses/track';
import { officeWalls } from '../office/offices';
import { policeWalls } from '../police/stations';
import { forTrafficNear } from '../traffic/trafficSim';
import { stationsAt, stationSolids, type SolidBox } from '../fuel/stations';
import { localPlayerPose } from './playerPresence';
import { rig, trailerType } from './trailer';

/**
 * Keeps somebody on foot out of cars, furniture, the lift's columns and Bogdan's trailer: a circle
 * against rotated rectangles, pushed out along the nearest edge, which makes it slide along them.
 * Walls stay the job of `clampWalkthroughPosition`.
 *
 * `updateWalkObstacles` runs once per frame; the queries allocate nothing.
 */

/** Body radius against walls (as before) and, slimmer, against things: people squeeze between cars */
const WALL_RADIUS = 0.35;
const BODY_RADIUS = 0.28;
/** A car lifted at least this high can be walked under (m) */
const WALK_UNDER_HEIGHT = 1.6;
/** ...and at least this high when crouching (m) */
const CROUCH_UNDER_HEIGHT = 1.15;
/** Underbody above the lift's arms (m) */
const UNDERBODY = 0.15;
/** Overlap solved at once; anything deeper is left by gliding out (m, m/s) */
const SHALLOW = 0.08;
const GLIDE_SPEED = 3;
const EPS = 0.005;

interface Obstacle {
  /** Set for cars: their live pose may differ from the layout */
  carId: string | null;
  trailer: boolean;
  x: number;
  z: number;
  rotY: number;
  cos: number;
  sin: number;
  hw: number;
  hl: number;
  /** Not solid right now: a fast car, handled by the hit detection */
  off: boolean;
  /** Lift it stands on: solid only while that lift is too low to pass underneath */
  liftId: string | null;
  /** How high that lift is in this frame (m) */
  raised: number;
}

/** Things overhead lower than a jumping head: the office and toilet door frames */
const LOW_LINTELS: ReadonlyArray<[xMin: number, xMax: number, zMin: number, zMax: number, height: number]> = [
  [HALL.OFFICE_DOOR.xMin - 0.1, HALL.OFFICE_DOOR.xMax + 0.1, HALL.OFFICE_Z_MIN - 0.25, HALL.OFFICE_Z_MIN + 0.4, 2.1],
  [HALL.WC_DOOR.xMin - 0.1, HALL.WC_DOOR.xMax + 0.1, HALL.WC_Z_MIN - 0.25, HALL.WC_Z_MIN + 0.4, 2.1],
];

/** Fixtures that belong to the building, not to the layout: toilet and washbasin */
const FIXTURES: ReadonlyArray<[number, number, number, number]> = [
  [4.65, 14.32, 0.38, 0.5],
  [3.95, 14.0, 0.38, 0.48],
];

let obstacles: Obstacle[] = [];
/** Cars of the traffic, trams and trains next to the player, out of the way when there are fewer */
const AWAY = 1e7;
const trafficBoxes = Array.from({ length: 22 }, () => make(AWAY, AWAY, 0, 1, 1));
/** Pumps and signs of the petrol station next to the player, or the walls of the police station */
const stationBoxes = Array.from({ length: 48 }, () => make(AWAY, AWAY, 0, 1, 1));
let builtFor: SceneObject[] | null = null;
/** Set only inside `stepWalker`: everybody else asks on behalf of somebody standing */
let crouched = false;

const parked = (): null => null;

function make(x: number, z: number, rotY: number, width: number, length: number, carId: string | null = null, trailer = false): Obstacle {
  return {
    carId, trailer, x, z, rotY, cos: Math.cos(rotY), sin: Math.sin(rotY), hw: width / 2, hl: length / 2, off: false, liftId: null, raised: 0,
  };
}

/** A part of an object, given in the object's own axes */
function part(o: SceneObject, lx: number, lz: number, width: number, length: number): Obstacle {
  const c = Math.cos(o.rotationY);
  const s = Math.sin(o.rotationY);
  return make(o.x + lx * c + lz * s, o.z - lx * s + lz * c, o.rotationY, width, length);
}

function addObject(o: SceneObject, out: Obstacle[]): void {
  const spec = CATALOG[o.kind];
  const { width, length } = objectSize(o);
  const [kx, kz] = o.stretch ?? [1, 1];
  switch (o.kind) {
    case 'rubber_mat': // flat on the floor
    case 'installation': // under the ceiling or along a wall
    case 'jdm_poster': // on the wall
    case 'wall_tv':
    case 'halina_banner': // hanging on the wall
    case 'wheel_wall_display': // mounted on the wall
      return;
    case 'ravaglioli_kps32': {
      const cx = (LIFT_SPECS.COLUMN_CLEARANCE + LIFT_SPECS.COLUMN_WIDTH) / 2;
      out.push(part(o, -cx, 0, LIFT_SPECS.COLUMN_WIDTH, 0.4), part(o, cx, 0, LIFT_SPECS.COLUMN_WIDTH, 0.4));
      return;
    }
    case 'sofa': // L-shaped, with the coffee table in the corner
      out.push(
        part(o, -width / 2 + 0.45 * kx, 0, 0.9 * kx, length),
        part(o, 0.45 * kx, -length / 2 + 0.45 * kz, width - 0.9 * kx, 0.9 * kz),
        part(o, 0.42 * kx, 0.42 * kz, 0.68 * kx, 1.1 * kz)
      );
      return;
    case 'office_desk':
      out.push(part(o, 0, 0, width, length), part(o, -0.08 * kx, length / 2 + 0.24 * kz, 0.46 * kx, 0.46 * kz));
      return;
    case 'potted_plant': // the pot, not the leaves
      out.push(part(o, 0, 0, 0.42 * kx, 0.42 * kz));
      return;
    default:
      out.push(make(o.x, o.z, o.rotationY, width, length, spec.category === 'car' ? o.id : null));
  }
}

function setPose(o: Obstacle, x: number, z: number, rotY: number): void {
  o.x = x;
  o.z = z;
  if (o.rotY !== rotY) {
    o.rotY = rotY;
    o.cos = Math.cos(rotY);
    o.sin = Math.sin(rotY);
  }
}

/** Call once per frame, after `updateCarThreats` */
export function updateWalkObstacles(
  objects: SceneObject[], remoteCars: Map<string, RemoteCarLiveState> | undefined
): void {
  if (objects !== builtFor) {
    builtFor = objects;
    const next = FIXTURES.map(([x, z, w, l]) => make(x, z, 0, w, l));
    for (const o of objects) addObject(o, next);
    if (objects.some((o) => o.kind === 'bmw_f11_laweta')) next.push(make(0, 0, 0, trailerType().w, trailerType().l, null, true));
    const liftCars = computeLiftOccupancy(objects, parked, null);
    for (const o of next) o.liftId = o.carId === null ? null : liftOfCar(liftCars, o.carId);
    obstacles = [...next, ...trafficBoxes, ...stationBoxes];
  }
  let n = 0;
  forTrafficNear(localPlayerPose.x, localPlayerPose.z, 9, (c) => {
    if (n === trafficBoxes.length) return;
    const o = trafficBoxes[n++];
    setPose(o, c.x, c.z, c.yaw);
    o.hw = c.width / 2;
    o.hl = c.length / 2;
    o.off = Math.hypot(c.vx, c.vz) >= HIT_MIN_SPEED;
  });
  forParkedBeside(localPlayerPose.x, localPlayerPose.z, 6, (c) => {
    if (n === trafficBoxes.length) return;
    const o = trafficBoxes[n++];
    setPose(o, c.x, c.z, c.yaw);
    o.hw = c.width / 2;
    o.hl = c.length / 2;
    o.off = false;
  });
  for (; n < trafficBoxes.length; n++) trafficBoxes[n].x = AWAY;
  n = 0;
  const solid = (b: SolidBox): void => {
    if (n === stationBoxes.length) return;
    const o = stationBoxes[n++];
    setPose(o, b.x, b.z, b.rotY);
    o.hw = b.width / 2;
    o.hl = b.length / 2;
  };
  for (const s of stationsAt(localPlayerPose.x, localPlayerPose.z)) stationSolids(s).forEach(solid);
  scrapSolids(localPlayerPose.x, localPlayerPose.z).forEach(solid);
  hospitalSolids(localPlayerPose.x, localPlayerPose.z).forEach(solid);
  policeWalls(localPlayerPose.x, localPlayerPose.z).forEach(solid);
  officeWalls(localPlayerPose.x, localPlayerPose.z).forEach(solid);
  lotSolids(localPlayerPose.x, localPlayerPose.z).forEach(solid);
  partyniceSolids(localPlayerPose.x, localPlayerPose.z).forEach(solid);
  barnSolids(localPlayerPose.x, localPlayerPose.z).forEach(solid);
  for (; n < stationBoxes.length; n++) stationBoxes[n].x = AWAY;
  for (const o of obstacles) {
    // The live height: React only knows where the lift last stood still
    if (o.liftId !== null) o.raised = getLiftHeight(o.liftId);
    if (o.trailer) {
      setPose(o, rig.x, rig.z, rig.yaw);
      o.hw = trailerType().w / 2;
      o.hl = trailerType().l / 2;
      const t = getCarThreat('trailer');
      o.off = t !== undefined && Math.hypot(t.vx, t.vz) >= HIT_MIN_SPEED;
    } else if (o.carId && o.carId === rig.load) {
      // Strapped down: moves with the trailer, which is wider and longer
      setPose(o, rig.x, rig.z, rig.yaw);
      o.off = getCarThreat('trailer') !== undefined && Math.hypot(rig.vx, rig.vz) >= HIT_MIN_SPEED;
    } else if (o.carId) {
      const t = getCarThreat(o.carId);
      const rc = t ? undefined : remoteCars?.get(o.carId);
      if (t) setPose(o, t.x1, t.z1, t.r1);
      else if (rc) setPose(o, rc.interpX, rc.interpZ, rc.interpRotY);
      o.off = t !== undefined && Math.hypot(t.vx, t.vz) >= HIT_MIN_SPEED;
    }
  }
}

// Scratch state (single-threaded, no per-call allocation)
let px = 0;
let pz = 0;
const spot: [number, number] = [0, 0];

/** How deep a circle at (x, z) sits in an obstacle (m, <= 0 = clear) */
function depthIn(o: Obstacle, x: number, z: number, radius: number): number {
  const dx = x - o.x;
  const dz = z - o.z;
  const ax = Math.abs(dx * o.cos - dz * o.sin) - o.hw;
  const az = Math.abs(dx * o.sin + dz * o.cos) - o.hl;
  if (ax < 0 && az < 0) return radius - Math.max(ax, az);
  return radius - Math.hypot(Math.max(ax, 0), Math.max(az, 0));
}

/** Lifted high enough to pass underneath */
function isOverhead(o: Obstacle): boolean {
  return o.liftId !== null && o.raised >= (crouched ? CROUCH_UNDER_HEIGHT : WALK_UNDER_HEIGHT);
}

function deepest(x: number, z: number, radius: number): number {
  let d = -Infinity;
  for (const o of obstacles) if (!o.off && !isOverhead(o)) d = Math.max(d, depthIn(o, x, z, radius));
  return d;
}

/** Is a car, a piece of furniture or a lift column within `radius` of the point? Fast cars count too */
export function isBlocked(x: number, z: number, radius = BODY_RADIUS): boolean {
  for (const o of obstacles) if (!isOverhead(o) && depthIn(o, x, z, radius) > EPS) return true;
  return false;
}

/** Free height above the floor (m); Infinity where nothing hangs lower than a jump reaches */
export function headroomAt(x: number, z: number): number {
  let room = Infinity;
  for (const [xMin, xMax, zMin, zMax, height] of LOW_LINTELS) {
    if (x > xMin && x < xMax && z > zMin && z < zMax) room = height;
  }
  for (const o of obstacles) {
    if (o.liftId !== null && depthIn(o, x, z, BODY_RADIUS) > EPS) room = Math.min(room, o.raised + UNDERBODY);
  }
  return room;
}

/** Somebody crouching here may get up: no low car right above them */
export function canStandAt(x: number, z: number): boolean {
  return headroomAt(x, z) >= WALK_UNDER_HEIGHT + UNDERBODY;
}

/** Move (px, pz) out of one obstacle through the nearest edge */
function pushOut(o: Obstacle): boolean {
  if (depthIn(o, px, pz, BODY_RADIUS) <= 0.001) return false;
  const dx = px - o.x;
  const dz = pz - o.z;
  let lx = dx * o.cos - dz * o.sin;
  let lz = dx * o.sin + dz * o.cos;
  const nx = Math.max(-o.hw, Math.min(o.hw, lx));
  const nz = Math.max(-o.hl, Math.min(o.hl, lz));
  const d = Math.hypot(lx - nx, lz - nz);
  if (d > 1e-4) {
    lx = nx + ((lx - nx) / d) * BODY_RADIUS;
    lz = nz + ((lz - nz) / d) * BODY_RADIUS;
  } else if (o.hw - Math.abs(lx) < o.hl - Math.abs(lz)) {
    lx = (Math.sign(lx) || 1) * (o.hw + BODY_RADIUS);
  } else {
    lz = (Math.sign(lz) || 1) * (o.hl + BODY_RADIUS);
  }
  px = o.x + lx * o.cos + lz * o.sin;
  pz = o.z - lx * o.sin + lz * o.cos;
  return true;
}

/** Nearest place clear of walls and things, left in (px, pz); false when they squeeze it out of everywhere */
function settle(x: number, z: number, gate: boolean): boolean {
  px = x;
  pz = z;
  for (let i = 0; i < 6; i++) {
    clampWalkthroughPosition(px, pz, WALL_RADIUS, gate, spot);
    px = spot[0];
    pz = spot[1];
    let moved = false;
    for (const o of obstacles) if (!o.off && !isOverhead(o) && pushOut(o)) moved = true;
    if (!moved) return true;
  }
  clampWalkthroughPosition(px, pz, WALL_RADIUS, gate, spot);
  px = spot[0];
  pz = spot[1];
  return deepest(px, pz, BODY_RADIUS) <= EPS;
}

/** No wall between two points */
function reachable(x: number, z: number, tx: number, tz: number, gate: boolean): boolean {
  const d = Math.hypot(tx - x, tz - z);
  return d < 0.05 || freeDistance(x, z, (tx - x) / d, (tz - z) / d, d, WALL_RADIUS, gate) >= d - 0.35;
}

// Small flood fill around a spot (used only when somebody has to be put somewhere, never per frame)
const CELL = 0.15;
const REACH = 16;
const SIDE = REACH * 2 + 1;
const visited = new Uint8Array(SIDE * SIDE);
const stack = new Int16Array(SIDE * SIDE);
const wallProbe: [number, number] = [0, 0];

/** Can one walk away from here (2.4 m), or is it a closed pocket, say between a car, a rack and a wall? */
function isOpen(x: number, z: number, gate: boolean): boolean {
  visited.fill(0);
  const start = REACH * SIDE + REACH;
  visited[start] = 1;
  stack[0] = start;
  let n = 1;
  while (n > 0) {
    const cell = stack[--n];
    const i = cell % SIDE;
    const j = (cell - i) / SIDE;
    if (i === 0 || j === 0 || i === SIDE - 1 || j === SIDE - 1) return true;
    for (let k = 0; k < 4; k++) {
      const next = cell + (k === 0 ? 1 : k === 1 ? -1 : k === 2 ? SIDE : -SIDE);
      if (visited[next]) continue;
      visited[next] = 1;
      const cx = x + ((next % SIDE) - REACH) * CELL;
      const cz = z + (Math.floor(next / SIDE) - REACH) * CELL;
      if (isBlocked(cx, cz)) continue;
      clampWalkthroughPosition(cx, cz, WALL_RADIUS, gate, wallProbe);
      if (Math.abs(wallProbe[0] - cx) + Math.abs(wallProbe[1] - cz) > 0.01) continue;
      stack[n++] = next;
    }
  }
  return false;
}

/** Nearest spot to stand on, with a way out: no car, nothing solid, and not on the other side of a wall */
export function findStandSpot(x: number, z: number, gate: boolean, out: [number, number]): boolean {
  clampWalkthroughPosition(x, z, WALL_RADIUS, gate, out);
  const sx = out[0];
  const sz = out[1];
  if (!isBlocked(sx, sz) && isOpen(sx, sz, gate)) return true;
  if (
    settle(sx, sz, gate) && !isBlocked(px, pz) && reachable(sx, sz, px, pz, gate) && isOpen(px, pz, gate)
  ) {
    out[0] = px;
    out[1] = pz;
    return true;
  }
  for (let r = 0.3; r <= 6; r += 0.3) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      if (isBlocked(sx + dx * r, sz + dz * r)) continue;
      if (freeDistance(sx, sz, dx, dz, r + 0.3, WALL_RADIUS, gate) < r) continue;
      if (!isOpen(sx + dx * r, sz + dz * r, gate)) continue;
      out[0] = sx + dx * r;
      out[1] = sz + dz * r;
      return true;
    }
  }
  // Boxed in from all sides: any clear spot will do
  return settle(sx, sz, gate) && !isBlocked((out[0] = px), (out[1] = pz));
}

/** Stepping out of a car: the wanted side if it is free, else another one, else the nearest free spot */
export function pickFreeExit(
  wanted: [number, number], others: ReadonlyArray<[number, number]>,
  fromX: number, fromZ: number, gate: boolean
): [number, number] {
  const out = clampWalkthroughPosition(wanted[0], wanted[1], WALL_RADIUS, gate);
  if (!isBlocked(out[0], out[1]) && isOpen(out[0], out[1], gate)) return out;
  for (const [x, z] of others) {
    clampWalkthroughPosition(x, z, WALL_RADIUS, gate, spot);
    const ex = spot[0];
    const ez = spot[1];
    if (!isBlocked(ex, ez) && reachable(fromX, fromZ, ex, ez, gate) && isOpen(ex, ez, gate)) return [ex, ez];
  }
  findStandSpot(out[0], out[1], gate, out);
  return out;
}

// Gliding out of something that appeared around us (moved furniture, a car that stopped on top...)
let gliding = false;
const glideTo: [number, number] = [0, 0];

/**
 * One on-foot step from (x, z) by (mx, mz), also to be called when standing still: things may move
 * into us. Never lets anyone get stuck: with nowhere to go, only walls count.
 * `low` = crouching, fits under a car lifted halfway.
 */
export function stepWalker(
  x: number, z: number, mx: number, mz: number, dt: number, gate: boolean, out: [number, number], low = false
): void {
  crouched = low;
  walkStep(x, z, mx, mz, dt, gate, out);
  crouched = false;
}

function walkStep(
  x: number, z: number, mx: number, mz: number, dt: number, gate: boolean, out: [number, number]
): void {
  const depth = deepest(x, z, BODY_RADIUS);
  if (depth <= SHALLOW) {
    gliding = false;
    if (settle(x + mx, z + mz, gate) && Math.hypot(px - x, pz - z) <= Math.hypot(mx, mz) + SHALLOW * 2) {
      out[0] = px;
      out[1] = pz;
      return;
    }
    if (depth <= EPS) {
      // A gap too narrow to enter
      clampWalkthroughPosition(x, z, WALL_RADIUS, gate, out);
      return;
    }
  }
  if (!gliding || isBlocked(glideTo[0], glideTo[1])) gliding = findStandSpot(x, z, gate, glideTo);
  if (!gliding) {
    clampWalkthroughPosition(x + mx, z + mz, WALL_RADIUS, gate, out);
    return;
  }
  const dx = glideTo[0] - x;
  const dz = glideTo[1] - z;
  const d = Math.hypot(dx, dz);
  const k = d > 1e-4 ? Math.min(1, (GLIDE_SPEED * dt) / d) : 0;
  clampWalkthroughPosition(x + dx * k, z + dz * k, WALL_RADIUS, gate, out);
}
