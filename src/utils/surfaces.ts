/**
 * Surface-dependent driving: zone map of what lies under each wheel + per-surface tire parameters.
 *
 * The zone table mirrors the ground meshes in `ExteriorYard.tsx` (yard concrete, paving strips,
 * asphalt road, grass meadow) and `Hall.tsx` (epoxy workshop floor). When the yard map changes,
 * update only `SURFACE_ZONES` below: physics, effects and HUD all read from it.
 *
 * Lookup is a linear scan over ~15 rectangles with no allocation, cheap enough for 4 wheels at 60 FPS.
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

/**
 * First match wins, so overlapping patches (paving laid on concrete) come before what they sit on.
 * Anything not covered is the grass meadow. Coordinates are world X/Z (yard meshes only offset Y).
 *
 * Gravel: the current yard has no visible gravel area, so no zone uses it yet. When the satellite
 * map adds one (e.g. a szuter lane or parking), add its rectangle here with Surface.Gravel.
 */
export const SURFACE_ZONES: readonly SurfaceZone[] = [
  // Hall.tsx — epoxy workshop floor (HALL 24.0 x 14.5)
  { xMin: 0, xMax: 24.0, zMin: 0, zMax: 14.5, surface: Surface.HallFloor, name: 'Posadzka hali' },
  // ExteriorYard.tsx — 3 m concrete ramp along the north facade
  { xMin: -3.0, xMax: 0.0, zMin: -55.5, zMax: 29.5, surface: Surface.Concrete, name: 'Rampa' },
  // Paving-stone strips (drawn just above the concrete)
  { xMin: -17.0, xMax: -13.4, zMin: 10.8, zMax: 30.9, surface: Surface.Paving, name: 'Kostka (łącznik)' },
  { xMin: -19.0, xMax: -16.2, zMin: 60.75, zMax: 67.25, surface: Surface.Paving, name: 'Kostka (plac)' },
  // Poured concrete yard & driveways
  { xMin: -14.0, xMax: 0.0, zMin: -63.5, zMax: 29.0, surface: Surface.Concrete, name: 'Pas betonowy północny' },
  { xMin: -19.0, xMax: 4.3, zMin: 29.0, zMax: 103.0, surface: Surface.Concrete, name: 'Plac betonowy' },
  { xMin: -17.0, xMax: -14.0, zMin: -2.5, zMax: 29.0, surface: Surface.Concrete, name: 'Łącznik' },
  { xMin: -22.0, xMax: -17.0, zMin: -2.5, zMax: 3.5, surface: Surface.Concrete, name: 'Łącznik (zachód)' },
  { xMin: -95.0, xMax: -14.0, zMin: -13.5, zMax: -2.5, surface: Surface.Concrete, name: 'Pas betonowy wschodni' },
  { xMin: -95.0, xMax: -19.0, zMin: 30.9, zMax: 61.0, surface: Surface.Concrete, name: 'Dziedziniec' },
  { xMin: -92.0, xMax: -19.0, zMin: 88.5, zMax: 103.0, surface: Surface.Concrete, name: 'Pas betonowy południowy' },
  { xMin: 4.3, xMax: 37.0, zMin: 88.0, zMax: 103.0, surface: Surface.Concrete, name: 'Wjazd' },
  // Public asphalt road along the southern edge
  { xMin: 36.5, xMax: 45.5, zMin: -105.5, zMax: 154.5, surface: Surface.Asphalt, name: 'Droga asfaltowa' },
];

const ZONE_COUNT = SURFACE_ZONES.length;

/** Surface type under world point (x, z). Zero-allocation, safe to call per wheel per frame. */
export function getSurfaceAt(x: number, z: number): Surface {
  for (let i = 0; i < ZONE_COUNT; i++) {
    const zone = SURFACE_ZONES[i];
    if (x >= zone.xMin && x <= zone.xMax && z >= zone.zMin && z <= zone.zMax) {
      return zone.surface;
    }
  }
  return Surface.Grass;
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
