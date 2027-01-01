/**
 * "Lakiernia": a paint shop built in a shipping container on the lawn across the concrete lane from the gate.
 * Holds its placement, collision walls and the small store shared by the 3D scene and the HUD.
 * Imported by geometry.ts, so this module must only import types from it.
 */
import type { WallBox2D } from './geometry';
import type { PaintFinish } from './paintFinish';
import { ALL_PROPERTIES, type GarageProperty } from '../haliniarstwo/properties';
import { isHaliniarstwoOn } from '../haliniarstwo/enabled';

/** The mouth faces +X (towards the hall), the container runs back towards -X */
export const PAINT_CONTAINER = {
  mouthX: -20.0,
  centerZ: 7.25,
  /** East edge of the lawn ("Trawnik przy magazynie wschodnim"): the paved driveway runs from here to the mouth */
  drivewayX: -18.0,
  length: 9.0,
  /** Clear width: more than the diagonal of any player car (up to 5.08 m, the Range Rover), so it can't wedge across the walls */
  innerWidth: 5.3,
  height: 3.0,
} as const;

const BACK_X = PAINT_CONTAINER.mouthX - PAINT_CONTAINER.length;
const HALF_W = PAINT_CONTAINER.innerWidth / 2;
/** Collision thickness, also covers the doors folded back along the side walls */
const WALL = 0.25;
const MAIN_BAY = { backX: BACK_X, mouthX: PAINT_CONTAINER.mouthX, centerZ: PAINT_CONTAINER.centerZ, innerWidth: PAINT_CONTAINER.innerWidth };

export const PAINT_CONTAINER_OBSTACLES: WallBox2D[] = [
  { xMin: BACK_X - WALL, xMax: BACK_X, zMin: PAINT_CONTAINER.centerZ - HALF_W - WALL, zMax: PAINT_CONTAINER.centerZ + HALF_W + WALL, name: 'Lakiernia (tył)' },
  { xMin: BACK_X, xMax: PAINT_CONTAINER.mouthX, zMin: PAINT_CONTAINER.centerZ - HALF_W - WALL, zMax: PAINT_CONTAINER.centerZ - HALF_W, name: 'Lakiernia (ściana wschodnia)' },
  { xMin: BACK_X, xMax: PAINT_CONTAINER.mouthX, zMin: PAINT_CONTAINER.centerZ + HALF_W, zMax: PAINT_CONTAINER.centerZ + HALF_W + WALL, name: 'Lakiernia (ściana zachodnia)' },
];

/** Everything paved on the lawn: the driveway and the container floor */
export const PAINT_PAD_RECT = {
  xMin: BACK_X,
  xMax: PAINT_CONTAINER.drivewayX,
  zMin: PAINT_CONTAINER.centerZ - HALF_W - WALL,
  zMax: PAINT_CONTAINER.centerZ + HALF_W + WALL,
} as const;

/** The bay a car centred at (x, z) stands in, ours or one by another hall; null = none */
function bayAt(x: number, z: number): { backX: number; mouthX: number; centerZ: number; innerWidth: number } | null {
  const within = (b: { backX: number; mouthX: number; centerZ: number; innerWidth: number }): boolean =>
    x > b.backX && x < b.mouthX && Math.abs(z - b.centerZ) < b.innerWidth / 2;
  return within(MAIN_BAY) ? MAIN_BAY : EXTRA_PAINT_BAYS.find(within) ?? null;
}

/**
 * Where the driver steps out: the first candidate that doesn't end up behind a container wall
 * (the generic collision push would otherwise move it to the outer side).
 */
export function pickPaintBayExit(
  carX: number,
  carZ: number,
  candidates: ReadonlyArray<[number, number]>
): [number, number] {
  const bay = bayAt(carX, carZ);
  if (!bay) return candidates[0];
  const margin = 0.2;
  const zMin = bay.centerZ - bay.innerWidth / 2 + margin;
  const zMax = bay.centerZ + bay.innerWidth / 2 - margin;
  const free = candidates.find(([x, z]) => x >= bay.backX + margin && z >= zMin && z <= zMax);
  if (free) return free;
  const [x, z] = candidates[0];
  return [Math.max(bay.backX + margin, x), Math.max(zMin, Math.min(zMax, z))];
}

/** Paint booth bay placement outside any non-main large hall (`hala_duza`) */
export interface ExtraPaintBay {
  propertyId: string;
  mouthX: number;
  backX: number;
  centerZ: number;
  length: number;
  innerWidth: number;
  height: number;
}

/**
 * Mouth (x) and middle (z) of the container of each large hall. Picked by measurement so that it overlaps no
 * building, gate or the 8 m in front of one, with room to drive in from +X. Redo after moving a hall
 */
const BAY_SPOTS: Record<string, [number, number]> = {
'hala-smardzow-extra-3': [-97.5, 144.5],
  'hala-smardzow-extra-4': [-74, 226.5],
  'hala-fabryczna-1': [-8949, 5721],
  'hala-fabryczna-2': [-8791.5, 5758],
  'hala-fabryczna-3': [-8785.5, 5453.5],
  'hala-krzyki-1': [-6780.5, 623.5],
  'hala-krzyki-2': [-6746, 652],
  'hala-krzyki-3': [-6924, 664],
  'hala-bielany-1': [-1421, 7130.5],
  'hala-bielany-2': [-1473.5, 7103.5],
  'hala-bielany-3': [-1495, 7452.5],
};

export function extraPaintBayOf(p: GarageProperty): ExtraPaintBay | null {
  const spot = BAY_SPOTS[p.id];
  if (!spot || !isHaliniarstwoOn()) return null;
  const length = PAINT_CONTAINER.length;
  const [mouthX, centerZ] = spot;
  return {
    propertyId: p.id,
    mouthX,
    backX: mouthX - length,
    centerZ,
    length,
    innerWidth: PAINT_CONTAINER.innerWidth,
    height: PAINT_CONTAINER.height,
  };
}

export const EXTRA_PAINT_BAYS: readonly ExtraPaintBay[] = ALL_PROPERTIES
  .filter((p) => p.kind === 'hala_duza' && !p.isMainHall)
  .flatMap((p) => extraPaintBayOf(p) ?? []);

/**
 * Is a car centred at (x, z) parked in the bay? `inside` = already counted as inside,
 * which widens the range so the panel doesn't flicker at the threshold.
 */
export function isCarInPaintBay(x: number, z: number, inside: boolean): boolean {
  const mouthMargin = inside ? 0.7 : 1.3;
  if (x > BACK_X && x < PAINT_CONTAINER.mouthX - mouthMargin && Math.abs(z - PAINT_CONTAINER.centerZ) < HALF_W) {
    return true;
  }
  for (const b of EXTRA_PAINT_BAYS) {
    if (x > b.backX && x < b.mouthX - mouthMargin && Math.abs(z - b.centerZ) < b.innerWidth / 2) {
      return true;
    }
  }
  return false;
}

/** Keeps the chase camera between the walls while the followed car is in the container */
export function clampCameraToPaintBay(carX: number, carZ: number, cam: { x: number; z: number }): void {
  const bay = bayAt(carX, carZ);
  if (!bay) return;
  const margin = 0.25;
  const half = bay.innerWidth / 2 - margin;
  cam.x = Math.max(cam.x, bay.backX + margin);
  cam.z = Math.max(bay.centerZ - half, Math.min(bay.centerZ + half, cam.z));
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
  // Driving out (or getting out) without confirming leaves the old paint
  if (paintPreview?.carId !== id) paintPreview = null;
  listeners.forEach((fn) => fn());
}

export function subscribePaintBay(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// --- Paint being tried on: seen only here until confirmed, so it is neither saved nor sent to other players ---
export interface PaintPreview {
  carId: string;
  color: string;
  finish: PaintFinish;
}
let paintPreview: PaintPreview | null = null;

export function getPaintPreview(): PaintPreview | null {
  return paintPreview;
}

export function setPaintPreview(preview: PaintPreview | null): void {
  if (paintPreview === preview) return;
  paintPreview = preview;
  listeners.forEach((fn) => fn());
}

/** One-way request from the HUD to the scene: puff of paint mist in the given colour */
export const paintMistRequest = { seq: 0, color: '#ffffff' };

export function requestPaintMist(color: string): void {
  paintMistRequest.seq += 1;
  paintMistRequest.color = color;
}

// --- "Auto naprawione": a short notice for the driver whose car the paint shop just repaired ---
const REPAIR_NOTICE_MS = 3000;
let repairedCarId: string | null = null;
let repairTimer: ReturnType<typeof setTimeout> | undefined;

export function getPaintBayRepairedCarId(): string | null {
  return repairedCarId;
}

export function announcePaintBayRepair(carId: string): void {
  clearTimeout(repairTimer);
  repairedCarId = carId;
  listeners.forEach((fn) => fn());
  repairTimer = setTimeout(() => {
    repairedCarId = null;
    listeners.forEach((fn) => fn());
  }, REPAIR_NOTICE_MS);
}
