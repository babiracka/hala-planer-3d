import * as THREE from 'three';
import type { ObjectKind } from '../types';

/** Smoothed camera behind a car; `ready` false = jump straight to its place on the next step */
export interface ChaseCamera {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  ready: boolean;
}

export function createChaseCamera(): ChaseCamera {
  return { pos: new THREE.Vector3(), look: new THREE.Vector3(), ready: false };
}

export interface ChaseTarget {
  kind: ObjectKind;
  height: number;
  x: number;
  groundY: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  /** Player turning the view (rad) */
  lookYaw: number;
  insideHall: boolean;
}

export function stepChaseCamera(cam: ChaseCamera, t: ChaseTarget, dt: number): void {
  const sinR = Math.sin(t.rotY);
  const cosR = Math.cos(t.rotY);
  const speed = Math.hypot(t.vx, t.vz);

  // Blend chase heading smoothly toward velocity vector while drifting so you see the sideways angle!
  let yaw = t.rotY;
  if (speed > 2.2 && t.vx * sinR + t.vz * cosR > 0.2) {
    const velYaw = Math.atan2(t.vx, t.vz);
    const delta = Math.atan2(Math.sin(velYaw - t.rotY), Math.cos(velYaw - t.rotY));
    yaw += delta * Math.min(0.62, (speed - 2.2) / 10);
  }
  yaw += t.lookYaw;

  const tow = t.kind === 'bmw_f11_laweta';
  const dist = tow ? 10.6 : t.insideHall ? 4.35 : 5.65;
  const px = t.x - Math.sin(yaw) * dist;
  // A tall car would hide the road ahead: look over its roof
  const lift = Math.max(0, t.height - 1.7) * 1.8;
  const py = t.groundY + lift + (tow ? 3.0 : t.insideHall ? 1.95 : 2.35);
  const pz = t.z - Math.cos(yaw) * dist;
  const lx = t.x + sinR * 1.4;
  const ly = t.groundY + Math.max(0.75, t.height * 0.65);
  const lz = t.z + cosR * 1.4;

  const { pos, look } = cam;
  if (!cam.ready) {
    pos.set(px, py, pz);
    look.set(lx, ly, lz);
    cam.ready = true;
    return;
  }
  // Above ~60 km/h the camera rides along with the extra speed, so the car can't run away from it
  const ride = Math.max(0, 1 - 17 / Math.max(speed, 1)) * dt;
  pos.x += t.vx * ride;
  pos.z += t.vz * ride;
  look.x += t.vx * ride;
  look.z += t.vz * ride;
  const posAlpha = 1 - Math.exp(-8.5 * dt);
  const lookAlpha = 1 - Math.exp(-12.0 * dt);
  pos.x += (px - pos.x) * posAlpha;
  pos.y += (py - pos.y) * posAlpha;
  pos.z += (pz - pos.z) * posAlpha;
  look.x += (lx - look.x) * lookAlpha;
  look.y += (ly - look.y) * lookAlpha;
  look.z += (lz - look.z) * lookAlpha;
}
