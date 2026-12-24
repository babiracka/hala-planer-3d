/**
 * "Halina" — the old post-industrial workshop hall at its real address in Wrocław (51.071284, 16.970344), 8 km from
 * the main hall: the eastern end of a long workshop building, its gate facing north onto the lane.
 *
 * Everything in `HALINA` and the wall boxes is in the hall's OWN axes (front wall at X = -1, gate facing -X). They are
 * turned against the world: `halinaToWorld` / `worldToHalina` convert, `HALINA_PLACE` says where it stands.
 *
 * Single source of truth for Halina's footprint, gate/door openings, chill platform,
 * gravel apron, green corrugated fence, landmark trees, and 2D collision walls.
 * A leaf module: the tile worker imports it too.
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
  GRAVEL_X_MIN: -6.8,
  GRAVEL_X_MAX: -1.0,
  GRAVEL_Z_MIN: 30.2,
  GRAVEL_Z_MAX: 57.0,
  /** Large deciduous tree right beside the right edge of the entrance gate */
  GATE_TREE: { x: -2.2, z: 49.7, trunkRadius: 0.36 },
  /** Tall landmark spruce tree on the gravel yard */
  SPRUCE_TREE: { x: -5.8, z: 54.6, trunkRadius: 0.34 },
} as const;

const T = HALINA.WALL_T;

/**
 * Where the hall stands: its north-eastern outer corner is that of the building on the map (`corner`), turned so that
 * the front follows the building's wall. `y`: floor above the yard of the main hall (m), just above the ground there.
 */
const CORNER = { x: -4284.26, z: 7192.14, lx: HALINA.X_MIN - T, lz: HALINA.Z_MIN - T };
const ROT_Y = Math.atan2(-12.1, 31.82);
const COS = Math.cos(ROT_Y);
const SIN = Math.sin(ROT_Y);
export const HALINA_PLACE = {
  /** World position of the origin of the hall's own axes */
  x: CORNER.x - CORNER.lx * COS - CORNER.lz * SIN,
  z: CORNER.z + CORNER.lx * SIN - CORNER.lz * COS,
  rotY: ROT_Y,
  y: -5.08,
} as const;

export const halinaToWorld = (lx: number, lz: number): { x: number; z: number } =>
  ({ x: HALINA_PLACE.x + lx * COS + lz * SIN, z: HALINA_PLACE.z - lx * SIN + lz * COS });
const localX = (x: number, z: number): number => (x - HALINA_PLACE.x) * COS - (z - HALINA_PLACE.z) * SIN;
const localZ = (x: number, z: number): number => (x - HALINA_PLACE.x) * SIN + (z - HALINA_PLACE.z) * COS;
export const worldToHalina = (x: number, z: number): { x: number; z: number } => ({ x: localX(x, z), z: localZ(x, z) });

/** Outline of a rectangle given in the hall's own axes, as world x0, z0, x1, z1 ... */
export const halinaRing = (x0: number, z0: number, x1: number, z1: number): number[] =>
  [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].flatMap(([lx, lz]) => { const p = halinaToWorld(lx, lz); return [p.x, p.z]; });

/** Middle of the hall in the world */
export const HALINA_CENTRE = halinaToWorld((HALINA.X_MIN + HALINA.X_MAX) / 2, (HALINA.Z_MIN + HALINA.Z_MAX) / 2);
/** On the gravel in front of the gate: for the map, GPS and fast travel */
export const HALINA_ARRIVAL = halinaToWorld(-5, (HALINA.GATE_Z_MIN + HALINA.GATE_Z_MAX) / 2);

/** Cheap test asked for every wheel: may a thing of the usual size at a point touch the hall or its yard? */
export const isNearHalina = (x: number, z: number): boolean => Math.abs(x - HALINA_CENTRE.x) < 32 && Math.abs(z - HALINA_CENTRE.z) < 32;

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
  if (!isNearHalina(x, z)) return false;
  const lx = localX(x, z);
  const lz = localZ(x, z);
  return lx >= HALINA.X_MIN && lx <= HALINA.X_MAX && lz >= HALINA.Z_MIN && lz <= HALINA.Z_MAX;
}

/** Floor under world (x, z), above the yard of the main hall (m); NaN outside the hall. Known without the city tile */
export function halinaFloorAt(x: number, z: number): number {
  if (!isNearHalina(x, z)) return NaN;
  const lx = localX(x, z);
  const lz = localZ(x, z);
  if (lx < HALINA.X_MIN - T || lx > HALINA.X_MAX + T || lz < HALINA.Z_MIN - T || lz > HALINA.Z_MAX + T) return NaN;
  const chill = lx >= HALINA.CHILL_X_MIN && lx <= HALINA.CHILL_X_MAX && lz >= HALINA.CHILL_Z_MIN && lz <= HALINA.CHILL_Z_MAX;
  return HALINA_PLACE.y + (chill ? HALINA.CHILL_ELEVATION : 0);
}

type Placed = { id: string; x: number; z: number; rotationY: number };
const cm = (v: number): number => Math.round(v * 100) / 100;

/** An object given in the hall's own axes, put into the world */
export function placeInHalina<O extends Placed>(o: O): O {
  const p = halinaToWorld(o.x, o.z);
  const turn = o.rotationY + ROT_Y;
  return { ...o, x: cm(p.x), z: cm(p.z), rotationY: Math.atan2(Math.sin(turn), Math.cos(turn)) };
}

/**
 * Until 24.12.2026 the hall stood in the yard of the main one, its own axes being those of the world. A layout from
 * then (its furniture is still there) moves along with it: all that stands in the old building.
 */
export function moveHalinaToItsAddress<O extends Placed>(objects: O[]): O[] {
  const inOld = (o: O): boolean => o.x >= HALINA.X_MIN && o.x <= HALINA.X_MAX && o.z >= HALINA.Z_MIN && o.z <= HALINA.Z_MAX;
  // Cars alone prove nothing: anybody may park there now
  if (!objects.some((o) => /^halina-(eq|banner|lift)/.test(o.id) && inOld(o))) return objects;
  return objects.map((o) => (inOld(o) ? placeInHalina(o) : o));
}
