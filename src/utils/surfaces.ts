import { HALL } from '../types';
import { RAMP_LENGTH, RAMP_Z_MAX, RAMP_Z_MIN } from './geometry';
import {
  ESTATE_POLYGON,
  SITE_BIKE_PATH,
  SITE_BIKE_PATH_WIDTH,
  SITE_BOUNDS,
  SITE_GATE_APRON,
  SITE_GATE_ROAD,
  SITE_GATE_ROAD_WIDTH,
  SITE_GREEN,
  SITE_ROAD,
  SITE_ROAD_WIDTH,
  SITE_TRACK,
  distToPolyline,
  pointInPolygon,
} from './smardzowSite';

/**
 * Surface-dependent driving: map of what lies under each wheel + per-surface tire parameters.
 *
 * Two layers, both derived from the same data the ground meshes are drawn from:
 *  - `SURFACE_ZONES`: exact rectangles that win first (epoxy hall floor, concrete ramp);
 *  - a 1 m raster of the whole Smardzów site, built once from `smardzowSite.ts` (concrete yard,
 *    lawns/scrub, dirt track & storage yard as gravel, Mikołaja Reja road & cycle path as asphalt).
 * When the map changes, edit `smardzowSite.ts`; physics, effects and HUD all follow.
 *
 * Lookup is a few rectangle tests + one typed-array read, no allocation: fine for 4 wheels at 60 FPS.
 */

export enum Surface {
  HallFloor = 0,
  Concrete = 1,
  Asphalt = 2,
  Paving = 3,
  Gravel = 4,
  Grass = 5,
}

export type SurfaceFx = 'rubber' | 'dust' | 'mud';

export interface SurfaceParams {
  /** Short Polish label for the driving HUD */
  label: string;
  /** Longitudinal grip multiplier (limits engine traction & braking) */
  longGrip: number;
  /** Lateral grip multiplier (peak cornering force) */
  latGrip: number;
  /** Cornering stiffness multiplier (<1 = softer, more progressive slide on loose ground) */
  stiffness: number;
  /** Constant rolling resistance (m/s^2 per wheel-average) */
  rollRes: number;
  /** Speed-proportional rolling drag (1/s) – sinks wheels in soft ground */
  rollDrag: number;
  /** Top-speed multiplier: engine torque fades earlier on draggy ground (smooth, no hard clamp) */
  topSpeed: number;
  /** Bumpiness 0..1: random yaw & body shake at speed */
  roughness: number;
  /** Kind of particles / marks the tires leave */
  fx: SurfaceFx;
  /** Skid mark RGB at full slip */
  markR: number;
  markG: number;
  markB: number;
  /** Smoke / dust / mud puff RGB */
  puffR: number;
  puffG: number;
  puffB: number;
  /** Puff emission multiplier */
  puffAmount: number;
}

export const SURFACE_PARAMS: readonly SurfaceParams[] = [
  // Surface.HallFloor — polished epoxy: slick, low resistance, heavy black marks & thick smoke
  {
    label: 'Posadzka',
    longGrip: 0.9,
    latGrip: 0.86,
    stiffness: 1.05,
    rollRes: 0.05,
    rollDrag: 0,
    topSpeed: 1.0,
    roughness: 0,
    fx: 'rubber',
    markR: 0.04,
    markG: 0.04,
    markB: 0.05,
    puffR: 0.9,
    puffG: 0.92,
    puffB: 0.95,
    puffAmount: 1.35,
  },
  // Surface.Concrete — brushed yard concrete: reference grip
  {
    label: 'Beton',
    longGrip: 1.0,
    latGrip: 1.0,
    stiffness: 1.0,
    rollRes: 0.12,
    rollDrag: 0,
    topSpeed: 1.0,
    roughness: 0.04,
    fx: 'rubber',
    markR: 0.08,
    markG: 0.08,
    markB: 0.09,
    puffR: 0.88,
    puffG: 0.9,
    puffB: 0.93,
    puffAmount: 1.0,
  },
  // Surface.Asphalt — public road: grippiest
  {
    label: 'Asfalt',
    longGrip: 1.06,
    latGrip: 1.06,
    stiffness: 1.0,
    rollRes: 0.1,
    rollDrag: 0,
    topSpeed: 1.0,
    roughness: 0.02,
    fx: 'rubber',
    markR: 0.05,
    markG: 0.05,
    markB: 0.06,
    puffR: 0.86,
    puffG: 0.88,
    puffB: 0.91,
    puffAmount: 1.0,
  },
  // Surface.Paving — kostka brukowa: slightly less grip, rattly
  {
    label: 'Kostka',
    longGrip: 0.94,
    latGrip: 0.92,
    stiffness: 0.95,
    rollRes: 0.25,
    rollDrag: 0.01,
    topSpeed: 0.93,
    roughness: 0.38,
    fx: 'rubber',
    markR: 0.12,
    markG: 0.12,
    markB: 0.12,
    puffR: 0.85,
    puffG: 0.86,
    puffB: 0.88,
    puffAmount: 0.8,
  },
  // Surface.Gravel — szuter: loose, slidey, dusty, noticeably draggy
  {
    label: 'Szuter',
    longGrip: 0.66,
    latGrip: 0.62,
    stiffness: 0.7,
    rollRes: 0.75,
    rollDrag: 0.045,
    topSpeed: 0.8,
    roughness: 0.65,
    fx: 'dust',
    markR: 0.42,
    markG: 0.37,
    markB: 0.3,
    puffR: 0.74,
    puffG: 0.65,
    puffB: 0.52,
    puffAmount: 1.5,
  },
  // Surface.Grass — wet meadow: least grip, sinks in, throws mud
  {
    label: 'Trawa',
    longGrip: 0.55,
    latGrip: 0.5,
    stiffness: 0.62,
    rollRes: 0.8,
    rollDrag: 0.04,
    topSpeed: 0.68,
    roughness: 0.8,
    fx: 'mud',
    markR: 0.2,
    markG: 0.16,
    markB: 0.09,
    puffR: 0.36,
    puffG: 0.29,
    puffB: 0.18,
    puffAmount: 1.1,
  },
];

export interface SurfaceZone {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  surface: Surface;
  name: string;
}

/** Exact zones checked before the site raster (first match wins). Coordinates are world X/Z. */
export const SURFACE_ZONES: readonly SurfaceZone[] = [
  // Hall.tsx — epoxy workshop floor
  { xMin: 0, xMax: HALL.LENGTH, zMin: 0, zMax: HALL.WIDTH, surface: Surface.HallFloor, name: 'Posadzka hali' },
  // ExteriorYard.tsx — 3 m concrete ramp along the whole north facade of our long building
  { xMin: -RAMP_LENGTH, xMax: 0.0, zMin: RAMP_Z_MIN, zMax: RAMP_Z_MAX, surface: Surface.Concrete, name: 'Rampa' },
];

const ZONE_COUNT = SURFACE_ZONES.length;

/** Raster resolution (m) and extent: the drivable site bounds */
const CELL = 1.0;
const GRID_X0 = SITE_BOUNDS.X_MIN;
const GRID_Z0 = SITE_BOUNDS.Z_MIN;
const GRID_NX = Math.ceil((SITE_BOUNDS.X_MAX - SITE_BOUNDS.X_MIN) / CELL);
const GRID_NZ = Math.ceil((SITE_BOUNDS.Z_MAX - SITE_BOUNDS.Z_MIN) / CELL);

type Pt = readonly [number, number];
interface Box {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
function bboxOf(pts: readonly Pt[], pad = 0): Box {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const [x, z] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  return { x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad };
}
const inBox = (b: Box, x: number, z: number) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;

/** Site layers in ExteriorYard draw order (top first); bboxes let most cells skip the exact tests */
type Layer =
  | { kind: 'line'; box: Box; pts: Pt[]; half: number; surface: Surface }
  | { kind: 'poly'; box: Box; pts: Pt[]; surface: Surface };
function line(pts: Pt[], width: number, surface: Surface): Layer {
  return { kind: 'line', box: bboxOf(pts, width / 2), pts, half: width / 2, surface };
}
function poly(pts: Pt[], surface: Surface): Layer {
  return { kind: 'poly', box: bboxOf(pts), pts, surface };
}
const SITE_LAYERS: Layer[] = [
  line(SITE_TRACK, 3.6, Surface.Gravel), // dirt track (top layer)
  ...SITE_GREEN.map((g) => poly(g.pts, g.kind === 'dirt' ? Surface.Gravel : Surface.Grass)),
  poly(ESTATE_POLYGON, Surface.Concrete),
  poly(SITE_GATE_APRON, Surface.Concrete),
  line(SITE_GATE_ROAD, SITE_GATE_ROAD_WIDTH, Surface.Concrete),
  line(SITE_ROAD, SITE_ROAD_WIDTH, Surface.Asphalt),
  line(SITE_BIKE_PATH, SITE_BIKE_PATH_WIDTH, Surface.Asphalt),
];

function classifySitePoint(x: number, z: number): Surface {
  for (const l of SITE_LAYERS) {
    if (!inBox(l.box, x, z)) continue;
    if (l.kind === 'poly' ? pointInPolygon(x, z, l.pts as [number, number][]) : distToPolyline(x, z, l.pts as [number, number][]) <= l.half) {
      return l.surface;
    }
  }
  return Surface.Grass; // meadow, verges, field
}

let siteGrid: Uint8Array | null = null;

/** ~96k cells, ~100 ms once: prebuilt when the browser is idle after load, else on the first lookup */
function buildSiteGrid(): Uint8Array {
  const grid = new Uint8Array(GRID_NX * GRID_NZ);
  for (let ix = 0; ix < GRID_NX; ix++) {
    const x = GRID_X0 + (ix + 0.5) * CELL;
    for (let iz = 0; iz < GRID_NZ; iz++) {
      grid[ix * GRID_NZ + iz] = classifySitePoint(x, GRID_Z0 + (iz + 0.5) * CELL);
    }
  }
  return grid;
}

if (typeof window !== 'undefined') {
  const prebuild = () => {
    if (siteGrid === null) siteGrid = buildSiteGrid();
  };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(prebuild, { timeout: 4000 });
  else window.setTimeout(prebuild, 1500);
}

/** Surface type under world point (x, z). Zero-allocation, safe to call per wheel per frame. */
export function getSurfaceAt(x: number, z: number): Surface {
  for (let i = 0; i < ZONE_COUNT; i++) {
    const zone = SURFACE_ZONES[i];
    if (x >= zone.xMin && x <= zone.xMax && z >= zone.zMin && z <= zone.zMax) {
      return zone.surface;
    }
  }
  const ix = Math.floor((x - GRID_X0) / CELL);
  const iz = Math.floor((z - GRID_Z0) / CELL);
  if (ix < 0 || iz < 0 || ix >= GRID_NX || iz >= GRID_NZ) return Surface.Grass;
  if (siteGrid === null) siteGrid = buildSiteGrid();
  return siteGrid[ix * GRID_NZ + iz] as Surface;
}

export function getSurfaceParams(surface: Surface): SurfaceParams {
  return SURFACE_PARAMS[surface];
}

/** Wheel layout shared with DriftEffects skid-mark placement */
export const WHEEL_TRACK_FACTOR = 0.4; // half-track = width * factor
export const WHEEL_AXLE_FACTOR = 0.31; // axle offset = length * factor

/**
 * Sample the surface under each of the 4 wheels into `out` (FL, FR, RL, RR).
 * Local +X is the car's left side, +Z its nose (same convention as driftPhysics).
 */
export function sampleWheelSurfaces(
  x: number,
  z: number,
  rotY: number,
  carWidth: number,
  carLength: number,
  out: Surface[]
): void {
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const ht = carWidth * WHEEL_TRACK_FACTOR;
  const ax = carLength * WHEEL_AXLE_FACTOR;
  // left offset = +ht * (cos, -sin), forward offset = ax * (sin, cos)
  out[0] = getSurfaceAt(x + ht * cosR + ax * sinR, z - ht * sinR + ax * cosR); // FL
  out[1] = getSurfaceAt(x - ht * cosR + ax * sinR, z + ht * sinR + ax * cosR); // FR
  out[2] = getSurfaceAt(x + ht * cosR - ax * sinR, z - ht * sinR - ax * cosR); // RL
  out[3] = getSurfaceAt(x - ht * cosR - ax * sinR, z + ht * sinR - ax * cosR); // RR
}
