import { isInKrzywa, isOnSite } from '../city/bounds';
import { KRZYWA_PLATE } from '../city/krzywaSite';
import { citySurfaceAt, isAboveCircuit } from '../city/cityWorld';
import { onForecourt } from '../fuel/canopy';
import { HALL } from '../types';
import { RAMP_LENGTH, RAMP_Z_MAX, RAMP_Z_MIN } from './geometry';
import { isPositionInsideHalina } from './halina';
import { PAINT_PAD_RECT } from './paintContainer';
import { kartGroundAt, kartKerbLift } from './kartLine';
import { kartSiteAt } from './kartTracks';
import { isInPoznan, poznanGroundAt, poznanKerbLift, type PoznanGround } from './poznanTrack';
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
  pointInPolygon,
} from './smardzowSite';
import {
  getTorKrzywaKerbStrips,
  RACE_TRACK_ACCESS,
  RACE_TRACK_ACCESS_WIDTH,
  RACE_TRACK_LINES,
  RACE_TRACK_ROAD_WIDTH,
  RACE_TRACK_ROADS,
  RACE_TRACK_RUNWAY,
  torKrzywaKerbLift,
} from './raceTrack';

/**
 * Surface-dependent driving: map of what lies under each wheel + per-surface tire parameters.
 *
 * Two layers, both derived from the same data the ground meshes are drawn from:
 *  - `SURFACE_ZONES`: exact rectangles that win first (epoxy hall floor, concrete ramp);
 *  - a 1 m raster of the whole Smardzów site, built once from `smardzowSite.ts` (concrete yard,
 *    lawns/scrub, dirt track & storage yard as earth, Mikołaja Reja road and cycle path as asphalt),
 *    and another one of Tor Krzywa (`raceTrack.ts`: asphalt track on the concrete slab of the old runway).
 * Off the site the city tiles take over (`city/cityWorld.ts`).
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
  Kerb = 6,
  // Only in the city (city/tileMesh.ts paints them); 15 is taken by water there
  Setts = 7,
  GravelRoad = 8,
  CyclePath = 9,
  Sidewalk = 10,
  // Off the road; what gives way under the wheels is in softGround.ts
  Dirt = 11,
  Mud = 12,
  Sand = 13,
  /** Shallow enough to drive through: streams, and ponds and rivers near their banks */
  Water = 14,
}

export type SurfaceFx = 'rubber' | 'dust' | 'mud' | 'water';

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
  /** Torque-curve multiplier: the engine runs out of breath earlier on draggy ground (not a speed limit) */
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

const BASE_PARAMS: readonly SurfaceParams[] = [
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
  // Surface.Kerb — raised red-white FIA rumble strip: bumpy, slightly lower grip, kicks suspension & rumbles
  {
    label: 'Tarka',
    longGrip: 0.88,
    latGrip: 0.82,
    stiffness: 0.8,
    rollRes: 0.28,
    rollDrag: 0.005,
    topSpeed: 0.95,
    roughness: 0.82,
    fx: 'rubber',
    markR: 0.1,
    markG: 0.1,
    markB: 0.11,
    puffR: 0.86,
    puffG: 0.88,
    puffB: 0.9,
    puffAmount: 0.85,
  },
];

export const SURFACE_PARAMS: readonly SurfaceParams[] = [
  ...BASE_PARAMS,
  // Surface.Setts — old uneven stone setts: a worse asphalt, shakes the car more than concrete pavers
  { ...BASE_PARAMS[Surface.Paving], label: 'Bruk', longGrip: 0.92, latGrip: 0.89, stiffness: 0.92, rollRes: 0.3, rollDrag: 0.012, topSpeed: 0.91, roughness: 0.52 },
  // Surface.GravelRoad — rolled gravel street: as loose as gravel, but wheels do not sink in
  { ...BASE_PARAMS[Surface.Gravel], label: 'Szuter', rollRes: 0.45, rollDrag: 0.02, topSpeed: 0.86, roughness: 0.6 },
  // Surface.CyclePath — red asphalt
  { ...BASE_PARAMS[Surface.Asphalt], label: 'Rowerowa' },
  // Surface.Sidewalk — the same concrete pavers as elsewhere
  { ...BASE_PARAMS[Surface.Paving], label: 'Chodnik' },
  // Surface.Dirt — dry earth of fields and tracks: firmer than gravel, dusty; rain turns it into mud
  {
    ...BASE_PARAMS[Surface.Gravel], label: 'Ziemia', longGrip: 0.7, latGrip: 0.64, stiffness: 0.72, rollRes: 0.55, rollDrag: 0.03, topSpeed: 0.84, roughness: 0.6,
    markR: 0.25, markG: 0.19, markB: 0.13, puffR: 0.6, puffG: 0.49, puffB: 0.36, puffAmount: 1.3,
  },
  // Surface.Mud — hardly any grip, holds the wheels
  {
    ...BASE_PARAMS[Surface.Grass], label: 'Błoto', longGrip: 0.46, latGrip: 0.4, stiffness: 0.5, rollRes: 1, rollDrag: 0.07, topSpeed: 0.62, roughness: 0.5,
    markR: 0.13, markG: 0.09, markB: 0.05, puffR: 0.25, puffG: 0.18, puffB: 0.11, puffAmount: 1.6,
  },
  // Surface.Sand — smooth but deep: heavy going
  {
    ...BASE_PARAMS[Surface.Gravel], label: 'Piasek', longGrip: 0.54, latGrip: 0.5, stiffness: 0.5, rollRes: 1.1, rollDrag: 0.06, topSpeed: 0.66, roughness: 0.3,
    markR: 0.45, markG: 0.38, markB: 0.26, puffR: 0.8, puffG: 0.71, puffB: 0.54,
  },
  // Surface.Water — stones and silt under it; the wave in front of the car comes on top (driftPhysics.ts)
  {
    ...BASE_PARAMS[Surface.Grass], label: 'Woda', longGrip: 0.58, latGrip: 0.52, stiffness: 0.65, rollRes: 0.7, rollDrag: 0.05, topSpeed: 0.75, roughness: 0.45, fx: 'water',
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
  // PaintContainer.tsx — paved driveway and floor of the paint shop on the lawn
  { ...PAINT_PAD_RECT, surface: Surface.Concrete, name: 'Podjazd do lakierni' },
];

const ZONE_COUNT = SURFACE_ZONES.length;

/** Raster resolution (m) */
const CELL = 1.0;

type Pt = readonly [number, number];
type Layer =
  | { kind: 'line'; pts: readonly Pt[]; half: number; surface: Surface }
  | { kind: 'poly'; pts: readonly Pt[]; surface: Surface };
const line = (pts: readonly Pt[], width: number, surface: Surface): Layer => ({ kind: 'line', pts, half: width / 2, surface });
const poly = (pts: readonly Pt[], surface: Surface): Layer => ({ kind: 'poly', pts, surface });

/** Site ground layers BOTTOM to TOP, mirroring the mesh stacking in ExteriorYard (later layers paint over earlier) */
const SITE_LAYERS: Layer[] = [
  line(SITE_BIKE_PATH, SITE_BIKE_PATH_WIDTH, Surface.Asphalt),
  line(SITE_ROAD, SITE_ROAD_WIDTH, Surface.Asphalt),
  line(SITE_GATE_ROAD, SITE_GATE_ROAD_WIDTH, Surface.Concrete),
  poly(SITE_GATE_APRON, Surface.Concrete),
  poly(ESTATE_POLYGON, Surface.Concrete),
  ...SITE_GREEN.map((g) => poly(g.pts, g.kind === 'dirt' ? Surface.Dirt : Surface.Grass)),
  line(SITE_TRACK, 3.6, Surface.Dirt), // dirt track (top layer)
];

/** The same for Tor Krzywa (TorKrzywa.tsx) */
const krzywaLayers = (): Layer[] => [
  line(RACE_TRACK_ACCESS, RACE_TRACK_ACCESS_WIDTH, Surface.Asphalt),
  poly(RACE_TRACK_RUNWAY, Surface.Concrete),
  ...RACE_TRACK_ROADS.map((pts) => line(pts, RACE_TRACK_ROAD_WIDTH, Surface.Concrete)),
  ...[...RACE_TRACK_LINES].sort((a, b) => b.width - a.width).map((l) => line(l.pts, l.width, Surface.Asphalt)),
  // Raised Tor Krzywa kerbs (painted last so riding a kerb triggers rumble audio & suspension kick)
  ...getTorKrzywaKerbStrips().map((k) => line(k.pts, k.width + 0.35, Surface.Kerb)),
];

const POZNAN_SURFACE: Record<PoznanGround, Surface> = {
  asphalt: Surface.Asphalt,
  kerb: Surface.Kerb,
  gravel: Surface.Gravel,
  concrete: Surface.Concrete,
  grass: Surface.Grass,
};

/** What lies on a rectangle of the world, painted once from its layers */
class SurfaceRaster {
  private readonly nx: number;
  private readonly nz: number;
  private cells: Uint8Array | null = null;

  constructor(private readonly x0: number, private readonly z0: number, x1: number, z1: number, private readonly layers: () => Layer[]) {
    this.nx = Math.ceil((x1 - x0) / CELL);
    this.nz = Math.ceil((z1 - z0) / CELL);
  }

  at(x: number, z: number): Surface {
    const ix = Math.floor((x - this.x0) / CELL);
    const iz = Math.floor((z - this.z0) / CELL);
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return Surface.Grass;
    return this.build()[ix * this.nz + iz] as Surface;
  }

  /** A few 100k cells, tens of ms */
  build(): Uint8Array {
    if (this.cells) return this.cells;
    const grid = this.cells = new Uint8Array(this.nx * this.nz).fill(Surface.Grass); // meadow, verges, field
    for (const layer of this.layers()) this.paint(grid, layer);
    return grid;
  }

  /** Paint one layer into the grid, testing only cells inside its (per-segment) bounding boxes */
  private paint(grid: Uint8Array, layer: Layer): void {
    const { x0: ox, z0: oz, nx, nz } = this;
    const column = (x: number) => Math.max(0, Math.min(nx - 1, Math.floor((x - ox) / CELL)));
    const row = (z: number) => Math.max(0, Math.min(nz - 1, Math.floor((z - oz) / CELL)));
    if (layer.kind === 'poly') {
      const pts = layer.pts as [number, number][];
      const xs = pts.map((p) => p[0]);
      const zs = pts.map((p) => p[1]);
      const [iz0, iz1] = [row(Math.min(...zs)), row(Math.max(...zs))];
      for (let ix = column(Math.min(...xs)); ix <= column(Math.max(...xs)); ix++) {
        const x = ox + (ix + 0.5) * CELL;
        for (let iz = iz0; iz <= iz1; iz++) {
          if (pointInPolygon(x, oz + (iz + 0.5) * CELL, pts)) grid[ix * nz + iz] = layer.surface;
        }
      }
      return;
    }
    const { pts, half } = layer;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz || 1e-9;
      const [iz0, iz1] = [row(Math.min(az, bz) - half), row(Math.max(az, bz) + half)];
      for (let ix = column(Math.min(ax, bx) - half); ix <= column(Math.max(ax, bx) + half); ix++) {
        const x = ox + (ix + 0.5) * CELL;
        for (let iz = iz0; iz <= iz1; iz++) {
          const z = oz + (iz + 0.5) * CELL;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
          const ex = x - (ax + t * dx);
          const ez = z - (az + t * dz);
          if (ex * ex + ez * ez <= half * half) grid[ix * nz + iz] = layer.surface;
        }
      }
    }
  }
}

const siteRaster = new SurfaceRaster(SITE_BOUNDS.X_MIN, SITE_BOUNDS.Z_MIN, SITE_BOUNDS.X_MAX, SITE_BOUNDS.Z_MAX, () => SITE_LAYERS);
const krzywaRaster = new SurfaceRaster(...KRZYWA_PLATE, krzywaLayers);

// Prebuilt when the browser is idle after load, else on the first lookup
if (typeof window !== 'undefined') {
  const prebuild = () => { siteRaster.build(); };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(prebuild, { timeout: 4000 });
  else window.setTimeout(prebuild, 1500);
}

/** 0..1, follows the weather (weather.ts) */
export let groundWetness = 0;
export function setGroundWetness(wetness: number): void { groundWetness = wetness; }
/** From here on earth is mud */
const SOAKED = 0.6;

/** Surface type under world point (x, z). Safe to call per wheel per frame. */
export function getSurfaceAt(x: number, z: number): Surface {
  const s = mappedSurfaceAt(x, z);
  if (s === Surface.Dirt && groundWetness > SOAKED) return Surface.Mud;
  // Petrol stations have a slab of their own where the map knows only a lawn
  return (s === Surface.Grass || s === Surface.Gravel || s === Surface.GravelRoad) && onForecourt(x, z) ? Surface.Concrete : s;
}

function mappedSurfaceAt(x: number, z: number): Surface {
  if (isInPoznan(x, z)) {
    const ground = isAboveCircuit(x, z) ? 'grass' : poznanGroundAt(x, z);
    // Around the circuit, and on the viaduct over it, the tiles know better
    return ground === 'grass' ? citySurfaceAt(x, z) as Surface : POZNAN_SURFACE[ground];
  }
  if (isInKrzywa(x, z)) return krzywaRaster.at(x, z);
  for (let i = 0; i < ZONE_COUNT; i++) {
    const zone = SURFACE_ZONES[i];
    if (x >= zone.xMin && x <= zone.xMax && z >= zone.zMin && z <= zone.zMax) {
      return zone.surface;
    }
  }
  // The tiles know the ground of the kart tracks only as a paved yard
  const kart = kartSiteAt(x, z);
  if (kart) {
    const ground = kartGroundAt(kart.road, x, z);
    if (ground) return ground === 'kerb' ? Surface.Kerb : Surface.Asphalt;
  }
  if (isPositionInsideHalina(x, z)) return Surface.HallFloor;
  if (!isOnSite(x, z)) return citySurfaceAt(x, z) as Surface;
  return siteRaster.at(x, z);
}

/** How high a race track's kerb lifts a wheel above the ground (m); those of the city are part of cityHeightAt */
export function trackKerbLift(x: number, z: number): number {
  if (isInPoznan(x, z)) return poznanKerbLift(x, z);
  if (isInKrzywa(x, z)) return torKrzywaKerbLift(x, z);
  const kart = kartSiteAt(x, z);
  return kart ? kartKerbLift(kart.road, x, z) : 0;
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
