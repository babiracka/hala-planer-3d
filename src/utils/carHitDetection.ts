import { CATALOG, type SceneObject } from '../types';
import { bogdanRuntime } from './bogdanShuttle';
import type { DriftFxFrameData } from './driftPhysics';
import { clampWalkthroughPosition } from './geometry';
import type { RemoteCarLiveState } from './multiplayer';

/**
 * Moving cars that can hit somebody on foot. Only cars that are really being driven count (ours,
 * other players', Bogdan's shuttle): parked cars, cars dragged in the planner and the car somebody
 * has just stepped out of never launch anyone.
 *
 * `updateCarThreats` runs once per frame; every query then sweeps the figure's own step against
 * the car's last step, so a fast car can't jump over a player between two frames.
 */

/** Slower than this a car only nudges people aside (m/s, ~9 km/h) */
export const HIT_MIN_SPEED = 2.5;
const PUSH_MIN_SPEED = 0.15;
/** A remote driver silent for this long no longer hits anyone: the last known speed is stale */
const REMOTE_STALE_MS = 400;
/** Remote cars are taken where they are now, not where the smoothed mesh lags behind (s) */
const MAX_EXTRAPOLATION_S = 0.12;

interface CarThreat {
  id: string;
  hw: number;
  hl: number;
  x0: number;
  z0: number;
  r0: number;
  x1: number;
  z1: number;
  r1: number;
  vx: number;
  vz: number;
  frame: number;
}

const threats = new Map<string, CarThreat>();
let frame = 0;

export interface CarContact {
  kind: 'none' | 'push' | 'hit';
  carId: string;
  carSpeed: number;
  /** hit: unit launch direction; push: displacement that frees the figure (m) */
  dx: number;
  dz: number;
}

export function createCarContact(): CarContact {
  return { kind: 'none', carId: '', carSpeed: 0, dx: 0, dz: 0 };
}

function report(
  id: string, width: number, length: number,
  x: number, z: number, r: number, vx: number, vz: number, delta: number
): CarThreat {
  let t = threats.get(id);
  if (!t) {
    t = { id, hw: 0, hl: 0, x0: x, z0: z, r0: r, x1: x, z1: z, r1: r, vx, vz, frame: -1 };
    threats.set(id, t);
  }
  // Continuous since the last frame? Otherwise (just appeared, teleported, tab was asleep) no sweep
  const step = Math.hypot(x - t.x1, z - t.z1);
  const continuous =
    t.frame === frame - 1 && delta < 0.3 && step < Math.hypot(vx, vz) * (delta * 3 + 0.1) + 1.5;
  t.x0 = continuous ? t.x1 : x;
  t.z0 = continuous ? t.z1 : z;
  t.r0 = continuous ? t.r1 : r;
  t.x1 = x;
  t.z1 = z;
  t.r1 = r;
  t.vx = vx;
  t.vz = vz;
  t.hw = width / 2;
  t.hl = length / 2;
  t.frame = frame;
  return t;
}

/** Bogdan has no velocity of his own: measure it (zero on the first frame and after a jump) */
function reportMeasured(id: string, width: number, length: number, x: number, z: number, r: number, delta: number): void {
  const prev = threats.get(id);
  let vx = 0;
  let vz = 0;
  if (prev && prev.frame === frame - 1 && delta > 0) {
    vx = (x - prev.x1) / delta;
    vz = (z - prev.z1) / delta;
    if (Math.hypot(vx, vz) > 40) vx = vz = 0;
  }
  report(id, width, length, x, z, r, vx, vz, delta);
}

const TRAILER_W = 2.1;
const TRAILER_L = 5.4;

/** Call once per frame. `delta` = real (unclamped) frame time */
export function updateCarThreats(
  delta: number,
  objects: SceneObject[],
  drivingCarId: string | null,
  own: DriftFxFrameData,
  remoteCars: Map<string, RemoteCarLiveState> | undefined
): void {
  frame++;
  if (drivingCarId && own.active) {
    report(drivingCarId, own.carWidth, own.carLength, own.carX, own.carZ, own.rotY, own.vx, own.vz, delta);
  }
  if (remoteCars && remoteCars.size > 0) {
    const now = performance.now();
    for (const rc of remoteCars.values()) {
      const age = now - rc.lastUpdateMs;
      if (rc.carId === drivingCarId || age > REMOTE_STALE_MS) continue;
      let spec = null;
      for (let i = 0; i < objects.length; i++) {
        if (objects[i].id === rc.carId) {
          spec = CATALOG[objects[i].kind];
          break;
        }
      }
      if (!spec) continue;
      const lead = Math.min(age / 1000, MAX_EXTRAPOLATION_S);
      report(
        rc.carId, spec.width, spec.length,
        rc.targetX + rc.vx * lead, rc.targetZ + rc.vz * lead, rc.targetRotY,
        rc.vx, rc.vz, delta
      );
    }
  }
  const b = bogdanRuntime;
  if (b.bogdanId && (b.phase === 'driving_to_track' || b.phase === 'returning')) {
    const spec = CATALOG.bmw_f11_laweta;
    reportMeasured(b.bogdanId, spec.width, spec.length, b.bx, b.bz, b.bRotY, delta);
    reportMeasured('bogdan-trailer', TRAILER_W, TRAILER_L, b.trailerDeckX, b.trailerDeckZ, b.trailerWorldYaw, delta);
  }
  for (const t of threats.values()) if (t.frame !== frame) threats.delete(t.id);
}

/**
 * Did a car touch a figure that moved from (px, pz) to (x, z) during the last frame?
 * Writes the strongest contact into `out` (a hit wins over a push, a faster car over a slower one).
 */
export function detectCarContact(
  px: number, pz: number, x: number, z: number, radius: number, out: CarContact
): void {
  out.kind = 'none';
  out.carSpeed = 0;
  for (const t of threats.values()) {
    const speed = Math.hypot(t.vx, t.vz);
    if (speed < PUSH_MIN_SPEED) continue;
    const hw = t.hw + radius;
    const hl = t.hl + radius;
    // Figure's path in the car's frame (local +X = (cos, -sin), +Z = (sin, cos))
    const c0 = Math.cos(t.r0);
    const s0 = Math.sin(t.r0);
    const c1 = Math.cos(t.r1);
    const s1 = Math.sin(t.r1);
    const ax = (px - t.x0) * c0 - (pz - t.z0) * s0;
    const az = (px - t.x0) * s0 + (pz - t.z0) * c0;
    const bx = (x - t.x1) * c1 - (z - t.z1) * s1;
    const bz = (x - t.x1) * s1 + (z - t.z1) * c1;

    let nx = 0; // local normal of the side that touched
    let nz = 0;
    let lx = ax; // local contact point
    if (Math.abs(ax) < hw && Math.abs(az) < hl) {
      if (hw - Math.abs(ax) < hl - Math.abs(az)) nx = Math.sign(ax) || 1;
      else nz = Math.sign(az) || 1;
    } else {
      // Slab test of the segment against the rectangle
      const dx = bx - ax;
      const dz = bz - az;
      let tIn = 0;
      let tOut = 1;
      if (Math.abs(dx) < 1e-9) {
        if (Math.abs(ax) >= hw) continue;
      } else {
        const tn = (-Math.sign(dx) * hw - ax) / dx;
        const tf = (Math.sign(dx) * hw - ax) / dx;
        if (tn >= tIn) {
          tIn = tn;
          nx = -Math.sign(dx);
        }
        if (tf < tOut) tOut = tf;
      }
      if (Math.abs(dz) < 1e-9) {
        if (Math.abs(az) >= hl) continue;
      } else {
        const tn = (-Math.sign(dz) * hl - az) / dz;
        const tf = (Math.sign(dz) * hl - az) / dz;
        if (tn >= tIn) {
          tIn = tn;
          nx = 0;
          nz = -Math.sign(dz);
        }
        if (tf < tOut) tOut = tf;
      }
      if (tIn >= tOut || (nx === 0 && nz === 0)) continue;
      lx = ax + dx * tIn;
    }

    // Is this side of the car moving into the figure? Walking into a passing door is not a hit
    const lvx = t.vx * c1 - t.vz * s1;
    const lvz = t.vx * s1 + t.vz * c1;
    const into = lvx * nx + lvz * nz;
    const hit = speed >= HIT_MIN_SPEED && into > speed * 0.3;
    if (hit) {
      if (out.kind === 'hit' && speed <= out.carSpeed) continue;
      // Along the car's motion, sideways when clipped by a corner
      const lat = Math.max(-1, Math.min(1, lx / hw)) * 0.45;
      const dx = t.vx / speed + c1 * lat;
      const dz = t.vz / speed - s1 * lat;
      const len = Math.hypot(dx, dz) || 1;
      out.kind = 'hit';
      out.carId = t.id;
      out.carSpeed = speed;
      out.dx = dx / len;
      out.dz = dz / len;
    } else if (out.kind === 'none') {
      // Out through the nearest side (measured where both are now)
      if (Math.abs(bx) >= hw || Math.abs(bz) >= hl) continue;
      const outX = hw - Math.abs(bx);
      const outZ = hl - Math.abs(bz);
      let ox = 0;
      let oz = 0;
      if (outX < outZ) ox = (Math.sign(bx) || 1) * outX;
      else oz = (Math.sign(bz) || 1) * outZ;
      out.kind = 'push';
      out.carId = t.id;
      out.carSpeed = speed;
      out.dx = ox * c1 + oz * s1;
      out.dz = -ox * s1 + oz * c1;
    }
  }
}

function insideRect(x: number, z: number, cx: number, cz: number, r: number, hw: number, hl: number): boolean {
  const c = Math.cos(r);
  const s = Math.sin(r);
  const dx = x - cx;
  const dz = z - cz;
  return Math.abs(dx * c - dz * s) < hw && Math.abs(dx * s + dz * c) < hl;
}

/** Is there any car (parked or driven, trailer included) within `radius` of the point? */
export function isInsideAnyCar(
  x: number, z: number, radius: number,
  objects: SceneObject[],
  remoteCars: Map<string, RemoteCarLiveState> | undefined
): boolean {
  for (const t of threats.values()) {
    if (insideRect(x, z, t.x1, t.z1, t.r1, t.hw + radius, t.hl + radius)) return true;
  }
  for (const o of objects) {
    const spec = CATALOG[o.kind];
    if (spec.category !== 'car' || threats.has(o.id)) continue;
    const rc = remoteCars?.get(o.id);
    const cx = rc ? rc.targetX : o.x;
    const cz = rc ? rc.targetZ : o.z;
    const r = rc ? rc.targetRotY : o.rotationY;
    if (insideRect(x, z, cx, cz, r, spec.width / 2 + radius, spec.length / 2 + radius)) return true;
    if (o.kind === 'bmw_f11_laweta') {
      const b = bogdanRuntime;
      if (insideRect(x, z, b.trailerDeckX, b.trailerDeckZ, b.trailerWorldYaw, TRAILER_W / 2 + radius, TRAILER_L / 2 + radius)) {
        return true;
      }
    }
  }
  return false;
}

const probe: [number, number] = [0, 0];

/** How far one can go from (x, z) along a unit direction before touching a wall (m, up to `max`) */
export function freeDistance(x: number, z: number, dx: number, dz: number, max: number, radius: number, gate: boolean): number {
  const STEP = 0.3;
  for (let d = STEP; d <= max; d += STEP) {
    const qx = x + dx * d;
    const qz = z + dz * d;
    clampWalkthroughPosition(qx, qz, radius, gate, probe);
    if (Math.abs(probe[0] - qx) + Math.abs(probe[1] - qz) > 1e-4) return d - STEP;
  }
  return max;
}

/** Nearest spot to stand up on: no car, no wall, and not on the other side of a wall */
export function findStandSpot(
  x: number, z: number, radius: number, gate: boolean,
  objects: SceneObject[],
  remoteCars: Map<string, RemoteCarLiveState> | undefined,
  out: [number, number]
): void {
  clampWalkthroughPosition(x, z, radius, gate, out);
  const sx = out[0];
  const sz = out[1];
  if (!isInsideAnyCar(sx, sz, radius, objects, remoteCars)) return;
  for (let r = 0.6; r <= 6; r += 0.6) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      if (isInsideAnyCar(sx + dx * r, sz + dz * r, radius, objects, remoteCars)) continue;
      if (freeDistance(sx, sz, dx, dz, r + 0.3, radius, gate) < r) continue;
      out[0] = sx + dx * r;
      out[1] = sz + dz * r;
      return;
    }
  }
}
