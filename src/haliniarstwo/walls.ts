/**
 * Solid walls of the rentable halls and blaszaki, and of the extra paint containers, for walkers, cars and the
 * view from behind a car. None of it exists in creative. The 3D shells (WorldProperties.tsx) share the dimensions.
 */
import type { WallBox2D } from '../utils/geometry';
import { boxContact, deeper, type CarContact } from '../utils/carContact';
import { EXTRA_PAINT_BAYS } from '../utils/paintContainer';
import { isHaliniarstwoOn } from './enabled';
import { ALL_PROPERTIES, isHallKind, type GarageProperty } from './properties';

export const SHELL_WALL_T = 0.28;
export const BAY_WALL_T = 0.22;
export const gateWidthOf = (p: GarageProperty): number => Math.min(p.width - 1.0, isHallKind(p.kind) ? 3.8 : 2.8);
export const gateHeightOf = (p: GarageProperty): number => Math.min(p.height - 0.55, isHallKind(p.kind) ? 3.2 : 2.3);

/** A wall box in the structure's own axes, with its middle and half sizes in the world */
export interface Piece extends WallBox2D {
  x: number;
  z: number;
  hw: number;
  hl: number;
}

export interface Structure {
  x: number;
  z: number;
  cos: number;
  sin: number;
  /** No part of it lies further than this from (x, z) along a world axis */
  reach: number;
  walls: readonly Piece[];
  /** Solid while the gates are closed */
  gate: Piece | null;
  /** Set for halls and blaszaki, not for paint containers */
  property: GarageProperty | null;
}

function structure(
  x: number, z: number, rotY: number, property: GarageProperty | null,
  walls: Array<[number, number, number, number]>, gate?: [number, number, number, number]
): Structure {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  let reach = 0;
  const piece = ([xMin, xMax, zMin, zMax]: [number, number, number, number]): Piece => {
    reach = Math.max(reach, Math.hypot(Math.max(-xMin, xMax), Math.max(-zMin, zMax)));
    const lx = (xMin + xMax) / 2;
    const lz = (zMin + zMax) / 2;
    return { xMin, xMax, zMin, zMax, name: property?.name ?? 'Lakiernia', x: x + lx * cos + lz * sin, z: z - lx * sin + lz * cos, hw: (xMax - xMin) / 2, hl: (zMax - zMin) / 2 };
  };
  const built = walls.map(piece);
  const door = gate ? piece(gate) : null;
  return { x, z, cos, sin, reach, walls: built, gate: door, property };
}

/** Back, two sides and the two front pillars beside the gate; the front is local -X */
function hall(p: GarageProperty): Structure {
  const l = p.length / 2;
  const w = p.width / 2;
  const g = gateWidthOf(p) / 2;
  const T = SHELL_WALL_T;
  return structure(p.x, p.z, p.rotationY, p, [
    [l - T, l, -w, w],
    [-l, l, -w, -w + T],
    [-l, l, w - T, w],
    [-l, -l + T, -w, -g],
    [-l, -l + T, g, w],
  ], [-l, -l + T, -g, g]);
}

export const STRUCTURES: readonly Structure[] = isHaliniarstwoOn() ? [
  ...ALL_PROPERTIES.filter((p) => !p.isMainHall && p.kind !== 'parking').map(hall),
  ...EXTRA_PAINT_BAYS.map((b) => {
    const l = b.length / 2;
    const w = b.innerWidth / 2;
    const T = BAY_WALL_T;
    return structure(b.mouthX - l, b.centerZ, 0, null, [
      [-l - T / 2, -l + T / 2, -w - T, w + T],
      [-l, l, -w - T, -w],
      [-l, l, w, w + T],
    ]);
  }),
] : [];

/** Deepest contact of a car with any of them, or null */
export function structureContact(x: number, z: number, rotY: number, width: number, length: number, gateOpen: boolean): CarContact | null {
  let best: CarContact | null = null;
  const car = Math.hypot(width, length) / 2;
  for (const s of STRUCTURES) {
    if (Math.abs(x - s.x) > s.reach + car || Math.abs(z - s.z) > s.reach + car) continue;
    const sin = Math.sin(rotY);
    const cos = Math.cos(rotY);
    for (const w of s.walls) best = deeper(best, boxContact(x, z, sin, cos, width / 2, length / 2, w.x, w.z, s.sin, s.cos, w.hw, w.hl));
    const g = gateOpen ? null : s.gate;
    if (g) best = deeper(best, boxContact(x, z, sin, cos, width / 2, length / 2, g.x, g.z, s.sin, s.cos, g.hw, g.hl));
  }
  return best;
}

/** A car inside a rented building is watched from inside it (or through its gate): keeps the lens within the shell */
export function clampCameraToProperty(carX: number, carZ: number, floorY: number, cam: { x: number; y: number; z: number }): void {
  for (const s of STRUCTURES) {
    const p = s.property;
    if (!p || Math.abs(carX - s.x) > s.reach || Math.abs(carZ - s.z) > s.reach) continue;
    const dx = carX - s.x;
    const dz = carZ - s.z;
    if (Math.abs(dx * s.cos - dz * s.sin) >= p.length / 2 || Math.abs(dx * s.sin + dz * s.cos) >= p.width / 2) continue;
    const margin = SHELL_WALL_T + 0.15;
    const ex = cam.x - s.x;
    const ez = cam.z - s.z;
    let lx = ex * s.cos - ez * s.sin;
    let lz = ex * s.sin + ez * s.cos;
    const throughGate = lx < -p.length / 2 + margin && Math.abs(lz) < gateWidthOf(p) / 2 - 0.15;
    if (!throughGate) lx = Math.max(-p.length / 2 + margin, Math.min(p.length / 2 - margin, lx));
    lz = Math.max(-p.width / 2 + margin, Math.min(p.width / 2 - margin, lz));
    cam.x = s.x + lx * s.cos + lz * s.sin;
    cam.z = s.z - lx * s.sin + lz * s.cos;
    cam.y = Math.min(cam.y, floorY + (throughGate ? gateHeightOf(p) : p.height) - 0.2);
    return;
  }
}
