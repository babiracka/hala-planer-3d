/**
 * "Lakiernia": a paint shop built in a shipping container on the yard, north-east of the gate.
 * Holds its placement, collision walls and the small store shared by the 3D scene and the HUD.
 * Imported by geometry.ts, so this module must only import types from it.
 */
import type { WallBox2D } from './geometry';

/** The mouth faces +X (towards the hall), the container runs back towards -X */
export const PAINT_CONTAINER = {
  mouthX: -15.5,
  centerZ: -2.5,
  length: 9.0,
  /** Clear width: widest car (~2.1 m with mirrors) plus about 1 m on each side */
  innerWidth: 4.0,
  height: 3.0,
} as const;

const BACK_X = PAINT_CONTAINER.mouthX - PAINT_CONTAINER.length;
const HALF_W = PAINT_CONTAINER.innerWidth / 2;
/** Collision thickness, also covers the doors folded back along the side walls */
const WALL = 0.25;

export const PAINT_CONTAINER_OBSTACLES: WallBox2D[] = [
  { xMin: BACK_X - WALL, xMax: BACK_X, zMin: PAINT_CONTAINER.centerZ - HALF_W - WALL, zMax: PAINT_CONTAINER.centerZ + HALF_W + WALL, name: 'Lakiernia (tył)' },
  { xMin: BACK_X, xMax: PAINT_CONTAINER.mouthX, zMin: PAINT_CONTAINER.centerZ - HALF_W - WALL, zMax: PAINT_CONTAINER.centerZ - HALF_W, name: 'Lakiernia (ściana wschodnia)' },
  { xMin: BACK_X, xMax: PAINT_CONTAINER.mouthX, zMin: PAINT_CONTAINER.centerZ + HALF_W, zMax: PAINT_CONTAINER.centerZ + HALF_W + WALL, name: 'Lakiernia (ściana zachodnia)' },
];

/**
 * Is a car centred at (x, z) parked in the bay? `inside` = already counted as inside,
 * which widens the range so the panel doesn't flicker at the threshold.
 */
export function isCarInPaintBay(x: number, z: number, inside: boolean): boolean {
  const mouthMargin = inside ? 0.7 : 1.3;
  return x > BACK_X && x < PAINT_CONTAINER.mouthX - mouthMargin && Math.abs(z - PAINT_CONTAINER.centerZ) < HALF_W;
}

/** Keeps the chase camera between the walls while the followed car is in the container */
export function clampCameraToPaintBay(carX: number, carZ: number, cam: { x: number; z: number }): void {
  if (carX <= BACK_X || carX >= PAINT_CONTAINER.mouthX || Math.abs(carZ - PAINT_CONTAINER.centerZ) >= HALF_W) return;
  const margin = 0.25;
  cam.x = Math.max(cam.x, BACK_X + margin);
  cam.z = Math.max(PAINT_CONTAINER.centerZ - HALF_W + margin, Math.min(PAINT_CONTAINER.centerZ + HALF_W - margin, cam.z));
}

// --- Store: which locally driven car stands in the bay (null = none) ---
let bayCarId: string | null = null;
const listeners = new Set<() => void>();

export function getPaintBayCarId(): string | null {
  return bayCarId;
}

export function setPaintBayCarId(id: string | null): void {
  if (bayCarId === id) return;
  bayCarId = id;
  listeners.forEach((fn) => fn());
}

export function subscribePaintBay(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** One-way request from the HUD to the scene: puff of paint mist in the given colour */
export const paintMistRequest = { seq: 0, color: '#ffffff' };

export function requestPaintMist(color: string): void {
  paintMistRequest.seq += 1;
  paintMistRequest.color = color;
}
