import * as THREE from 'three';
import { HALL } from '../types';
import { getGroundY } from './geometry';
import { clampCameraToProperty } from '../haliniarstwo/walls';

/** Limits of the player's own turning of the view from behind (rad, distance factor) */
export const TILT_MIN = -0.45;
export const TILT_MAX = 1.15;
export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 2.4;
const ELEVATION_MIN = -0.12;
const ELEVATION_MAX = 1.35;
/** Kept between the camera and the road or a hall wall (m) */
const MARGIN = 0.25;

/**
 * Smoothed camera behind a car; `ready` false = jump straight to its place on the next step.
 * `pos` / `look` only follow the car; the player's turning is an orbit on top, so a quick swing never
 * cuts through the car. Render from `eye` to `target`.
 */
export interface ChaseCamera {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  eye: THREE.Vector3;
  target: THREE.Vector3;
  /** Looking from higher (+) or lower (-) than usual (rad) */
  tilt: number;
  /** Distance factor, 1 = usual */
  zoom: number;
  ready: boolean;
}

export function createChaseCamera(): ChaseCamera {
  return {
    pos: new THREE.Vector3(), look: new THREE.Vector3(), eye: new THREE.Vector3(), target: new THREE.Vector3(),
    tilt: 0, zoom: 1, ready: false,
  };
}

export interface ChaseTarget {
  /** Pulling the trailer: further back and higher */
  towing: boolean;
  height: number;
  x: number;
  groundY: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  /** Further back for now, on top of the player's own zoom (1 = no) */
  pull?: number;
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

  const dist = t.towing ? 13.5 : t.insideHall ? 4.35 : 5.65;
  const px = t.x - Math.sin(yaw) * dist;
  // A tall car would hide the road ahead: look over its roof
  const lift = Math.max(0, t.height - 1.7) * 1.8;
  const py = t.groundY + lift + (t.towing ? 4.6 : t.insideHall ? 1.95 : 2.35);
  const pz = t.z - Math.cos(yaw) * dist;
  const lx = t.x + sinR * 1.4;
  const ly = t.groundY + Math.max(0.75, t.height * 0.65);
  const lz = t.z + cosR * 1.4;

  const { pos, look } = cam;
  if (!cam.ready) {
    pos.set(px, py, pz);
    look.set(lx, ly, lz);
    cam.ready = true;
    orbit(cam, t);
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
  orbit(cam, t);
}

/** Turns the followed place round the car as the player asked, then keeps it above the road and in the hall */
function orbit(cam: ChaseCamera, t: ChaseTarget): void {
  const { pos, look, eye, target } = cam;
  const pivotY = t.groundY + Math.max(0.75, t.height * 0.65);
  const ox = pos.x - t.x;
  const oy = pos.y - pivotY;
  const oz = pos.z - t.z;
  const flat = Math.hypot(ox, oz);
  const radius = Math.hypot(flat, oy) * cam.zoom * (t.pull ?? 1);
  const base = Math.atan2(oy, flat);
  const elevation = cam.tilt === 0 ? base : Math.max(ELEVATION_MIN, Math.min(ELEVATION_MAX, base + cam.tilt));
  const heading = Math.atan2(ox, oz) + t.lookYaw;
  const reach = radius * Math.cos(elevation);
  eye.set(t.x + Math.sin(heading) * reach, pivotY + radius * Math.sin(elevation), t.z + Math.cos(heading) * reach);

  // The point ahead of the car matters only when looking forward; from the side or front, look at the car
  const ahead = Math.max(0, Math.cos(t.lookYaw));
  target.set(t.x + (look.x - t.x) * ahead, look.y, t.z + (look.z - t.z) * ahead);

  if (t.insideHall) keepInHall(eye, t.x, t.z);
  clampCameraToProperty(t.x, t.z, t.groundY, eye);
  eye.y = Math.max(eye.y, getGroundY(eye.x, eye.z, t.groundY) + MARGIN);
}

/** The deeper into an opening, the further the camera may stand beyond the wall: no jump at the edges */
const roomThrough = (z: number, min: number, max: number) => Math.max(0, Math.min(z - min, max - z)) * 8;

/** A car in the hall is watched from inside it: no looking through the outer walls or the partitions */
function keepInHall(eye: THREE.Vector3, carX: number, carZ: number): void {
  if (carX < 0 || carX > HALL.LENGTH || carZ < 0 || carZ > HALL.WIDTH) return;
  const wantX = eye.x;
  const wantZ = eye.z;
  // Out through the gate is fine: that is where the car came from
  eye.x = Math.max(MARGIN - roomThrough(eye.z, HALL.GATE_Z_MIN, HALL.GATE_Z_MAX), Math.min(HALL.LENGTH - MARGIN, eye.x));
  eye.z = Math.max(MARGIN, Math.min(HALL.WIDTH - MARGIN, eye.z));
  for (const p of HALL.PARTITIONS) {
    const room = roomThrough(eye.z, p.gapMin, p.gapMax) - MARGIN;
    if (carX >= p.xMax) eye.x = Math.max(eye.x, p.xMax - room);
    else if (carX <= p.xMin) eye.x = Math.min(eye.x, p.xMin + room);
  }
  // Pushed closer by a wall: go up instead, to still see the whole car
  eye.y = Math.min(HALL.HEIGHT - MARGIN, eye.y + Math.hypot(wantX - eye.x, wantZ - eye.z) * 0.35);
}
