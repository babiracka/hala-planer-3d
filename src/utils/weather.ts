import { setGroundWetness, Surface } from './surfaces';
import type { PaletteWeather } from './dayCycle';

/**
 * Weather presets and the weather -> tyre grip link.
 *
 * Grip: `updateSurfaceContact` (driftPhysics.ts) multiplies every wheel's surface grip by
 * `WEATHER_GRIP_*[surface]`. The arrays are rewritten from the current wetness / snow cover by
 * `updateWeatherGrip` (called by the environment store), so physics pays one typed-array read per wheel.
 * The epoxy hall floor is under a roof and always keeps factor 1.
 */

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow';

export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'cloudy', 'rain', 'storm', 'fog', 'snow'];

export type PrecipKind = 'none' | 'rain' | 'snow';

/** Shape and mood of the cloud layer (heights in km) */
export interface CloudLook {
  /** Share of the sky filled by cloud volume, 0..1 (drives the noise threshold) */
  coverage: number;
  /** Optical density multiplier */
  density: number;
  base: number;
  thickness: number;
  /** 0 = flat stratus sheet, 1 = towering cumulus */
  cumulus: number;
  /** How much passing clouds dim the direct light on the ground */
  shadow: number;
}

export interface WeatherPreset extends PaletteWeather {
  clouds: CloudLook;
  label: string;
  precip: PrecipKind;
  /** 0..1 share of the particle budget in use */
  precipIntensity: number;
  /** Ground wetness the weather converges to (0 dry .. 1 soaked) */
  wetTarget: number;
  /** Snow cover the weather converges to (0..1) */
  snowTarget: number;
  /** Lightning flashes */
  lightning: boolean;
}

export const WEATHER_PRESETS: Record<WeatherKind, WeatherPreset> = {
  clear: {
    label: 'Słońce',
    clouds: { coverage: 0.23, density: 1, base: 1.4, thickness: 1.2, cumulus: 1, shadow: 0.55 },
    cloudCover: 0,
    sunMul: 1,
    fogNear: 150,
    fogFar: 480,
    haze: 0,
    precip: 'none',
    precipIntensity: 0,
    wetTarget: 0,
    snowTarget: 0,
    lightning: false,
  },
  cloudy: {
    label: 'Pochmurno',
    clouds: { coverage: 0.68, density: 1, base: 1.2, thickness: 1.3, cumulus: 0.65, shadow: 0.5 },
    cloudCover: 0.8,
    sunMul: 0.38,
    fogNear: 120,
    fogFar: 420,
    haze: 0.2,
    precip: 'none',
    precipIntensity: 0,
    wetTarget: 0,
    snowTarget: 0,
    lightning: false,
  },
  rain: {
    label: 'Deszcz',
    clouds: { coverage: 0.84, density: 1.1, base: 0.9, thickness: 1.7, cumulus: 0.3, shadow: 0.25 },
    cloudCover: 1,
    sunMul: 0.16,
    fogNear: 50,
    fogFar: 260,
    haze: 0.45,
    precip: 'rain',
    precipIntensity: 0.75,
    wetTarget: 1,
    snowTarget: 0,
    lightning: false,
  },
  storm: {
    label: 'Burza',
    clouds: { coverage: 0.86, density: 1.7, base: 0.75, thickness: 3.2, cumulus: 0.8, shadow: 0.3 },
    cloudCover: 1,
    sunMul: 0.08,
    fogNear: 35,
    fogFar: 200,
    haze: 0.55,
    precip: 'rain',
    precipIntensity: 1,
    wetTarget: 1,
    snowTarget: 0,
    lightning: true,
  },
  fog: {
    label: 'Mgła',
    clouds: { coverage: 0.85, density: 0.7, base: 0.6, thickness: 0.6, cumulus: 0.1, shadow: 0 },
    cloudCover: 0.7,
    sunMul: 0.3,
    fogNear: 4,
    fogFar: 85,
    haze: 1,
    precip: 'none',
    precipIntensity: 0,
    wetTarget: 0.25,
    snowTarget: 0,
    lightning: false,
  },
  snow: {
    label: 'Śnieg',
    clouds: { coverage: 0.95, density: 0.8, base: 0.8, thickness: 1.2, cumulus: 0.15, shadow: 0.15 },
    cloudCover: 0.95,
    sunMul: 0.25,
    fogNear: 30,
    fogFar: 210,
    haze: 0.6,
    precip: 'snow',
    precipIntensity: 0.8,
    wetTarget: 0.35,
    snowTarget: 1,
    lightning: false,
  },
};

export function isWeatherKind(v: unknown): v is WeatherKind {
  return typeof v === 'string' && (WEATHER_KINDS as readonly string[]).includes(v);
}

/**
 * Grip at full wetness / full snow cover, per surface (index = Surface enum).
 * Wet asphalt & concrete lose ~30 %, wet paving a bit more; loose gravel and grass (already slippery)
 * lose less. Compacted snow is slippery everywhere outdoors.
 * Setts, gravel road, cycle path and sidewalk behave like paving, gravel, asphalt and paving.
 * Mud and water are wet anyway, wet sand is firmer than dry one.
 */
const WET_LONG = [1, 0.7, 0.72, 0.66, 0.85, 0.82, 0.58, 0.66, 0.85, 0.72, 0.66, 0.8, 0.92, 1.05, 1];
const WET_LAT = [1, 0.74, 0.76, 0.7, 0.88, 0.85, 0.6, 0.7, 0.88, 0.76, 0.7, 0.82, 0.92, 1.05, 1];
const WET_STIFF = [1, 0.9, 0.9, 0.88, 0.95, 0.95, 0.82, 0.88, 0.95, 0.9, 0.88, 0.9, 0.95, 1.05, 1];
const SNOW_LONG = [1, 0.36, 0.36, 0.35, 0.48, 0.5, 0.32, 0.35, 0.48, 0.36, 0.35, 0.48, 0.7, 0.6, 0.9];
const SNOW_LAT = [1, 0.4, 0.4, 0.38, 0.52, 0.55, 0.34, 0.38, 0.52, 0.4, 0.38, 0.52, 0.75, 0.62, 0.9];
const SNOW_STIFF = [1, 0.6, 0.6, 0.6, 0.7, 0.72, 0.55, 0.6, 0.7, 0.6, 0.6, 0.7, 0.8, 0.75, 1];

const SURFACE_COUNT = WET_LONG.length;
export const WEATHER_GRIP_LONG = new Float32Array(SURFACE_COUNT).fill(1);
export const WEATHER_GRIP_LAT = new Float32Array(SURFACE_COUNT).fill(1);
export const WEATHER_GRIP_STIFF = new Float32Array(SURFACE_COUNT).fill(1);

/**
 * Rewrites the grip tables for the given wetness and snow cover (0..1 each).
 * Snow dominates wetness: the factor is the lower of the two curves.
 */
export function updateWeatherGrip(wetness: number, snow: number): void {
  setGroundWetness(wetness * (1 - snow));
  for (let s = 0; s < SURFACE_COUNT; s++) {
    if (s === Surface.HallFloor) {
      WEATHER_GRIP_LONG[s] = 1;
      WEATHER_GRIP_LAT[s] = 1;
      WEATHER_GRIP_STIFF[s] = 1;
      continue;
    }
    const wl = 1 + (WET_LONG[s] - 1) * wetness;
    const wa = 1 + (WET_LAT[s] - 1) * wetness;
    const ws = 1 + (WET_STIFF[s] - 1) * wetness;
    const sl = 1 + (SNOW_LONG[s] - 1) * snow;
    const sa = 1 + (SNOW_LAT[s] - 1) * snow;
    const ss = 1 + (SNOW_STIFF[s] - 1) * snow;
    WEATHER_GRIP_LONG[s] = Math.min(wl, sl);
    WEATHER_GRIP_LAT[s] = Math.min(wa, sa);
    WEATHER_GRIP_STIFF[s] = Math.min(ws, ss);
  }
}
