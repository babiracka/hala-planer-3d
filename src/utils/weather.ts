import { Surface } from './surfaces';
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

export interface WeatherPreset extends PaletteWeather {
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
 */
const WET_LONG = [1, 0.7, 0.72, 0.66, 0.85, 0.82, 0.58];
const WET_LAT = [1, 0.74, 0.76, 0.7, 0.88, 0.85, 0.6];
const WET_STIFF = [1, 0.9, 0.9, 0.88, 0.95, 0.95, 0.82];
const SNOW_LONG = [1, 0.36, 0.36, 0.35, 0.48, 0.5, 0.32];
const SNOW_LAT = [1, 0.4, 0.4, 0.38, 0.52, 0.55, 0.34];
const SNOW_STIFF = [1, 0.6, 0.6, 0.6, 0.7, 0.72, 0.55];

const SURFACE_COUNT = 7;
export const WEATHER_GRIP_LONG = new Float32Array(SURFACE_COUNT).fill(1);
export const WEATHER_GRIP_LAT = new Float32Array(SURFACE_COUNT).fill(1);
export const WEATHER_GRIP_STIFF = new Float32Array(SURFACE_COUNT).fill(1);

/**
 * Rewrites the grip tables for the given wetness and snow cover (0..1 each).
 * Snow dominates wetness: the factor is the lower of the two curves.
 */
export function updateWeatherGrip(wetness: number, snow: number): void {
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
