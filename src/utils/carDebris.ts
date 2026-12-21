import * as THREE from 'three';
import { getGroundY } from './geometry';

/**
 * Tiny rigid-body integrator for detached car parts (no physics library).
 *
 * Each body is a box (the part's bounds) around its centre of mass: gravity, semi-implicit
 * Euler, and per-corner ground contact impulses (restitution + Coulomb friction) against
 * getGroundY. Bodies fall asleep once they settle. At most MAX_ACTIVE_DEBRIS are visible;
 * spawning more hides the oldest. Objects are owned by the car rig that spawned them —
 * this module only moves them and never disposes anything.
 *
 * Zero allocations per frame: all scratch vectors are module-level.
 */

export const MAX_ACTIVE_DEBRIS = 40;

const GRAVITY = 9.81;
const RESTITUTION = 0.28;
const FRICTION = 0.55;
const MAX_SUBSTEP = 1 / 120;
const MAX_FRAME_DT = 1 / 20;
const SLEEP_LIN = 0.18;
const SLEEP_ANG = 0.35;
const SLEEP_TIME = 0.5;

export interface DebrisBody {
  /** The object being moved (its parent is the debris container) */
  obj: THREE.Object3D;
  /** Owner tag (car rig) so a car can recall / drop its own debris */
  owner: unknown;
  /** Centre of mass in the object's local frame */
  comLocal: THREE.Vector3;
  halfExtents: THREE.Vector3;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  /** Inverse principal inertia (box, unit mass) in body frame */
  invInertia: THREE.Vector3;
  sleepTimer: number;
  asleep: boolean;
  spawnOrder: number;
}

const bodies: DebrisBody[] = [];
let spawnCounter = 0;
let container: THREE.Group | null = null;
let awakeCount = 0;
/** Optional solid-wall test in the ground plane (hall walls, neighbouring buildings) */
let wallTest: ((x: number, z: number) => boolean) | null = null;

export function setDebrisWallTest(test: ((x: number, z: number) => boolean) | null): void {
  wallTest = test;
}

const _corner = new THREE.Vector3();
const _r = new THREE.Vector3();
const _vp = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _tmp2 = new THREE.Vector3();
const _invQ = new THREE.Quaternion();
const _dq = new THREE.Quaternion();
const _comWorld = new THREE.Vector3();
const _n = new THREE.Vector3(0, 1, 0);

/** Scene-level parent of all debris; set by the CarDebrisLayer component */
export function setDebrisContainer(group: THREE.Group | null): void {
  container = group;
}

export function getDebrisContainer(): THREE.Group | null {
  return container;
}

export function debrisAwakeCount(): number {
  return awakeCount;
}

export function debrisCount(): number {
  return bodies.length;
}

/**
 * Start simulating `obj`, which must already be a child of the debris container with its
 * current world pose. `comLocal` / `halfExtents` describe its bounds in its own frame.
 */
export function spawnDebris(
  obj: THREE.Object3D,
  owner: unknown,
  comLocal: THREE.Vector3,
  halfExtents: THREE.Vector3,
  vel: THREE.Vector3,
  angVel: THREE.Vector3
): void {
  removeDebris(obj);
  // Over the cap: the oldest piece disappears (stays owned by its car for a later repair)
  while (bodies.length >= MAX_ACTIVE_DEBRIS) {
    let oldest = 0;
    for (let i = 1; i < bodies.length; i++) {
      if (bodies[i].spawnOrder < bodies[oldest].spawnOrder) oldest = i;
    }
    bodies[oldest].obj.visible = false;
    bodies.splice(oldest, 1);
  }

  obj.updateMatrix();
  const hx = Math.max(0.03, halfExtents.x);
  const hy = Math.max(0.03, halfExtents.y);
  const hz = Math.max(0.03, halfExtents.z);
  const body: DebrisBody = {
    obj,
    owner,
    comLocal: comLocal.clone(),
    halfExtents: new THREE.Vector3(hx, hy, hz),
    pos: comLocal.clone().applyQuaternion(obj.quaternion).add(obj.position),
    quat: obj.quaternion.clone(),
    vel: vel.clone(),
    angVel: angVel.clone(),
    // Solid box inertia per unit mass: I = (b² + c²) / 3 for half-extents
    invInertia: new THREE.Vector3(3 / (hy * hy + hz * hz), 3 / (hx * hx + hz * hz), 3 / (hx * hx + hy * hy)),
    sleepTimer: 0,
    asleep: false,
    spawnOrder: spawnCounter++,
  };
  obj.visible = true;
  bodies.push(body);
}

/** Stop simulating an object (it stays where it is) */
export function removeDebris(obj: THREE.Object3D): boolean {
  for (let i = 0; i < bodies.length; i++) {
    if (bodies[i].obj === obj) {
      bodies.splice(i, 1);
      return true;
    }
  }
  return false;
}

/** Stop simulating everything spawned by `owner` */
export function removeDebrisOf(owner: unknown): void {
  for (let i = bodies.length - 1; i >= 0; i--) {
    if (bodies[i].owner === owner) bodies.splice(i, 1);
  }
}

export function isDebrisActive(obj: THREE.Object3D): boolean {
  for (let i = 0; i < bodies.length; i++) if (bodies[i].obj === obj) return true;
  return false;
}

/** world = R * diag(invI) * Rᵀ * v, written into `out` */
function applyInvInertia(b: DebrisBody, v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _invQ.copy(b.quat).invert();
  out.copy(v).applyQuaternion(_invQ);
  out.x *= b.invInertia.x;
  out.y *= b.invInertia.y;
  out.z *= b.invInertia.z;
  return out.applyQuaternion(b.quat);
}

function integrateBody(b: DebrisBody, dt: number): void {
  b.vel.y -= GRAVITY * dt;
  const prevX = b.pos.x;
  const prevZ = b.pos.z;
  b.pos.addScaledVector(b.vel, dt);

  // Walls: undo the blocked axis and bounce it back softly (the part's centre is the probe)
  if (wallTest && wallTest(b.pos.x, b.pos.z) && !wallTest(prevX, prevZ)) {
    if (!wallTest(b.pos.x, prevZ)) {
      b.pos.z = prevZ;
      b.vel.z *= -0.3;
    } else if (!wallTest(prevX, b.pos.z)) {
      b.pos.x = prevX;
      b.vel.x *= -0.3;
    } else {
      b.pos.x = prevX;
      b.pos.z = prevZ;
      b.vel.x *= -0.3;
      b.vel.z *= -0.3;
    }
    b.angVel.multiplyScalar(0.7);
  }

  // Light air drag on spin so tumbling settles
  b.angVel.multiplyScalar(Math.max(0, 1 - 0.25 * dt));
  const wl = b.angVel.length();
  if (wl > 1e-6) {
    _tmp.copy(b.angVel).divideScalar(wl);
    _dq.setFromAxisAngle(_tmp, wl * dt);
    b.quat.premultiply(_dq).normalize();
  }

  // Ground contact on the 8 box corners: push out of the deepest one, impulse on each
  let deepest = 0;
  for (let i = 0; i < 8; i++) {
    _corner
      .set(i & 1 ? b.halfExtents.x : -b.halfExtents.x, i & 2 ? b.halfExtents.y : -b.halfExtents.y, i & 4 ? b.halfExtents.z : -b.halfExtents.z)
      .applyQuaternion(b.quat)
      .add(b.pos);
    const pen = getGroundY(_corner.x, _corner.z) - _corner.y;
    if (pen > deepest) deepest = pen;
  }
  if (deepest <= 0) return;
  b.pos.y += deepest;

  let contacts = 0;
  for (let i = 0; i < 8; i++) {
    _r.set(i & 1 ? b.halfExtents.x : -b.halfExtents.x, i & 2 ? b.halfExtents.y : -b.halfExtents.y, i & 4 ? b.halfExtents.z : -b.halfExtents.z).applyQuaternion(b.quat);
    _corner.copy(_r).add(b.pos);
    if (_corner.y > getGroundY(_corner.x, _corner.z) + 0.01) continue;
    contacts++;
    // Contact point velocity v + ω × r
    _vp.copy(b.angVel).cross(_r).add(b.vel);
    const vn = _vp.y;
    if (vn >= 0) continue;

    // Normal impulse (unit mass): j = -(1+e) vn / (1 + n·((I⁻¹(r×n)) × r))
    _tmp.copy(_r).cross(_n);
    applyInvInertia(b, _tmp, _tmp2);
    _tmp2.cross(_r);
    const e = vn > -0.8 ? 0 : RESTITUTION; // no micro-bounces at rest
    const jn = (-(1 + e) * vn) / (1 + _tmp2.y);
    b.vel.y += jn;
    _tmp.copy(_r).cross(_n).multiplyScalar(jn);
    b.angVel.add(applyInvInertia(b, _tmp, _tmp2));

    // Friction impulse against the tangential slip, capped by μ·jn
    _vp.copy(b.angVel).cross(_r).add(b.vel);
    _vp.y = 0;
    const vt = _vp.length();
    if (vt > 1e-5) {
      _vp.divideScalar(vt); // tangent direction
      _tmp.copy(_r).cross(_vp);
      applyInvInertia(b, _tmp, _tmp2);
      _tmp2.cross(_r);
      const denom = 1 + _tmp2.dot(_vp);
      const jt = Math.min(vt / denom, FRICTION * jn);
      b.vel.addScaledVector(_vp, -jt);
      _tmp.copy(_r).cross(_vp).multiplyScalar(-jt);
      b.angVel.add(applyInvInertia(b, _tmp, _tmp2));
    }
  }
  if (contacts >= 3) {
    // Resting on a face: rolling resistance
    const k = Math.max(0, 1 - 4 * dt);
    b.angVel.multiplyScalar(k);
    b.vel.x *= k;
    b.vel.z *= k;
  }
}

function writeTransform(b: DebrisBody): void {
  // obj.position = com - q * comLocal
  _comWorld.copy(b.comLocal).applyQuaternion(b.quat);
  b.obj.position.copy(b.pos).sub(_comWorld);
  b.obj.quaternion.copy(b.quat);
}

/** Advance all awake debris; returns true when anything moved (for shadow / reflection refresh) */
export function stepDebris(frameDt: number): boolean {
  if (bodies.length === 0) {
    awakeCount = 0;
    return false;
  }
  const dt = Math.min(Math.max(frameDt, 0), MAX_FRAME_DT);
  if (dt <= 0) return false;
  const steps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
  const h = dt / steps;
  let awake = 0;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (b.asleep) continue;
    for (let s = 0; s < steps; s++) integrateBody(b, h);
    if (!Number.isFinite(b.pos.x + b.pos.y + b.pos.z)) {
      // Never let a numerical blow-up wander off: drop it on the ground where it started
      b.pos.copy(b.obj.position);
      b.vel.set(0, 0, 0);
      b.angVel.set(0, 0, 0);
      b.asleep = true;
    }
    writeTransform(b);
    if (b.vel.lengthSq() < SLEEP_LIN * SLEEP_LIN && b.angVel.lengthSq() < SLEEP_ANG * SLEEP_ANG) {
      b.sleepTimer += dt;
      if (b.sleepTimer >= SLEEP_TIME) {
        b.asleep = true;
        b.vel.set(0, 0, 0);
        b.angVel.set(0, 0, 0);
      }
    } else {
      b.sleepTimer = 0;
    }
    awake++;
  }
  awakeCount = awake;
  return awake > 0;
}

/** Dev aid: positions / sleep state of the simulated debris */
export function debugDebris(): Array<{ name: string; x: number; y: number; z: number; asleep: boolean; visible: boolean }> {
  return bodies.map((b) => ({
    name: b.obj.name,
    x: +b.pos.x.toFixed(2),
    y: +b.pos.y.toFixed(2),
    z: +b.pos.z.toFixed(2),
    asleep: b.asleep,
    visible: b.obj.visible,
  }));
}
