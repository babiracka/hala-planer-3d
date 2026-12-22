import * as THREE from 'three';
import { HALL } from '../types';
import { freeDistance } from './carHitDetection';
import { getGroundY } from './geometry';
import { cancelGesture, currentGesture, gestureDef, localEyeHeight, localMoves, type GestureDef } from './playerMoves';
import { isBlocked } from './walkCollision';

/**
 * Our own gesture is watched from outside: the camera glides out of the eyes and back. The rest of
 * the walkthrough keeps treating the camera as the eyes, so every frame goes
 * `restoreEye` -> walk as usual -> `applyGestureCamera`. Whoever needs the player's place in between
 * (presence, the first-person body) asks `getGestureEye`.
 */

const BLEND_S = 0.4;
/** Closer than this to a wall or a car is not worth looking from (m) */
const MIN_ROOM = 1.5;
/** Tried in order, relative to the gesture's own angle */
const TURNS = [0, 0.35, -0.35, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9, 2.5, -2.5, Math.PI];

const view = {
  active: false,
  startMs: 0,
  /** 0 = in the eyes, 1 = outside */
  w: 0,
  eye: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
  dirX: 0,
  dirZ: 1,
  dist: 2,
  lookY: 1,
};
const _pos = new THREE.Vector3();
const _look = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

/** Our eyes while the camera is outside, else null */
export function getGestureEye(): { eye: THREE.Vector3; quat: THREE.Quaternion } | null {
  return view.active ? view : null;
}

export function restoreEye(camera: THREE.Camera): void {
  if (!view.active) return;
  camera.position.copy(view.eye);
  camera.quaternion.copy(view.quat);
}

/** Straight back into the eyes: sat down, got into a car, was hit, left the walkthrough */
export function endGestureView(camera: THREE.Camera): void {
  restoreEye(camera);
  view.active = false;
  view.w = 0;
  cancelGesture();
}

function roomTowards(x: number, z: number, dx: number, dz: number, max: number, gate: boolean, things: boolean): number {
  const walls = freeDistance(x, z, dx, dz, max, 0.25, gate);
  if (things) for (let d = 0.3; d <= walls; d += 0.3) if (isBlocked(x + dx * d, z + dz * d, 0.15)) return d - 0.3;
  return walls;
}

function pickSide(def: GestureDef, x: number, z: number, facing: number, gate: boolean): void {
  // Past cars and furniture if possible, else at least not through a wall
  for (const things of [true, false]) {
    let best = 0;
    for (const turn of TURNS) {
      const a = facing + def.camAngle + turn;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const room = roomTowards(x, z, dx, dz, def.camDist, gate, things);
      if (room > best + 0.25) {
        best = room;
        view.dirX = dx;
        view.dirZ = dz;
        view.dist = room;
      }
    }
    if (best >= MIN_ROOM) return;
  }
}

/** After the walking step, with the camera at the eyes. `yaw` = camera heading */
export function applyGestureCamera(camera: THREE.Camera, dt: number, yaw: number, gate: boolean): void {
  const gesture = currentGesture();
  if (!gesture && !view.active) return;
  const { x, y, z } = camera.position;
  if (gesture && (!view.active || view.startMs !== localMoves.gestureStartMs)) {
    const def = gestureDef(gesture);
    view.startMs = localMoves.gestureStartMs;
    view.active = true;
    view.lookY = def.lookY;
    pickSide(def, x, z, yaw + Math.PI, gate);
  }
  view.w = Math.max(0, Math.min(1, view.w + (gesture ? dt : -dt) / BLEND_S));
  if (!gesture && view.w === 0) {
    view.active = false;
    return;
  }
  view.eye.copy(camera.position);
  view.quat.copy(camera.quaternion);

  const feet = y - localEyeHeight();
  _pos.set(x + view.dirX * view.dist, 0, z + view.dirZ * view.dist);
  _pos.y = Math.max(getGroundY(_pos.x, _pos.z), feet) + view.lookY + 0.45;
  if (_pos.x > 0 && _pos.x < HALL.LENGTH && _pos.z > 0 && _pos.z < HALL.WIDTH) _pos.y = Math.min(_pos.y, HALL.HEIGHT - 0.5);
  _look.set(x, feet + view.lookY, z);
  _quat.setFromRotationMatrix(_mat.lookAt(_pos, _look, _up));
  const e = view.w * view.w * (3 - 2 * view.w);
  camera.position.lerp(_pos, e);
  camera.quaternion.slerp(_quat, e);
}
