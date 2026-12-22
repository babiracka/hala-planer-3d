/**
 * "Halina" — old post-industrial workshop hall placed on the Smardzów estate yard
 * next to the main hall (south-west of the western neighbor bay, facing -X onto the main plaza).
 *
 * Single source of truth for Halina's footprint, gate/door openings, chill platform,
 * gravel apron, green corrugated fence, landmark trees, and 2D collision walls.
 * Imported by geometry.ts, surfaces.ts, turningPath.ts, smardzowSite.ts, and HalinaHall.tsx.
 */
import type { WallBox2D } from './geometry';

export const HALINA = {
  X_MIN: -1.0,
  X_MAX: 13.0,
  Z_MIN: 38.0,
  Z_MAX: 50.0,
  LENGTH: 14.0,
  WIDTH: 12.0,
  HEIGHT: 3.5,
  WALL_T: 0.24,
  /** Main sectional overhead gate on front wall (X = X_MIN), right side when facing front (+Z) */
  GATE_Z_MIN: 44.6,
  GATE_Z_MAX: 48.8,
  GATE_HEIGHT: 2.85,
  /** Greenish side exit door on right wall (Z = Z_MAX) */
  SIDE_DOOR_X_MIN: 7.2,
  SIDE_DOOR_X_MAX: 8.2,
  SIDE_DOOR_HEIGHT: 2.1,
  /** Raised carpeted chill zone platform (left side right past gate) */
  CHILL_X_MIN: -0.95,
  CHILL_X_MAX: 3.85,
  CHILL_Z_MIN: 38.05,
  CHILL_Z_MAX: 43.8,
  CHILL_ELEVATION: 0.08,
  /** Gravel/dirt yard apron in front of Halina */
  GRAVEL_X_MIN: -11.5,
  GRAVEL_X_MAX: -1.0,
  GRAVEL_Z_MIN: 30.2,
  GRAVEL_Z_MAX: 57.0,
  /** Large deciduous tree right beside the right edge of the entrance gate */
  GATE_TREE: { x: -2.2, z: 49.7, trunkRadius: 0.36 },
  /** Tall landmark spruce tree on the gravel yard */
  SPRUCE_TREE: { x: -5.8, z: 54.6, trunkRadius: 0.34 },
} as const;

/** Bounding box kept clear of procedural estate trees in smardzowSite.ts */
export const HALINA_CLEAR_BOX = {
  xMin: HALINA.GRAVEL_X_MIN - 1.5,
  xMax: HALINA.X_MAX + 1.2,
  zMin: 29.5,
  zMax: HALINA.GRAVEL_Z_MAX + 2.0,
} as const;

const T = HALINA.WALL_T;

/** Static walls & surroundings that never open (back, left, front-left, front-right, fence, trees) */
const HALINA_COMMON_WALLS: WallBox2D[] = [
  // Back wall (+X)
  {
    xMin: HALINA.X_MAX,
    xMax: HALINA.X_MAX + T,
    zMin: HALINA.Z_MIN - T,
    zMax: HALINA.Z_MAX + T,
    name: 'Halina – ściana tylna',
  },
  // Left wall (-Z)
  {
    xMin: HALINA.X_MIN - T,
    xMax: HALINA.X_MAX + T,
    zMin: HALINA.Z_MIN - T,
    zMax: HALINA.Z_MIN,
    name: 'Halina – ściana lewa',
  },
  // Front wall (-X), left of gate (barred window section)
  {
    xMin: HALINA.X_MIN - T,
    xMax: HALINA.X_MIN,
    zMin: HALINA.Z_MIN - T,
    zMax: HALINA.GATE_Z_MIN,
    name: 'Halina – front (lewy)',
  },
  // Front wall (-X), right pier beside gate
  {
    xMin: HALINA.X_MIN - T,
    xMax: HALINA.X_MIN,
    zMin: HALINA.GATE_Z_MAX,
    zMax: HALINA.Z_MAX + T,
    name: 'Halina – front (prawy)',
  },
  // Right wall (+Z), front section up to side exit door
  {
    xMin: HALINA.X_MIN - T,
    xMax: HALINA.SIDE_DOOR_X_MIN,
    zMin: HALINA.Z_MAX,
    zMax: HALINA.Z_MAX + T,
    name: 'Halina – ściana prawa (przód)',
  },
  // Right wall (+Z), rear section past side exit door
  {
    xMin: HALINA.SIDE_DOOR_X_MAX,
    xMax: HALINA.X_MAX + T,
    zMin: HALINA.Z_MAX,
    zMax: HALINA.Z_MAX + T,
    name: 'Halina – ściana prawa (tył)',
  },
  // Short OSB corner partition wall at back of chill zone (holds the TV)
  {
    xMin: HALINA.CHILL_X_MAX - 0.14,
    xMax: HALINA.CHILL_X_MAX,
    zMin: HALINA.Z_MIN,
    zMax: HALINA.Z_MIN + 2.15,
    name: 'Halina – ścianka OSB (strefa chill)',
  },
  // Green corrugated metal fence adjoining left side of Halina, closing gap to neighbor bay
  {
    xMin: HALINA.X_MIN - 0.14,
    xMax: HALINA.X_MIN + 0.04,
    zMin: 29.8,
    zMax: HALINA.Z_MIN,
    name: 'Halina – zielony płot',
  },
  // Gate deciduous tree trunk
  {
    xMin: HALINA.GATE_TREE.x - HALINA.GATE_TREE.trunkRadius,
    xMax: HALINA.GATE_TREE.x + HALINA.GATE_TREE.trunkRadius,
    zMin: HALINA.GATE_TREE.z - HALINA.GATE_TREE.trunkRadius,
    zMax: HALINA.GATE_TREE.z + HALINA.GATE_TREE.trunkRadius,
    name: 'Halina – drzewo przy bramie',
  },
  // Tall spruce tree trunk on gravel yard
  {
    xMin: HALINA.SPRUCE_TREE.x - HALINA.SPRUCE_TREE.trunkRadius,
    xMax: HALINA.SPRUCE_TREE.x + HALINA.SPRUCE_TREE.trunkRadius,
    zMin: HALINA.SPRUCE_TREE.z - HALINA.SPRUCE_TREE.trunkRadius,
    zMax: HALINA.SPRUCE_TREE.z + HALINA.SPRUCE_TREE.trunkRadius,
    name: 'Halina – świerk na placu',
  },
];

const HALINA_GATE_CLOSED_BOX: WallBox2D = {
  xMin: HALINA.X_MIN - T,
  xMax: HALINA.X_MIN,
  zMin: HALINA.GATE_Z_MIN,
  zMax: HALINA.GATE_Z_MAX,
  name: 'Halina – brama zamknięta',
};

const HALINA_SIDE_DOOR_CLOSED_BOX: WallBox2D = {
  xMin: HALINA.SIDE_DOOR_X_MIN,
  xMax: HALINA.SIDE_DOOR_X_MAX,
  zMin: HALINA.Z_MAX,
  zMax: HALINA.Z_MAX + T,
  name: 'Halina – drzwi boczne',
};

/** Collision boxes when gates are open (main gate & side door passable on foot; cars use main gate) */
export const HALINA_WALL_BOXES_OPEN: WallBox2D[] = HALINA_COMMON_WALLS;

/** Collision boxes when gates are closed */
export const HALINA_WALL_BOXES_CLOSED: WallBox2D[] = [
  ...HALINA_COMMON_WALLS,
  HALINA_GATE_CLOSED_BOX,
  HALINA_SIDE_DOOR_CLOSED_BOX,
];

/** Collision boxes for car driving when main gate is open (side door is pedestrian-only, stays solid for cars) */
export const HALINA_CAR_WALLS_OPEN: WallBox2D[] = [
  ...HALINA_COMMON_WALLS,
  HALINA_SIDE_DOOR_CLOSED_BOX,
];

/** True when world (x, z) lies inside Halina's interior footprint */
export function isPositionInsideHalina(x: number, z: number): boolean {
  return x >= HALINA.X_MIN && x <= HALINA.X_MAX && z >= HALINA.Z_MIN && z <= HALINA.Z_MAX;
}

/** True when world (x, z) lies on Halina's slightly raised chill-zone platform */
export function isOnHalinaChillPlatform(x: number, z: number): boolean {
  return (
    x >= HALINA.CHILL_X_MIN &&
    x <= HALINA.CHILL_X_MAX &&
    z >= HALINA.CHILL_Z_MIN &&
    z <= HALINA.CHILL_Z_MAX
  );
}
