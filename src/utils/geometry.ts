import { CATALOG, HALL, SceneObject, WallDistances } from '../types';

export interface WallBox2D {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  name: string;
}

/** Exterior drivable & walkable Smardzów yard bounds (51.029821, 17.069814)
 *  Compass orientation: -X = North (gate opens North onto concrete plaza), +X = South (trees & street),
 *  -Z = East (eastern continuation of long hall & big NE hall), +Z = West (western neighbor unit, plaza, Portiernia & entrance) */
export const YARD = {
  X_MIN: -90.0,
  X_MAX: 45.0,
  Z_MIN: -63.5,
  Z_MAX: 103.0,
  COORDS_LABEL: '51.029821°N, 17.069814°E',
} as const;

/** Our hall + southern building sits 80 cm above the surrounding Smardzów yard,
 *  connected along its entire north facade by a 3.0 m concrete ramp (~26.7% / 14.9° slope). */
export const HALL_ELEVATION = 0.8;
export const RAMP_LENGTH = 3.0;
export const RAMP_Z_MIN = -55.5;
export const RAMP_Z_MAX = 29.5;
export const RAMP_SLOPE_RAD = Math.atan2(HALL_ELEVATION, RAMP_LENGTH);

/** World ground Y relative to hall interior floor (hall = 0.0, yard = -0.50, ramp = linear slope) */
export function getGroundY(x: number, z: number): number {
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

/** Neighboring buildings & solid exterior boundaries around the rescaled 1:1 Smardzów yard */
export const EXTERIOR_OBSTACLES: WallBox2D[] = [
  // Western end unit of the same 24 m deep dark-grey hall (one bay west of our hall, Z = 14.75..29.5)
  { xMin: -0.25, xMax: 24.25, zMin: 14.75, zMax: 29.5, name: 'Hala sąsiednia (zachód — segment skrajny)' },
  // Eastern continuation of our own long dark-grey hall (attached seamlessly to our Z = 0 east wall)
  { xMin: -0.25, xMax: 24.25, zMin: -55.5, zMax: -0.25, name: 'Hala sąsiednia (wschód)' },
  // Large nearly-square dark-grey hall (~40 x 37 m) across the 14 m north concrete lane to our NE
  { xMin: -51.0, xMax: -14.0, zMin: -53.7, zMax: -13.5, name: 'Hala sąsiednia (północ-wschód)' },
  // East twin N-S warehouse across the concrete plaza to our NW
  { xMin: -95.0, xMax: -17.0, zMin: 10.8, zMax: 30.9, name: 'Hala sąsiednia (północ A)' },
  // West twin N-S warehouse flanking the 30 m central concrete courtyard
  { xMin: -95.0, xMax: -19.0, zMin: 61.0, zMax: 81.1, name: 'Hala sąsiednia (północ B)' },
  // Small gatehouse / portiernia beside the southern street entrance
  { xMin: 4.3, xMax: 12.7, zMin: 78.0, zMax: 87.4, name: 'Portiernia' },
  // Detached dark-roof hall further west across the loop road
  { xMin: -56.0, xMax: -34.0, zMin: 105.0, zMax: 123.0, name: 'Hala sąsiednia (zachód)' },
  // Southern treeline / perimeter fence behind our hall (leaves 15 m wide exit at Z = 88.0..103.0)
  { xMin: 30.2, xMax: 34.5, zMin: -64.0, zMax: 87.7, name: 'Ogrodzenie południowe' },
  // Eastern perimeter fence beyond the concrete drive lane
  { xMin: -95.0, xMax: 34.5, zMin: -65.0, zMax: -63.5, name: 'Ogrodzenie wschodnie' },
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

/**
 * Determine which car (if any) is currently positioned over a given Ravaglioli KPS32 lift.
 */
export function findCarOnLift(
  lift: SceneObject,
  objects: SceneObject[]
): SceneObject | null {
  const cos = Math.cos(-lift.rotationY);
  const sin = Math.sin(-lift.rotationY);

  let bestCar: SceneObject | null = null;
  let bestDist = Infinity;

  for (const obj of objects) {
    if (CATALOG[obj.kind].category !== 'car') continue;
    const dx = obj.x - lift.x;
    const dz = obj.z - lift.z;
    const localX = dx * cos - dz * sin;
    const localZ = dx * sin + dz * cos;

    if (Math.abs(localX) <= 0.85 && Math.abs(localZ) <= 1.5) {
      const dist = Math.hypot(localX, localZ);
      if (dist < bestDist) {
        bestDist = dist;
        bestCar = obj;
      }
    }
  }
  return bestCar;
}

/**
 * Clamp walkthrough player position against solid hall walls AND exterior neighbor buildings.
 * Allows passing freely through the 3.0 m entry gate (Z: 5.75..8.75) onto the exterior yard when `gateOpen` is true.
 */
export function clampWalkthroughPosition(
  x: number,
  z: number,
  radius = 0.35,
  gateOpen = true
): [number, number] {
  let nx = Math.max(YARD.X_MIN + radius, Math.min(YARD.X_MAX - radius, x));
  let nz = Math.max(YARD.Z_MIN + radius, Math.min(YARD.Z_MAX - radius, z));

  // Biuro doorway at X = 3.1..4.0 on Z = 10.5..10.65
  const inOfficeDoorX = nx > 3.15 && nx < 3.95;
  // WC doorway at X = 5.25..6.15 on Z = 12.5..12.65
  const inWcDoorX = nx > 5.3 && nx < 6.1;

  const resolveWall = (wall: WallBox2D) => {
    const closestX = Math.max(wall.xMin, Math.min(nx, wall.xMax));
    const closestZ = Math.max(wall.zMin, Math.min(nz, wall.zMax));
    const dx = nx - closestX;
    const dz = nz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        nx = closestX + (dx / dist) * radius;
        nz = closestZ + (dz / dist) * radius;
      } else {
        const penLeft = Math.abs(nx - wall.xMin);
        const penRight = Math.abs(wall.xMax - nx);
        const penTop = Math.abs(nz - wall.zMin);
        const penBottom = Math.abs(wall.zMax - nz);
        const m = Math.min(penLeft, penRight, penTop, penBottom);
        if (m === penLeft) nx = wall.xMin - radius;
        else if (m === penRight) nx = wall.xMax + radius;
        else if (m === penTop) nz = wall.zMin - radius;
        else nz = wall.zMax + radius;
      }
    }
  };

  for (const wall of HALL_WALL_BOXES) {
    if (wall.name === 'Ściana Biura (front)' && inOfficeDoorX) {
      continue;
    }
    if (wall.name === 'Ściana WC (front)' && inWcDoorX) {
      continue;
    }
    // Split left wall around the 3.0 m gate opening when gate is open
    if (gateOpen && wall.name === 'Ściana lewa') {
      resolveWall({ xMin: -0.3, xMax: 0, zMin: -0.3, zMax: HALL.GATE_Z_MIN, name: 'Ściana lewa (góra)' });
      resolveWall({ xMin: -0.3, xMax: 0, zMin: HALL.GATE_Z_MAX, zMax: HALL.WIDTH + 0.3, name: 'Ściana lewa (dół)' });
      continue;
    }
    resolveWall(wall);
  }

  for (const obs of EXTERIOR_OBSTACLES) {
    resolveWall(obs);
  }

  return [nx, nz];
}
