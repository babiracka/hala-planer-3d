/**
 * Day cycle math for Smardzów (~51.1°N, 17.2°E, Polish time CET/CEST).
 *
 * Pure functions only (no three.js, no DOM): sun position from the local clock and the date,
 * and the lighting palette (sun, moon, sky, clouds, fog, ambient) for a given sun altitude and weather.
 *
 * World axes (see smardzowSite.ts): -X = North, +X = South, -Z = East, +Z = West, +Y = up.
 */

import { Rgb, SkyState, directSun, luminance, sampleSky } from './atmosphere';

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

// ---------------------------------------------------------------------------
// Lighting palette
// ---------------------------------------------------------------------------

export type { Rgb };

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function scale(a: Rgb, s: number): Rgb {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function add(a: Rgb, b: Rgb): Rgb {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

/** Same hue with luminance 1 */
function unitLuminance(c: Rgb): Rgb {
  return scale(c, 1 / Math.max(1e-9, luminance(c)));
}

const toSrgb = (x: number) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);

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
  /** sRGB, unlike the other colours here, which are scene-linear */
  keyColor: Rgb;
  /** Light of the sky on an upward-facing surface, and of the lit ground on a downward-facing one */
  fillUp: Rgb;
  fillDown: Rgb;
  /** Overall ambient level on the old hemisphere-light scale (0.75 at noon) for snow, rain, reflector */
  hemiIntensity: number;
  /** Mean radiance of a fully clouded sky */
  overcast: Rgb;
  /** Moonlit night-sky glow, added to the scattered sunlight */
  nightSky: Rgb;
  /** Direct light on the clouds and the sky light around them */
  cloudKey: Rgb;
  cloudAmbient: Rgb;
  /** Sun disc colour */
  sunDisc: Rgb;
  /** Mean horizon colour with weather haze */
  fogColor: Rgb;
  /** 0..1: how much clouds and haze hide the clear horizon */
  fogGrey: number;
  fogNear: number;
  fogFar: number;
  /** 0..1 star visibility */
  stars: number;
  /** 0..1 moonlight reaching the ground (phase x height x dusk), before clouds */
  moonlight: number;
  /** 0..1: artificial lights (yard lamps, car lights) on */
  lamps: number;
}

export interface MoonInput {
  /** Sine of the Moon's altitude */
  sinAlt: number;
  /** Illuminated fraction 0..1 */
  phase: number;
}

const MOON_SRGB: Rgb = [0.66, 0.74, 1];
/** Sun and sky at noon. Sunlit concrete has to come near the brightness of the sky above it, or the day looks like dusk */
export const NOON_FILL = 1.15;
export const NOON_KEY = 3;
/** Night level that `hemiIntensity` counts from, apart from the day's */
const NIGHT_FILL = 0.83;
/** Airglow + starlight: the floor that keeps a moonless night drivable */
const STARLIGHT: Rgb = [0.14, 0.165, 0.225];
const MOON_FILL: Rgb = [0.05, 0.07, 0.125];

const sunHere: Rgb = [0, 0, 0];
const sunAtClouds: Rgb = [0, 0, 0];
const horizonTmp: Rgb = [0, 0, 0];
let noonSun: Rgb | null = null;

/** Mean clear horizon in display units */
function meanHorizon(sky: SkyState): Rgb {
  const out: Rgb = [0, 0, 0];
  for (let i = 0; i < 5; i++) {
    sampleSky(sky.table, 0.035, (i / 4) * Math.PI, horizonTmp);
    const w = i === 0 || i === 4 ? 0.125 : 0.25;
    for (let c = 0; c < 3; c++) out[c] += horizonTmp[c] * w;
  }
  return out;
}

/** Night glow is brighter towards the horizon by this factor (matches the sky shader) */
export const NIGHT_HORIZON_GAIN = 1.7;

/**
 * Lighting palette for a sun altitude (degrees), the Moon and the (smoothed) weather. Every colour is
 * derived from the atmosphere model in atmosphere.ts; `sky` must be the state for the same altitude.
 * The midday clear level is NOON_KEY and NOON_FILL.
 */
export function computePalette(sunAltDeg: number, w: PaletteWeather, moon: MoonInput, sky: SkyState): LightingPalette {
  const daylight = smoothstep(-8, 8, sunAltDeg);
  const overcast = w.cloudCover;

  directSun(0.15, sunAltDeg, sunHere);
  directSun(2.2, sunAltDeg, sunAtClouds);
  if (!noonSun) noonSun = directSun(0.15, 60, [0, 0, 0]);

  // --- key light: sun by day, moon by night (one light, so the light count never changes) ---
  const moonKey = sunAltDeg < -4;
  const dusk = 1 - smoothstep(-9, -4, sunAltDeg);
  const moonlight = dusk * smoothstep(0, 0.2, moon.sinAlt) * moon.phase ** 1.4;
  const adapt = Math.min(2.2, sky.ratio ** -0.3);
  const sunLevel = Math.min(1.1, (luminance(sunHere) / luminance(noonSun)) * adapt);
  const keyIntensity = moonKey ? 0.85 * moonlight * (1 - overcast * 0.85) : NOON_KEY * sunLevel * w.sunMul;
  let keyColor: Rgb = moonKey ? MOON_SRGB : [1, 0.45, 0.2];
  if (!moonKey && luminance(sunHere) > 1e-7) {
    // White-balanced to the noon sun, slightly warm
    const c: Rgb = [sunHere[0] / noonSun[0], (sunHere[1] / noonSun[1]) * 0.93, (sunHere[2] / noonSun[2]) * 0.8];
    const u = unitLuminance(mix(c, scale([1, 0.93, 0.8], luminance(c)), 0.15 + overcast * 0.45));
    const peak = Math.max(u[0], u[1], u[2]);
    keyColor = [toSrgb(u[0] / peak), toSrgb(u[1] / peak), toSrgb(u[2] / peak)];
  }

  // --- ambient: sky irradiance by day, moonlit sky + starlight at night ---
  const dayLevel = NOON_FILL * Math.min(1.05, sky.ratio ** 0.42) * smoothstep(-14, -5, sunAltDeg);
  const storminess = 0.72 + 0.28 * Math.min(1, w.sunMul / 0.3);
  const cloudFill = (1 + overcast * 0.2) * storminess;
  // Mostly desaturated: the eye white-balances skylight, and a blue fill turns every shadow navy
  const skyHue = mix(unitLuminance(sky.table.irradiance), [1, 1, 1], 0.8 + overcast * 0.15);
  const nightFill = scale(add(STARLIGHT, scale(MOON_FILL, moonlight)), 1 - overcast * 0.3);
  const dayFill = scale(skyHue, dayLevel * cloudFill);
  const fillUp = add(dayFill, nightFill);
  // Light bounced off the ground: grey-olive albedo under the sky and the sun
  const bounceKey = keyIntensity * Math.max(0.05, Math.sin((Math.max(0, sunAltDeg) * Math.PI) / 180)) * (moonKey ? 0.4 : 1);
  const bounce = 0.24 * luminance(fillUp) + 0.08 * bounceKey;
  const fillDown = add(scale([1.02, 1.0, 0.94], bounce), scale(nightFill, 0.25));

  // --- sky colours in display units ---
  const nightSky = scale(add([0.0062, 0.009, 0.0175], scale([0.0085, 0.0155, 0.031], moonlight)), 1 - daylight);
  const overcastLevel = 0.5 * (dayLevel / NOON_FILL) * (0.1 + 0.9 * Math.min(1, w.sunMul / 0.2));
  const greySky = add(scale(mix([0.95, 1, 1.07], skyHue, 0.35), overcastLevel), scale([0.0075, 0.0092, 0.0128], (1 + moonlight * 1.6) * (1 - daylight)));

  const fogGrey = Math.min(1, overcast * 0.85 + w.haze * 0.5);
  const horizon = add(meanHorizon(sky), scale(nightSky, NIGHT_HORIZON_GAIN));
  const fogColor = mix(horizon, greySky, fogGrey);

  // Clouds: sunlight at cloud height (still lit a few minutes after sunset) plus the sky around them
  // (kept below white, so that their shading survives tone mapping)
  const cloudSunLevel = luminance(sunAtClouds) * sky.exposure * 0.2;
  const cloudSun = scale(sunAtClouds, (sky.exposure * 0.2) / (1 + Math.max(0, cloudSunLevel - 1) * 0.6));
  const moonOnClouds = scale([0.62, 0.78, 1], 0.15 * moonlight);
  const cloudKey = moonKey ? moonOnClouds : cloudSun;
  const skyMean = add(scale(sky.table.irradiance, 1 / Math.PI), nightSky);
  const cloudAmbient = add(mix(scale(mix(unitLuminance(skyMean), [1, 1, 1], 0.45), luminance(skyMean) * 1.5), scale(greySky, 1.35), overcast), scale(nightSky, 0.35));

  return {
    daylight,
    moonKey,
    keyIntensity,
    keyColor,
    fillUp,
    fillDown,
    hemiIntensity: 0.75 * Math.min(1.25, luminance(dayFill) / NOON_FILL + luminance(nightFill) / NIGHT_FILL) ** 0.6,
    overcast: greySky,
    nightSky,
    cloudKey,
    cloudAmbient,
    sunDisc: scale(sunHere, sky.exposure * 2.2),
    fogColor,
    fogGrey,
    // Night shortens visibility a little (darker horizon reads as closer)
    fogNear: w.fogNear * lerp(0.7, 1, daylight),
    fogFar: w.fogFar * lerp(0.75, 1, daylight),
    stars: (1 - smoothstep(-13, -6, sunAltDeg)) * (1 - 0.5 * moonlight),
    moonlight,
    // Overcast dusk switches the lamps on a little earlier
    lamps: 1 - smoothstep(-5 + overcast * 3, 3 + overcast * 3, sunAltDeg),
  };
}

/**
 * Khronos PBR Neutral takes 0.04 away from every colour, for a sheen that most materials here do not have: nights drown in
 * black and shadows turn navy. This share of it is left, here and in the shaders (skyMaterialPatch.ts).
 */
export const TONE_TOE = 0.5;

/** Tone mapping as the shaders do it, for what is drawn after it */
export function neutralToneMap(c: Rgb): Rgb {
  const x = Math.min(c[0], c[1], c[2]);
  const offset = TONE_TOE * (x < 0.08 ? x - 6.25 * x * x : 0.04);
  const o: Rgb = [c[0] - offset, c[1] - offset, c[2] - offset];
  const peak = Math.max(o[0], o[1], o[2]);
  const start = 0.76;
  if (peak < start) return o;
  const d = 1 - start;
  const newPeak = 1 - (d * d) / (peak + d - start);
  const g = 1 - 1 / (0.15 * (peak - newPeak) + 1);
  return mix(scale(o, newPeak / peak), [newPeak, newPeak, newPeak], g);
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
