/**
 * Day cycle math for Smardzów (~51.1°N, 17.2°E, Polish time CET/CEST).
 *
 * Pure functions only (no three.js, no DOM): sun position from the local clock and the date,
 * and the lighting palette (sun, sky, fog, ambient, IBL) for a given sun altitude and weather.
 *
 * World axes (see smardzowSite.ts): -X = North, +X = South, -Z = East, +Z = West, +Y = up.
 */

export const SITE_LATITUDE = 51.1;
export const SITE_LONGITUDE = 17.2;

const DEG = Math.PI / 180;

export type Season = 'today' | 'spring' | 'summer' | 'autumn' | 'winter';

/** Representative day of year for the season presets (equinoxes / solstices) */
const SEASON_DAY: Record<Exclude<Season, 'today'>, number> = {
  spring: 80, // 21.03
  summer: 172, // 21.06
  autumn: 266, // 23.09
  winter: 355, // 21.12
};

export function dayOfYear(date: Date): number {
  const start = Date.UTC(date.getFullYear(), 0, 0);
  const now = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((now - start) / 86400000);
}

export function seasonDayOfYear(season: Season, today: Date = new Date()): number {
  return season === 'today' ? dayOfYear(today) : SEASON_DAY[season];
}

/**
 * Polish UTC offset for a day of year: CEST (+2) between the last Sunday of March and the last
 * Sunday of October, otherwise CET (+1). Approximated with fixed days (≈ 27.03 .. 27.10): the exact
 * Sunday shifts the sun by one hour for a few days a year at most.
 */
export function polishUtcOffset(doy: number): number {
  return doy >= 86 && doy < 300 ? 2 : 1;
}

export interface SunPosition {
  /** Altitude above the horizon (degrees, negative below) */
  altitudeDeg: number;
  /** Azimuth clockwise from true north (degrees, 0..360) */
  azimuthDeg: number;
  /** Unit vector from the scene towards the sun, world space */
  dir: [number, number, number];
}

/**
 * Sun altitude/azimuth (NOAA general solar position equations, ~0.5° accuracy).
 * @param doy day of year (1..366)
 * @param localHour local clock hour in Polish time, 0..24 (decimal)
 */
export function sunPosition(
  doy: number,
  localHour: number,
  lat = SITE_LATITUDE,
  lon = SITE_LONGITUDE,
  utcOffset = polishUtcOffset(doy)
): SunPosition {
  const hourUtc = localHour - utcOffset;
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (hourUtc - 12) / 24);
  const eqTime =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  const trueSolarMin = localHour * 60 + eqTime + 4 * lon - 60 * utcOffset;
  const hourAngle = (trueSolarMin / 4 - 180) * DEG;
  const latR = lat * DEG;

  const cosZen = Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(hourAngle);
  const zenith = Math.acos(Math.max(-1, Math.min(1, cosZen)));
  const altitude = Math.PI / 2 - zenith;
  // Azimuth from north, clockwise (east = 90°)
  let az = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(latR) - Math.tan(decl) * Math.cos(latR)) + Math.PI;
  az = ((az % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

  return {
    altitudeDeg: altitude / DEG,
    azimuthDeg: az / DEG,
    dir: horizonToWorld(altitude, az),
  };
}

/** Altitude/azimuth (radians) -> world unit vector (-X north, -Z east, +Y up) */
export function horizonToWorld(altitude: number, azimuth: number): [number, number, number] {
  const c = Math.cos(altitude);
  return [-Math.cos(azimuth) * c, Math.sin(altitude), -Math.sin(azimuth) * c];
}

/**
 * Moon direction: roughly opposite the sun (full-moon-like path) and tilted a little, so it rides
 * high at midnight and sets around sunrise. Phases are ignored on purpose.
 */
export function moonDirection(sunDir: readonly [number, number, number]): [number, number, number] {
  const x = -sunDir[0];
  const y = -sunDir[1] + 0.12;
  const z = -sunDir[2] + 0.18;
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

// ---------------------------------------------------------------------------
// Lighting palette
// ---------------------------------------------------------------------------

export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function scale(a: Rgb, s: number): Rgb {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Weather inputs the palette needs (see weather.ts) */
export interface PaletteWeather {
  /** 0 = clear sky, 1 = full overcast */
  cloudCover: number;
  /** Direct sun multiplier (overcast/rain dim the key light) */
  sunMul: number;
  /** Fog distances in metres at full daylight */
  fogNear: number;
  fogFar: number;
  /** Extra greyness of the fog/horizon (0..1) */
  haze: number;
}

export interface LightingPalette {
  /** 0 = deep night, 1 = full day (smooth through twilight) */
  daylight: number;
  /** Whether the key light currently follows the moon (sun well below the horizon) */
  moonKey: boolean;
  keyIntensity: number;
  keyColor: Rgb;
  hemiSky: Rgb;
  hemiGround: Rgb;
  hemiIntensity: number;
  ambientIntensity: number;
  ambientColor: Rgb;
  skyZenith: Rgb;
  skyHorizon: Rgb;
  /** Sun disc / glow colour in the sky shader */
  sunGlow: Rgb;
  fogColor: Rgb;
  fogNear: number;
  fogFar: number;
  /** Multiplier for car IBL reflections (studio bake) */
  iblFactor: number;
  /** 0..1 star visibility */
  stars: number;
  /** 0..1: artificial lights (yard lamps, car lights) on */
  lamps: number;
}

const C = {
  dayZenith: hexToRgb('#3f7fc4'),
  dayHorizon: hexToRgb('#c8dcf0'),
  sunsetZenith: hexToRgb('#34548a'),
  sunsetHorizon: hexToRgb('#f0a462'),
  nightZenith: hexToRgb('#03060f'),
  nightHorizon: hexToRgb('#0d1528'),
  overcastDay: hexToRgb('#a4abb3'),
  overcastNight: hexToRgb('#0b0e13'),
  sunNoon: hexToRgb('#fff4e2'),
  sunLow: hexToRgb('#ff9a4d'),
  moon: hexToRgb('#a9bdff'),
  hemiDaySky: hexToRgb('#eef5ff'),
  hemiDusk: hexToRgb('#e7b896'),
  hemiNight: hexToRgb('#25304d'),
  groundDay: hexToRgb('#7d8794'),
  groundNight: hexToRgb('#141820'),
};

/**
 * Lighting palette for a sun altitude (degrees) and weather. The midday clear values match the
 * scene's previous fixed lighting (sun 1.7, hemisphere 0.75, ambient 0.16, sky #c8dcf0).
 */
export function computePalette(sunAltDeg: number, w: PaletteWeather): LightingPalette {
  const daylight = smoothstep(-8, 8, sunAltDeg);
  const sunUp = smoothstep(-1.5, 10, sunAltDeg);
  // Golden hour: strongest when the sun is low but above the horizon
  const golden = smoothstep(-6, 2, sunAltDeg) * (1 - smoothstep(4, 22, sunAltDeg));
  const overcast = w.cloudCover;

  const moonKey = sunAltDeg < -4;
  const moonUp = 1 - smoothstep(-10, -4, sunAltDeg);

  // Key light: sun by day, moon by night (same directional light, so the light count never changes)
  const sunColor = mix(C.sunNoon, C.sunLow, golden * (1 - overcast * 0.6));
  const keyIntensity = moonKey ? 0.2 * moonUp * (1 - overcast * 0.85) : 1.7 * sunUp * w.sunMul;
  const keyColor = moonKey ? C.moon : sunColor;

  // Sky gradient: night -> sunset -> day, then washed out by cloud cover
  const zenithClear = mix(mix(C.nightZenith, C.sunsetZenith, smoothstep(-12, 0, sunAltDeg)), C.dayZenith, smoothstep(0, 18, sunAltDeg));
  const horizonClear = mix(
    mix(C.nightHorizon, C.sunsetHorizon, smoothstep(-10, -1, sunAltDeg)),
    C.dayHorizon,
    smoothstep(2, 16, sunAltDeg)
  );
  const overcastCol = mix(C.overcastNight, C.overcastDay, daylight);
  const skyZenith = mix(zenithClear, scale(overcastCol, 0.92), overcast * 0.9);
  const skyHorizon = mix(horizonClear, overcastCol, Math.min(1, overcast * 0.85 + w.haze * 0.5));

  const hemiSkyClear = mix(mix(C.hemiNight, C.hemiDusk, smoothstep(-8, 0, sunAltDeg)), C.hemiDaySky, smoothstep(2, 15, sunAltDeg));
  const hemiSky = mix(hemiSkyClear, mix(C.hemiNight, hexToRgb('#dfe4ea'), daylight), overcast * 0.6);
  const hemiGround = mix(C.groundNight, C.groundDay, daylight);
  // Overcast skies are bright and diffuse: more fill to compensate for the dimmer sun
  const hemiIntensity = lerp(0.16, 0.75, daylight) * (1 + overcast * 0.25);
  const ambientIntensity = lerp(0.07, 0.16, daylight);
  const ambientColor = mix(hexToRgb('#8ea2d8'), hexToRgb('#f5f8fc'), daylight);

  const fogColor = mix(skyHorizon, overcastCol, w.haze * 0.6);
  // Night shortens visibility a little (darker horizon reads as closer)
  const fogNear = w.fogNear * lerp(0.7, 1, daylight);
  const fogFar = w.fogFar * lerp(0.75, 1, daylight);

  return {
    daylight,
    moonKey,
    keyIntensity,
    keyColor,
    hemiSky,
    hemiGround,
    hemiIntensity,
    ambientIntensity,
    ambientColor,
    skyZenith,
    skyHorizon,
    sunGlow: mix(sunColor, hexToRgb('#ffffff'), overcast * 0.5),
    fogColor,
    fogNear,
    fogFar,
    iblFactor: lerp(0.12, 1, daylight) * (1 - overcast * 0.25),
    stars: (1 - smoothstep(-14, -4, sunAltDeg)) * (1 - overcast),
    // Overcast dusk switches the lamps on a little earlier
    lamps: 1 - smoothstep(-5 + overcast * 3, 3 + overcast * 3, sunAltDeg),
  };
}

/** Formats a decimal hour as HH:MM */
export function formatHour(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  let hh = Math.floor(h);
  let mm = Math.round((h - hh) * 60);
  if (mm === 60) {
    mm = 0;
    hh = (hh + 1) % 24;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
