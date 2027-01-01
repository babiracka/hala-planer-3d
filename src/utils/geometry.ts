import { clampKartWalker } from './kartTracks';
import { clampToWorld, isInKrzywa, isOnSite } from '../city/bounds';
import { cityHeightAt, clampCityWalker } from '../city/cityWorld';
import { CATALOG, HALL, SceneObject, WallDistances } from '../types';
import {
  HALINA_CENTRE,
  HALINA_WALL_BOXES_CLOSED,
  HALINA_WALL_BOXES_OPEN,
  halinaToWorld,
  isNearHalina,
  isPositionInsideHalina,
  worldToHalina,
} from './halina';
import { PAINT_CONTAINER_OBSTACLES } from './paintContainer';
import { ALL_PROPERTIES, propertyById } from '../haliniarstwo/properties';
import { clampPoznanWalker, isInPoznan } from './poznanTrack';
import { TOR_KRZYWA_OBSTACLES } from './raceTrack';
import { SITE_BOUNDS, SITE_OBSTACLES } from './smardzowSite';

export interface WallBox2D {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  name: string;
}

/** Exterior drivable & walkable bounds: the whole walled Smardzów estate (51.029760, 17.069983 — pin from the owner's Maps link, inside our hall) + the road south of it.
 *  Compass orientation: -X = North (gate opens North onto the concrete lane), +X = South (trees, wall & Mikołaja Reja road),
 *  -Z = East (eastern continuation of our long hall & big NE hall), +Z = West (twin warehouses, gatehouse & main entrance).
 *  Real-world layout lives in ./smardzowSite.ts (OSM footprints + satellite imagery). */
export const YARD = {
  X_MIN: SITE_BOUNDS.X_MIN,
  X_MAX: SITE_BOUNDS.X_MAX,
  Z_MIN: SITE_BOUNDS.Z_MIN,
  Z_MAX: SITE_BOUNDS.Z_MAX,
  COORDS_LABEL: '51.029760°N, 17.069983°E',
} as const;

/** How far an object may be moved in the planner: over the estate, inside Halina, or within any rented hall/blaszak */
export function moveLimits(o: { x: number; z: number; propertyId?: string }): {
  X_MIN: number;
  X_MAX: number;
  Z_MIN: number;
  Z_MAX: number;
} {
  if (isPositionInsideHalina(o.x, o.z)) {
    const { x, z } = HALINA_CENTRE;
    return { X_MIN: x - 9, X_MAX: x + 9, Z_MIN: z - 9, Z_MAX: z + 9 };
  }
  const byId = o.propertyId ? propertyById(o.propertyId) : undefined;
  if (byId && !byId.isMainHall) {
    const pad = Math.max(byId.length, byId.width) * 0.65 + 16;
    return { X_MIN: byId.x - pad, X_MAX: byId.x + pad, Z_MIN: byId.z - pad, Z_MAX: byId.z + pad };
  }
  if (!isOnSite(o.x, o.z)) {
    const nearby = ALL_PROPERTIES.find(
      (p) => !p.isMainHall && Math.hypot(p.x - o.x, p.z - o.z) <= Math.max(p.length, p.width) + 28,
    );
    if (nearby) {
      const pad = Math.max(nearby.length, nearby.width) * 0.65 + 16;
      return {
        X_MIN: nearby.x - pad,
        X_MAX: nearby.x + pad,
        Z_MIN: nearby.z - pad,
        Z_MAX: nearby.z + pad,
      };
    }
    return { X_MIN: o.x - 25, X_MAX: o.x + 25, Z_MIN: o.z - 25, Z_MAX: o.z + 25 };
  }
  return YARD;
}

/** Our hall + southern building sits 80 cm above the surrounding Smardzów yard,
 *  connected along its entire north facade by a 3.0 m concrete ramp (~26.7% / 14.9° slope). */
export const HALL_ELEVATION = 0.8;
export const RAMP_LENGTH = 3.0;
/** East end of our long building (OSM footprint: 91 m long, Z = -61..29.5) */
export const RAMP_Z_MIN = -61.0;
export const RAMP_Z_MAX = 29.5;
export const RAMP_SLOPE_RAD = Math.atan2(HALL_ELEVATION, RAMP_LENGTH);

/**
 * World ground Y relative to hall interior floor (hall = 0.0, yard = -HALL_ELEVATION, ramp = linear slope,
 * the city: its terrain and bridges). Under and on a bridge the level near `nearY` counts, by default the player's.
 */
export function getGroundY(x: number, z: number, nearY?: number): number {
  if (!isOnSite(x, z)) return cityHeightAt(x, z, nearY === undefined ? undefined : nearY + HALL_ELEVATION) - HALL_ELEVATION;
  if (x >= -0.25 && x <= 24.5 && z >= RAMP_Z_MIN && z <= RAMP_Z_MAX) {
    return 0;
  }
  if (x >= -RAMP_LENGTH && x < 0 && z >= RAMP_Z_MIN && z <= RAMP_Z_MAX) {
    const t = (x + RAMP_LENGTH) / RAMP_LENGTH; // 0 at yard (-5.8), 1 at hall threshold (0)
    return -HALL_ELEVATION * (1 - t);
  }
  return -HALL_ELEVATION;
}

/** Local pitch/roll tilt (rad) for a vehicle resting on the 5.8 m concrete ramp */
export function getRampTilt(x: number, z: number, rotY: number): { pitch: number; roll: number } {
  if (x > -RAMP_LENGTH && x < 0 && z >= RAMP_Z_MIN && z <= RAMP_Z_MAX) {
    return {
      pitch: -RAMP_SLOPE_RAD * Math.sin(rotY),
      roll: RAMP_SLOPE_RAD * Math.cos(rotY),
    };
  }
  return { pitch: 0, roll: 0 };
}

/** Our own long building's neighbouring bays + every real Smardzów estate building, wall and tree */
export const EXTERIOR_OBSTACLES: WallBox2D[] = [
  // Western end unit of the same 24 m deep dark-grey hall (one bay west of our hall, Z = 14.75..29.5)
  { xMin: -0.25, xMax: 24.25, zMin: 14.75, zMax: RAMP_Z_MAX, name: 'Hala sąsiednia (zachód — segment skrajny)' },
  // Eastern continuation of our own long dark-grey hall (attached seamlessly to our Z = 0 east wall)
  { xMin: -0.25, xMax: 24.25, zMin: RAMP_Z_MIN, zMax: -0.25, name: 'Hala sąsiednia (wschód)' },
  ...SITE_OBSTACLES,
  ...PAINT_CONTAINER_OBSTACLES,
];

/**
 * All solid floor-level walls inside and bordering the 24.0 x 14.5 m hall.
 * Mirrors the reference floorplan so Biuro (18 m²) and WC sit on the right side
 * when entering through the gate (+Z, bottom-left in 2D plan), while the open
 * workshop zone sits on the left side when entering (-Z, top-left in 2D plan).
 */
export const HALL_WALL_BOXES: WallBox2D[] = [
  // Exterior walls (inner face sits at exact 0 / 24.0 / 14.5)
  { xMin: -0.3, xMax: 0, zMin: -0.3, zMax: HALL.WIDTH + 0.3, name: 'Ściana lewa' },
  { xMin: HALL.LENGTH, xMax: HALL.LENGTH + 0.3, zMin: -0.3, zMax: HALL.WIDTH + 0.3, name: 'Ściana prawa' },
  { xMin: -0.3, xMax: HALL.LENGTH + 0.3, zMin: -0.3, zMax: 0, name: 'Ściana górna' },
  { xMin: -0.3, xMax: HALL.LENGTH + 0.3, zMin: HALL.WIDTH, zMax: HALL.WIDTH + 0.3, name: 'Ściana dolna' },

  // 3 partition walls (thickness 0.4 m) — top & bottom sections
  ...HALL.PARTITIONS.flatMap((p, idx) => [
    { xMin: p.xMin, xMax: p.xMax, zMin: 0, zMax: HALL.CORRIDOR_Z_MIN, name: `Ścianka ${idx + 1} (góra)` },
    { xMin: p.xMin, xMax: p.xMax, zMin: HALL.CORRIDOR_Z_MAX, zMax: HALL.WIDTH, name: `Ścianka ${idx + 1} (dół)` },
  ]),

  // Biuro (18 m²: X 0..4.5, Z 10.5..14.5) — corridor-facing wall & right dividing wall
  { xMin: 0, xMax: HALL.OFFICE_X_MAX + 0.15, zMin: HALL.OFFICE_Z_MIN, zMax: HALL.OFFICE_Z_MIN + 0.15, name: 'Ściana Biura (front)' },
  { xMin: HALL.OFFICE_X_MAX, xMax: HALL.OFFICE_X_MAX + 0.15, zMin: HALL.OFFICE_Z_MIN, zMax: HALL.WIDTH, name: 'Ściana Biura (bok)' },

  // WC (X 4.65..6.6, Z 12.5..14.5) — corridor-facing wall
  { xMin: HALL.WC_X_MIN + 0.15, xMax: HALL.WC_X_MAX, zMin: HALL.WC_Z_MIN, zMax: HALL.WC_Z_MIN + 0.15, name: 'Ściana WC (front)' },
];

/** Compute world-space AABB (X/Z) of a rotated object */
export function getObjectAABB(obj: SceneObject): {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
} {
  const spec = CATALOG[obj.kind];
  const hw = (obj.customWidth ?? spec.width) / 2;
  const hl = spec.length / 2;
  const c = Math.abs(Math.cos(obj.rotationY));
  const s = Math.abs(Math.sin(obj.rotationY));
  const rx = hw * c + hl * s;
  const rz = hw * s + hl * c;
  return {
    xMin: obj.x - rx,
    xMax: obj.x + rx,
    zMin: obj.z - rz,
    zMax: obj.z + rz,
  };
}

/**
 * Calculate exact distances from a selected object's bounding box edges
 * to the nearest wall in each of the 4 cardinal directions (-X, +X, -Z, +Z).
 */
export function computeWallDistances(obj: SceneObject): WallDistances {
  const box = getObjectAABB(obj);
  const cx = (box.xMin + box.xMax) / 2;
  const cz = (box.zMin + box.zMax) / 2;

  let leftDist = Infinity;
  let rightDist = Infinity;
  let topDist = Infinity;
  let bottomDist = Infinity;

  let leftWallX: number = 0;
  let rightWallX: number = HALL.LENGTH;
  let topWallZ: number = 0;
  let bottomWallZ: number = HALL.WIDTH;

  for (const wall of HALL_WALL_BOXES) {
    const zOverlaps = wall.zMax > box.zMin + 0.01 && wall.zMin < box.zMax - 0.01;
    if (zOverlaps) {
      if (wall.xMin < cx) {
        const d = box.xMin - wall.xMax;
        if (d < leftDist) {
          leftDist = d;
          leftWallX = wall.xMax;
        }
      }
      if (wall.xMax > cx) {
        const d = wall.xMin - box.xMax;
        if (d < rightDist) {
          rightDist = d;
          rightWallX = wall.xMin;
        }
      }
    }

    const xOverlaps = wall.xMax > box.xMin + 0.01 && wall.xMin < box.xMax - 0.01;
    if (xOverlaps) {
      if (wall.zMin < cz) {
        const d = box.zMin - wall.zMax;
        if (d < topDist) {
          topDist = d;
          topWallZ = wall.zMax;
        }
      }
      if (wall.zMax > cz) {
        const d = wall.zMin - box.zMax;
        if (d < bottomDist) {
          bottomDist = d;
          bottomWallZ = wall.zMin;
        }
      }
    }
  }

  if (!Number.isFinite(leftDist)) leftDist = box.xMin;
  if (!Number.isFinite(rightDist)) rightDist = HALL.LENGTH - box.xMax;
  if (!Number.isFinite(topDist)) topDist = box.zMin;
  if (!Number.isFinite(bottomDist)) bottomDist = HALL.WIDTH - box.zMax;

  return {
    left: leftDist,
    right: rightDist,
    top: topDist,
    bottom: bottomDist,
    min: Math.min(leftDist, rightDist, topDist, bottomDist),
    lines: {
      left: [leftWallX, cz, box.xMin, cz],
      right: [box.xMax, cz, rightWallX, cz],
      top: [cx, topWallZ, cx, box.zMin],
      bottom: [cx, box.zMax, cx, bottomWallZ],
    },
  };
}

// Gate-open halves of the left wall (module constants: the clamp runs every frame per walker)
const LEFT_WALL_ABOVE_GATE: WallBox2D = {
  xMin: -0.3,
  xMax: 0,
  zMin: -0.3,
  zMax: HALL.GATE_Z_MIN,
  name: 'Ściana lewa (góra)',
};
const LEFT_WALL_BELOW_GATE: WallBox2D = {
  xMin: -0.3,
  xMax: 0,
  zMin: HALL.GATE_Z_MAX,
  zMax: HALL.WIDTH + 0.3,
  name: 'Ściana lewa (dół)',
};

// Scratch state for clampWalkthroughPosition (single-threaded, no per-call allocation)
let clampX = 0;
let clampZ = 0;
let clampR = 0;

function resolveClampWall(wall: WallBox2D): void {
  const closestX = Math.max(wall.xMin, Math.min(clampX, wall.xMax));
  const closestZ = Math.max(wall.zMin, Math.min(clampZ, wall.zMax));
  const dx = clampX - closestX;
  const dz = clampZ - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq < clampR * clampR) {
    if (distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      clampX = closestX + (dx / dist) * clampR;
      clampZ = closestZ + (dz / dist) * clampR;
    } else {
      const penLeft = Math.abs(clampX - wall.xMin);
      const penRight = Math.abs(wall.xMax - clampX);
      const penTop = Math.abs(clampZ - wall.zMin);
      const penBottom = Math.abs(wall.zMax - clampZ);
      const m = Math.min(penLeft, penRight, penTop, penBottom);
      if (m === penLeft) clampX = wall.xMin - clampR;
      else if (m === penRight) clampX = wall.xMax + clampR;
      else if (m === penTop) clampZ = wall.zMin - clampR;
      else clampZ = wall.zMax + clampR;
    }
  }
}

/**
 * Clamp walkthrough player position against solid hall walls AND exterior neighbor buildings.
 * Allows passing freely through the 3.0 m entry gate (Z: 5.75..8.75) onto the exterior yard when `gateOpen` is true.
 * Pass `out` to receive the result without allocating (per-frame callers).
 */
export function clampWalkthroughPosition(
  x: number,
  z: number,
  radius = 0.35,
  gateOpen = true,
  out: [number, number] = [0, 0]
): [number, number] {
  if (isInPoznan(x, z)) return clampPoznanWalker(x, z, radius, out);
  clampR = radius;
  if (isInKrzywa(x, z)) {
    clampX = x;
    clampZ = z;
    for (const wall of TOR_KRZYWA_OBSTACLES) resolveClampWall(wall);
    out[0] = clampX;
    out[1] = clampZ;
    return out;
  }
  [clampX, clampZ] = clampToWorld(x, z, radius);
  if (!isOnSite(clampX, clampZ)) {
    clampCityWalker(clampX, clampZ, radius, out);
    clampKartWalker(radius, out);
    if (isNearHalina(out[0], out[1])) {
      // The walls are boxes in the old hall's own axes
      const at = worldToHalina(out[0], out[1]);
      clampX = at.x;
      clampZ = at.z;
      for (const wall of gateOpen ? HALINA_WALL_BOXES_OPEN : HALINA_WALL_BOXES_CLOSED) resolveClampWall(wall);
      const back = halinaToWorld(clampX, clampZ);
      out[0] = back.x;
      out[1] = back.z;
    }
    return out;
  }

  // Biuro doorway at X = 3.1..4.0 on Z = 10.5..10.65
  const inOfficeDoorX = clampX > 3.15 && clampX < 3.95;
  // WC doorway at X = 5.25..6.15 on Z = 12.5..12.65
  const inWcDoorX = clampX > 5.3 && clampX < 6.1;

  for (const wall of HALL_WALL_BOXES) {
    if (wall.name === 'Ściana Biura (front)' && inOfficeDoorX) {
      continue;
    }
    if (wall.name === 'Ściana WC (front)' && inWcDoorX) {
      continue;
    }
    // Split left wall around the 3.0 m gate opening when gate is open
    if (gateOpen && wall.name === 'Ściana lewa') {
      resolveClampWall(LEFT_WALL_ABOVE_GATE);
      resolveClampWall(LEFT_WALL_BELOW_GATE);
      continue;
    }
    resolveClampWall(wall);
  }

  for (const obs of EXTERIOR_OBSTACLES) {
    resolveClampWall(obs);
  }

  out[0] = clampX;
  out[1] = clampZ;
  return out;
}
