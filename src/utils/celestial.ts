import { SITE_LATITUDE, SITE_LONGITUDE, horizonToWorld } from './dayCycle';

/**
 * Night sky geometry for Smardzów: star field rotation, the Moon's real position and the Milky Way.
 * Pure functions, no three.js.
 *
 * Everything is a function of (year, integer day of year, hour), i.e. exactly what the host already
 * synchronises. RA/Dec of the Moon is taken once per day so that the clock wrapping from 24:00 to 0:00
 * on a fixed season day never makes the Moon or the stars jump.
 */

type Vec3 = [number, number, number];
const DEG = Math.PI / 180;

/** Days since J2000.0 at 12:00 UT of a day of year */
function daysSinceJ2000(year: number, doy: number): number {
  return (Date.UTC(year, 0, 1, 12) - Date.UTC(2000, 0, 1, 12)) / 86400000 + (doy - 1);
}

/** Local sidereal angle (degrees). One turn per clock day: seamless at midnight on a fixed day */
export function siderealAngle(year: number, doy: number, hourUtc: number): number {
  const d = daysSinceJ2000(year, doy);
  const gmst = 280.46062 + 360.98564737 * d + 360 * ((hourUtc - 12) / 24);
  return (((gmst + SITE_LONGITUDE) % 360) + 360) % 360;
}

/** Equatorial direction (degrees) -> world unit vector for a local sidereal angle */
export function equatorialToWorld(raDeg: number, decDeg: number, lstDeg: number): Vec3 {
  const H = (lstDeg - raDeg) * DEG;
  const dec = decDeg * DEG;
  const lat = SITE_LATITUDE * DEG;
  const sinAlt = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  // Azimuth from north, clockwise
  const az = Math.atan2(-Math.cos(dec) * Math.sin(H), Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.cos(H) * Math.sin(lat));
  return horizonToWorld(alt, az);
}

/** Column vectors of the equatorial -> world rotation (x: RA 0h, y: RA 6h, z: north celestial pole) */
export function equatorialBasis(lstDeg: number): [Vec3, Vec3, Vec3] {
  return [equatorialToWorld(0, 0, lstDeg), equatorialToWorld(90, 0, lstDeg), equatorialToWorld(0, 90, lstDeg)];
}

export function raDecToVec(raDeg: number, decDeg: number): Vec3 {
  const c = Math.cos(decDeg * DEG);
  return [c * Math.cos(raDeg * DEG), c * Math.sin(raDeg * DEG), Math.sin(decDeg * DEG)];
}

/** Galactic basis in equatorial coordinates (J2000): centre, 90 deg along the plane, north pole */
export const GALACTIC_CENTER = raDecToVec(266.405, -28.936);
export const GALACTIC_POLE = raDecToVec(192.859, 27.128);
export const GALACTIC_EAST: Vec3 = [
  GALACTIC_POLE[1] * GALACTIC_CENTER[2] - GALACTIC_POLE[2] * GALACTIC_CENTER[1],
  GALACTIC_POLE[2] * GALACTIC_CENTER[0] - GALACTIC_POLE[0] * GALACTIC_CENTER[2],
  GALACTIC_POLE[0] * GALACTIC_CENTER[1] - GALACTIC_POLE[1] * GALACTIC_CENTER[0],
];

/** Geocentric Moon (RA, Dec in degrees), truncated lunar theory: ~0.3 deg accuracy */
export function moonRaDec(year: number, doy: number): { ra: number; dec: number } {
  const d = daysSinceJ2000(year, doy);
  const L = 218.316 + 13.176396 * d;
  const M = (134.963 + 13.064993 * d) * DEG;
  const F = (93.272 + 13.22935 * d) * DEG;
  const Ms = (357.529 + 0.98560028 * d) * DEG;
  const D = (297.85 + 12.190749 * d) * DEG;
  const lon =
    (L + 6.289 * Math.sin(M) + 1.274 * Math.sin(2 * D - M) + 0.658 * Math.sin(2 * D) + 0.214 * Math.sin(2 * M) - 0.186 * Math.sin(Ms)) *
    DEG;
  const lat = (5.128 * Math.sin(F) + 0.281 * Math.sin(M + F) + 0.278 * Math.sin(M - F)) * DEG;
  const e = 23.4393 * DEG;
  const x = Math.cos(lat) * Math.cos(lon);
  const y = Math.cos(e) * Math.cos(lat) * Math.sin(lon) - Math.sin(e) * Math.sin(lat);
  const z = Math.sin(e) * Math.cos(lat) * Math.sin(lon) + Math.cos(e) * Math.sin(lat);
  return { ra: ((Math.atan2(y, x) / DEG) + 360) % 360, dec: Math.asin(z) / DEG };
}

/** World direction of the Moon */
export function moonPosition(year: number, doy: number, hourUtc: number): Vec3 {
  const { ra, dec } = moonRaDec(year, doy);
  return equatorialToWorld(ra, dec, siderealAngle(year, doy, hourUtc));
}

/** Illuminated fraction 0 (new) .. 1 (full) from the Sun-Moon separation */
export function moonIllumination(sunDir: readonly number[], moonDir: readonly number[]): number {
  const c = sunDir[0] * moonDir[0] + sunDir[1] * moonDir[1] + sunDir[2] * moonDir[2];
  return Math.max(0, Math.min(1, (1 - c) / 2));
}

/**
 * Bright stars visible from 51 N: RA (hours), Dec (degrees), visual magnitude, B-V colour index.
 * Enough to recognise the Big Dipper, Cassiopeia, Orion, the Summer Triangle, Leo...
 */
export const BRIGHT_STARS: ReadonlyArray<readonly [number, number, number, number]> = [
  [6.752, -16.72, -1.46, 0.0], [14.261, 19.18, -0.05, 1.23], [18.616, 38.78, 0.03, 0.0], [5.278, 45.998, 0.08, 0.8],
  [5.242, -8.2, 0.13, -0.03], [7.655, 5.22, 0.34, 0.42], [5.919, 7.41, 0.5, 1.85], [19.846, 8.87, 0.77, 0.22],
  [4.599, 16.51, 0.85, 1.54], [13.42, -11.16, 0.97, -0.23], [16.49, -26.43, 1.09, 1.83], [7.755, 28.03, 1.14, 1.0],
  [22.961, -29.62, 1.16, 0.09], [20.69, 45.28, 1.25, 0.09], [10.139, 11.97, 1.35, -0.11], [7.577, 31.89, 1.58, 0.03],
  // Orion
  [5.418, 6.35, 1.64, -0.22], [5.603, -1.2, 1.69, -0.18], [5.679, -1.94, 1.77, -0.21], [5.533, -0.3, 2.23, -0.22],
  [5.796, -9.67, 2.09, -0.17], [5.588, 9.93, 3.33, -0.18], [5.59, -5.91, 2.77, -0.24],
  // Big Dipper and Polaris
  [11.062, 61.75, 1.79, 1.07], [11.031, 56.38, 2.37, -0.02], [11.897, 53.69, 2.44, 0.0], [12.257, 57.03, 3.31, 0.08],
  [12.9, 55.96, 1.77, -0.02], [13.399, 54.93, 2.27, 0.02], [13.792, 49.31, 1.86, -0.19], [2.53, 89.26, 1.98, 0.6],
  [14.845, 74.16, 2.08, 1.47], [15.345, 71.83, 3.05, 0.05],
  // Cassiopeia
  [0.675, 56.54, 2.23, 1.17], [0.153, 59.15, 2.27, 0.34], [0.945, 60.72, 2.47, -0.15], [1.43, 60.24, 2.68, 0.13], [1.907, 63.67, 3.38, -0.15],
  // Cygnus, Lyra, Aquila
  [20.37, 40.26, 2.2, 0.68], [19.749, 45.13, 2.87, -0.03], [20.77, 33.97, 2.46, 1.03], [19.512, 27.96, 3.08, 1.13],
  [18.835, 33.36, 3.45, 0.0], [18.982, 32.69, 3.24, -0.05], [19.771, 10.61, 2.72, 1.52], [19.09, 13.86, 2.99, 0.01],
  // Pegasus, Andromeda, Perseus, Auriga, Taurus
  [23.079, 15.21, 2.49, -0.04], [23.063, 28.08, 2.42, 1.67], [0.22, 15.18, 2.83, -0.23], [0.14, 29.09, 2.06, -0.11],
  [1.162, 35.62, 2.05, 1.58], [2.065, 42.33, 2.26, 1.37], [3.405, 49.86, 1.79, 0.48], [3.136, 40.96, 2.12, -0.05],
  [5.992, 44.95, 1.9, 0.03], [5.438, 28.61, 1.65, -0.13], [3.791, 24.11, 2.87, -0.09], [2.12, 23.46, 2.0, 1.15],
  // Leo, Bootes, Corona, Hercules, Virgo, Gemini, Scorpius, Ophiuchus, Draco
  [11.818, 14.57, 2.14, 0.09], [10.333, 19.84, 2.08, 1.15], [11.235, 20.52, 2.56, 0.12], [15.578, 26.71, 2.23, -0.02],
  [14.75, 27.07, 2.37, 0.97], [13.911, 18.4, 2.68, 0.58], [16.503, 21.49, 2.77, 0.94], [16.688, 31.6, 2.81, 0.65],
  [13.036, 10.96, 2.83, 0.94], [6.629, 16.4, 1.93, 0.0], [6.383, 22.51, 2.88, 1.64], [16.005, -22.62, 2.32, -0.12],
  [17.582, 12.56, 2.08, 0.15], [17.943, 51.49, 2.23, 1.52], [6.378, -17.96, 1.98, -0.23], [6.977, -28.97, 1.5, -0.21],
  [7.14, -26.39, 1.84, 0.67], [9.46, -8.66, 1.98, 1.44], [21.736, 9.88, 2.39, 1.53], [21.31, 62.59, 2.45, 0.22],
];

/** Approximate linear RGB of a star from its B-V index */
export function starColor(bv: number): Vec3 {
  const t = Math.max(-0.3, Math.min(1.8, bv));
  if (t < 0.4) {
    const k = (t + 0.3) / 0.7;
    return [0.62 + 0.38 * k, 0.76 + 0.22 * k, 1];
  }
  const k = (t - 0.4) / 1.4;
  return [1, 0.96 - 0.4 * k, 0.92 - 0.67 * k];
}
