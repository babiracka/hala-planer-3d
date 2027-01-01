import {
  LightingPalette,
  Season,
  computePalette,
  polishUtcOffset,
  seasonDayOfYear,
  sunPosition,
} from './dayCycle';
import { SkyState, createSkyState, getSkyState } from './atmosphere';
import { equatorialBasis, moonIllumination, moonPosition, siderealAngle } from './celestial';
import { CloudLook, PrecipKind, WEATHER_PRESETS, WeatherKind, WeatherPreset, isWeatherKind, updateWeatherGrip } from './weather';
import type { PaletteWeather } from './dayCycle';
import { nextSpell } from './weatherCycle';
import { isInMountains, mountainDepth } from '../city/bounds';
import { isNormalMode, modeKey } from '../mode/gameMode';

/**
 * Environment store (time of day + weather), outside React like renderControl.ts.
 *
 * - `tickEnvironment(dt)` runs once per frame from <EnvironmentController> and updates `ENV`
 *   (sun/moon direction, palette, wetness, lightning) in place: zero React re-renders.
 * - The settings panel subscribes with useSyncExternalStore (`subscribeEnv` / `getEnvUiSnapshot`),
 *   notified on settings changes and ~4x per second for the clock.
 * - Multiplayer: the host's settings + clock override the local ones while in a room
 *   (`applyHostEnvState`); the guest's own settings stay in localStorage untouched.
 */

export type TimeMode = 'realtime' | 'accelerated' | 'manual';
export const TIME_MODES: readonly TimeMode[] = ['realtime', 'accelerated', 'manual'];
export const SEASONS: readonly Season[] = ['today', 'spring', 'summer', 'autumn', 'winter'];

/** Accelerated mode: one full day in 20 minutes */
export const ACCELERATED_RATE = 72;

export interface EnvSettings {
  timeMode: TimeMode;
  /** Decimal hour used by manual mode and as the accelerated clock's position */
  hour: number;
  season: Season;
  weather: WeatherKind;
  /** The weather changes by itself (weatherCycle.ts); `weather` and `hills` are then what there is now */
  auto: boolean;
  /** With `auto`: the weather in the mountains */
  hills: WeatherKind;
}

/** Wire format of the host's environment (multiplayer `env_state`) */
export interface EnvStatePayload {
  timeMode: TimeMode;
  hour: number;
  season: Season;
  /** Host's day of year, so guests on another date (season 'today') see the same sun */
  doy: number;
  weather: WeatherKind;
  auto: boolean;
  hills: WeatherKind;
}

export interface EnvRuntime {
  hour: number;
  doy: number;
  sunAltDeg: number;
  sunDir: [number, number, number];
  moonDir: [number, number, number];
  /** Illuminated fraction of the Moon, 0 new .. 1 full */
  moonPhase: number;
  /** Equatorial -> world rotation of the star field (columns: RA 0h, RA 6h, celestial pole) */
  starBasis: ReturnType<typeof equatorialBasis>;
  /** Scattered sunlight for the current sun altitude (display units) */
  sky: SkyState;
  /** Weather values that fade over a few seconds when the preset changes */
  air: PaletteWeather & CloudLook;
  /** Direction the key (shadow-casting) light comes from: the sun, or the moon at night */
  keyDir: [number, number, number];
  palette: LightingPalette;
  weather: WeatherKind;
  /** Smoothed ground wetness 0..1 */
  wetness: number;
  /** Smoothed snow cover 0..1 */
  snow: number;
  /** Smoothed precipitation strength 0..1 (fades in/out when the weather changes) */
  precip: number;
  /** What falls, or fell last: it goes on while `precip` fades out */
  precipKind: PrecipKind;
  /** Lightning flash brightness 0..1 (storm only) */
  flash: number;
  /** Bumped whenever palette values change (consumers can skip unchanged frames) */
  paletteVersion: number;
}

const STORAGE_KEY = modeKey('hala-planer-env-v1');

const DEFAULT_SETTINGS: EnvSettings = {
  timeMode: 'accelerated',
  hour: 12,
  season: 'summer',
  weather: 'clear',
  auto: true,
  hills: 'clear',
};

function clampHour(h: number): number {
  if (!Number.isFinite(h)) return 12;
  return ((h % 24) + 24) % 24;
}

function sanitizeSettings(raw: unknown): EnvSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const weather = isWeatherKind(r.weather) ? r.weather : DEFAULT_SETTINGS.weather;
  return {
    timeMode: TIME_MODES.includes(r.timeMode as TimeMode) ? (r.timeMode as TimeMode) : DEFAULT_SETTINGS.timeMode,
    hour: typeof r.hour === 'number' ? clampHour(r.hour) : DEFAULT_SETTINGS.hour,
    season: SEASONS.includes(r.season as Season) ? (r.season as Season) : DEFAULT_SETTINGS.season,
    weather,
    // Saves and hosts from before the changing weather know neither
    auto: r.auto !== false,
    hills: isWeatherKind(r.hills) ? r.hills : weather,
  };
}

export function sanitizeEnvPayload(raw: unknown): EnvStatePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isWeatherKind(r.weather) || typeof r.hour !== 'number' || !Number.isFinite(r.hour)) return null;
  const s = sanitizeSettings(r);
  const doy = typeof r.doy === 'number' && Number.isFinite(r.doy) ? Math.min(366, Math.max(1, Math.round(r.doy))) : 172;
  return { timeMode: s.timeMode, hour: s.hour, season: s.season, doy, weather: s.weather, auto: s.auto, hills: s.hills };
}

/** In normal mode the time goes by, whatever was saved or taken over from a host */
const ownSettings = (raw: unknown): EnvSettings => ({ ...sanitizeSettings(raw), ...(isNormalMode() && { timeMode: 'accelerated' as const }) });

function loadSettings(): EnvSettings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) return ownSettings(JSON.parse(raw));
  } catch {
    // ignore corrupt storage
  }
  return { ...DEFAULT_SETTINGS };
}

let local: EnvSettings = loadSettings();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function saveSettingsSoon(): void {
  if (typeof localStorage === 'undefined') return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
    } catch {
      // storage full / disabled
    }
  }, 300);
}

/** Write a pending change right away (the page is closing) */
export function flushEnvSettings(): void {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
  } catch {
    // storage full / disabled
  }
}

/** Host override while a guest in a multiplayer room (null = use local settings) */
interface HostOverride {
  payload: EnvStatePayload;
  /** Locally advanced host clock */
  hour: number;
  /** Remaining drift correction (hours), applied smoothly */
  correction: number;
}
let host: HostOverride | null = null;

/** Current local clock hour (Polish local time is assumed to be the browser's) */
function wallClockHour(): number {
  const d = new Date();
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}

/**
 * The evening of the rent round (rent/): on top of everybody's own settings or the host's. It must never get into what is
 * saved or sent to the room, or it would stay after the round: those read the `base` ones below.
 */
export interface RoundEnv { hour: () => number; season?: Season; weather?: WeatherKind }
let roundEnv: RoundEnv | null = null;

/** The player is in the mountains, which have a weather of their own */
let inHills = false;

interface EnvChoice { timeMode: TimeMode; season: Season; weather: WeatherKind }
const baseChoice = (): EnvChoice & Pick<EnvSettings, 'auto' | 'hills'> => (host ? host.payload : local);
function effective(): EnvChoice {
  const base = baseChoice();
  const weather = base.auto && inHills ? base.hills : base.weather;
  return { timeMode: base.timeMode, season: roundEnv?.season ?? base.season, weather: roundEnv?.weather ?? weather };
}

const baseDoy = (): number => (host ? host.payload.doy : seasonDayOfYear(local.season));
const currentDoy = (): number => (roundEnv?.season ? seasonDayOfYear(roundEnv.season) : baseDoy());

function baseHour(): number {
  if (host) return host.hour;
  return local.timeMode === 'realtime' ? wallClockHour() : local.hour;
}
const currentHour = (): number => (roundEnv ? clampHour(roundEnv.hour()) : baseHour());

const initialHour = currentHour();
const initialSun = sunPosition(currentDoy(), initialHour);
const initialWeather = WEATHER_PRESETS[effective().weather];

const AIR_KEYS = ['cloudCover', 'sunMul', 'fogNear', 'fogFar', 'haze', 'coverage', 'density', 'base', 'thickness', 'cumulus', 'shadow'] as const;
type Air = EnvRuntime['air'];
function presetAir(p: WeatherPreset): Air {
  return { cloudCover: p.cloudCover, sunMul: p.sunMul, fogNear: p.fogNear, fogFar: p.fogFar, haze: p.haze, ...p.clouds };
}
/** Full-scale spans, used to snap the fade once it is no longer visible */
const AIR_SPAN: Air = { cloudCover: 1, sunMul: 1, fogNear: 150, fogFar: 480, haze: 1, coverage: 1, density: 1, base: 1, thickness: 2, cumulus: 1, shadow: 1 };
/** Fade the live weather towards the preset (looks settled after ~3 x `seconds`). Returns whether anything moved */
function approachAir(air: Air, target: Air, dt: number, seconds: number): boolean {
  const k = 1 - Math.exp(-dt / seconds);
  let moving = false;
  for (const key of AIR_KEYS) {
    const diff = target[key] - air[key];
    if (diff === 0) continue;
    moving = true;
    air[key] = Math.abs(diff) < AIR_SPAN[key] * 0.002 ? target[key] : air[key] + diff * k;
  }
  return moving;
}

/** The Moon and star field follow the calendar year of the viewer: day of year + hour come from the host */
const YEAR = new Date().getFullYear();
/** DEV / test override of the Moon: world direction is kept opposite the sun when set to 'full' */
let moonOverride: 'full' | 'new' | null = null;

function moonAt(doy: number, hour: number, sunDir: readonly [number, number, number]): [number, number, number] {
  if (moonOverride) {
    const s = moonOverride === 'full' ? -1 : 1;
    const v: [number, number, number] = [s * sunDir[0], s * sunDir[1] + 0.05, s * sunDir[2] + 0.04];
    const l = Math.hypot(...v);
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  return moonPosition(YEAR, doy, hour - polishUtcOffset(doy));
}
/** The night key light also carries the lightning flash, so it must not shine from under the ground */
function aboveHorizon(d: readonly [number, number, number]): [number, number, number] {
  const y = Math.max(d[1], 0.15);
  const l = Math.hypot(d[0], y, d[2]);
  return [d[0] / l, y / l, d[2] / l];
}
const initialSky = getSkyState(initialSun.altitudeDeg, createSkyState());
const initialMoon = moonAt(currentDoy(), initialHour, initialSun.dir);
const initialPhase = moonIllumination(initialSun.dir, initialMoon);
const initialPalette = computePalette(initialSun.altitudeDeg, initialWeather, { sinAlt: initialMoon[1], phase: initialPhase }, initialSky);

/** Live environment values, mutated in place every frame */
export const ENV: EnvRuntime = {
  hour: initialHour,
  doy: currentDoy(),
  sunAltDeg: initialSun.altitudeDeg,
  sunDir: initialSun.dir,
  moonDir: initialMoon,
  moonPhase: initialPhase,
  starBasis: equatorialBasis(siderealAngle(YEAR, currentDoy(), initialHour - polishUtcOffset(currentDoy()))),
  sky: initialSky,
  air: presetAir(initialWeather),
  keyDir: initialPalette.moonKey ? aboveHorizon(initialMoon) : initialSun.dir,
  palette: initialPalette,
  weather: effective().weather,
  wetness: initialWeather.wetTarget,
  snow: initialWeather.snowTarget,
  precip: initialWeather.precipIntensity,
  precipKind: initialWeather.precip,
  flash: 0,
  paletteVersion: 1,
};
updateWeatherGrip(ENV.wetness, ENV.snow);

// ---------------------------------------------------------------------------
// UI subscription
// ---------------------------------------------------------------------------

export interface EnvUiSnapshot {
  settings: EnvSettings;
  /** Effective (possibly host-controlled) values */
  timeMode: TimeMode;
  season: Season;
  weather: WeatherKind;
  /** The weather changes by itself */
  auto: boolean;
  hour: number;
  sunAltDeg: number;
  hostControlled: boolean;
  /** What is seen now is the light of the planner */
  planDay: boolean;
}

let planDay = false;
const listeners = new Set<() => void>();
let uiSnapshot: EnvUiSnapshot = buildSnapshot();

function buildSnapshot(): EnvUiSnapshot {
  const e = effective();
  return {
    settings: local,
    timeMode: e.timeMode,
    season: e.season,
    weather: e.weather,
    auto: baseChoice().auto,
    hour: ENV.hour,
    sunAltDeg: ENV.sunAltDeg,
    hostControlled: host !== null,
    planDay,
  };
}

function notify(): void {
  uiSnapshot = buildSnapshot();
  listeners.forEach((fn) => fn());
}

export function subscribeEnv(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getEnvUiSnapshot(): EnvUiSnapshot {
  return uiSnapshot;
}

// Multiplayer hook: the host broadcasts on every settings change
const changeListeners = new Set<() => void>();
export function onEnvSettingsChange(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => {
    changeListeners.delete(fn);
  };
}

let forceRecompute = true;

export function setRoundEnv(env: RoundEnv | null): void {
  if (!env && !roundEnv) return;
  roundEnv = env;
  forceRecompute = true;
  notify();
}

/** The planner is for arranging the hall: lit as a clear summer noon. Only the light, the clock and the weather go on */
const PLAN_DAY = { hour: 12, doy: seasonDayOfYear('summer') };
export function setPlanDay(on: boolean): void {
  if (planDay === on) return;
  planDay = on;
  forceRecompute = true;
  notify();
}
export const isPlanDay = (): boolean => planDay;

/** Seconds left of the weather there is now. Not saved: the saved weather goes on for a while after a reload */
let spellLeft = 60 + Math.random() * 120;

/**
 * Change local settings (ignored for the effective state while a host controls it). Weather without `auto` stays as
 * chosen, `auto` without weather starts with a new draw.
 */
export function setEnvSettings(patch: Partial<EnvSettings>): void {
  const next = sanitizeSettings({ ...local, ...patch });
  if (patch.weather && patch.auto === undefined) next.auto = false;
  if (patch.auto && !patch.weather) spellLeft = 0;
  // Switching into accelerated mode from real time: continue from the current clock
  if (patch.timeMode === 'accelerated' && local.timeMode === 'realtime' && patch.hour === undefined) {
    next.hour = clampHour(wallClockHour());
  }
  if (patch.timeMode === 'manual' && local.timeMode !== 'manual' && patch.hour === undefined) {
    next.hour = clampHour(baseHour());
  }
  local = next;
  saveSettingsSoon();
  forceRecompute = true;
  notify();
  changeListeners.forEach((fn) => fn());
}

/** Snapshot of what this client shows (the host sends it to guests) */
export function getEnvStatePayload(): EnvStatePayload {
  const e = baseChoice();
  return { timeMode: e.timeMode, hour: baseHour(), season: e.season, doy: baseDoy(), weather: e.weather, auto: e.auto, hills: e.hills };
}

/** Guest: take over the host's environment. Small clock drift is corrected smoothly. */
export function applyHostEnvState(raw: unknown): void {
  const payload = sanitizeEnvPayload(raw);
  if (!payload) return;
  const changed =
    !host ||
    host.payload.weather !== payload.weather ||
    host.payload.hills !== payload.hills ||
    host.payload.auto !== payload.auto ||
    host.payload.timeMode !== payload.timeMode ||
    host.payload.season !== payload.season ||
    host.payload.doy !== payload.doy;
  if (!host) {
    host = { payload, hour: payload.hour, correction: 0 };
  } else {
    let diff = payload.hour - host.hour;
    if (diff > 12) diff -= 24;
    if (diff < -12) diff += 24;
    host.payload = payload;
    if (Math.abs(diff) > 0.25 || payload.timeMode === 'manual') {
      host.hour = payload.hour;
      host.correction = 0;
    } else {
      host.correction = diff;
    }
  }
  forceRecompute = true;
  if (changed) notify();
}

/** The host's rights passed to us: go on from the weather and time the room has now */
export function adoptHostEnvState(): void {
  if (!host) return;
  const { timeMode, season, weather, auto, hills } = host.payload;
  local = ownSettings({ timeMode, hour: host.hour, season, weather, auto, hills });
  saveSettingsSoon();
  clearHostEnvState();
}

/** Guest left the room: back to the local settings */
export function clearHostEnvState(): void {
  if (!host) return;
  host = null;
  forceRecompute = true;
  notify();
}

// ---------------------------------------------------------------------------
// Per-frame tick
// ---------------------------------------------------------------------------

let paletteAccum = 0;
let notifyAccum = 0;
let saveAccum = 0;
let lastPaletteHour = NaN;
let airMoved = false;
let nextFlashIn = 6;
let flashT = -1;

function approach(cur: number, target: number, ratePerSec: number, dt: number): number {
  const step = ratePerSec * dt;
  return Math.abs(target - cur) <= step ? target : cur + Math.sign(target - cur) * step;
}

/** How deep (m) in the mountains their weather begins; it ends at the edge, so a road along it does not flip it */
const HILLS_FROM = 300;
/** Further than that (m) in one frame is a jump: there the weather is what it is, nothing fades */
const JUMP = 1000;
const seenAt = { x: NaN, z: NaN };

function lookWhere(x: number, z: number): void {
  const jumped = Math.hypot(x - seenAt.x, z - seenAt.z) > JUMP;
  seenAt.x = x;
  seenAt.z = z;
  const now = jumped || !inHills ? mountainDepth(x, z) > HILLS_FROM : isInMountains(x, z);
  if (now === inHills) return;
  const before = effective().weather;
  inHills = now;
  if (effective().weather === before) return;
  if (jumped) settleWeather();
  notify();
}

function tickSpell(dt: number): void {
  if (host || !local.auto) return;
  spellLeft -= dt;
  if (spellLeft > 0) return;
  const { weather, hills, seconds } = nextSpell(baseHour(), baseDoy());
  spellLeft = seconds;
  if (weather === local.weather && hills === local.hills) return;
  local = { ...local, weather, hills };
  saveSettingsSoon();
  notify();
  changeListeners.forEach((fn) => fn());
}

/** Advance the clock, the sun and the weather of the place the player is in (x, z). Call once per frame. */
export function tickEnvironment(dt: number, x: number, z: number): void {
  dt = Math.min(dt, 0.25);
  lookWhere(x, z);
  tickSpell(dt);
  const e = effective();

  // --- clock ---
  if (host) {
    if (host.payload.timeMode === 'accelerated') host.hour += (dt * ACCELERATED_RATE) / 3600;
    else if (host.payload.timeMode === 'realtime') host.hour += dt / 3600;
    if (host.correction !== 0) {
      const c = host.correction * Math.min(1, dt * 0.7);
      host.hour += c;
      host.correction -= c;
      if (Math.abs(host.correction) < 1e-5) host.correction = 0;
    }
    host.hour = clampHour(host.hour);
  } else if (local.timeMode === 'accelerated') {
    local.hour = clampHour(local.hour + (dt * ACCELERATED_RATE) / 3600);
    saveAccum += dt;
    if (saveAccum > 10) {
      saveAccum = 0;
      saveSettingsSoon();
    }
  }
  ENV.hour = currentHour();
  ENV.doy = currentDoy();
  ENV.weather = e.weather;

  // --- weather transitions (wet ground ~25 s to soak, ~90 s to dry) ---
  const preset = WEATHER_PRESETS[e.weather];
  const prevWet = ENV.wetness;
  const prevSnow = ENV.snow;
  ENV.wetness = approach(ENV.wetness, preset.wetTarget, preset.wetTarget > ENV.wetness ? 1 / 25 : 1 / 90, dt);
  ENV.snow = approach(ENV.snow, preset.snowTarget, preset.snowTarget > ENV.snow ? 1 / 40 : 1 / 120, dt);
  // Chosen by hand it comes at once, by itself the clouds gather first
  const slow = baseChoice().auto && !roundEnv;
  if (preset.precip !== 'none') ENV.precipKind = preset.precip;
  ENV.precip = approach(ENV.precip, preset.precipIntensity, slow ? 0.04 : 0.5, dt);
  if (ENV.wetness !== prevWet || ENV.snow !== prevSnow) updateWeatherGrip(ENV.wetness, ENV.snow);

  if (approachAir(ENV.air, presetAir(preset), dt, slow ? 9 : 3.2)) airMoved = true;

  // --- lightning ---
  if (preset.lightning) {
    nextFlashIn -= dt;
    if (nextFlashIn <= 0) {
      flashT = 0;
      nextFlashIn = 5 + Math.random() * 12;
    }
  }
  if (flashT >= 0) {
    flashT += dt;
    // Double flicker over ~0.45 s
    const t = flashT;
    ENV.flash = t < 0.08 ? 1 : t < 0.16 ? 0.25 : t < 0.24 ? 0.85 : Math.max(0, 0.85 - (t - 0.24) * 4);
    if (t > 0.5) {
      flashT = -1;
      ENV.flash = 0;
    }
  }

  if (planDay) ENV.flash = 0;

  // --- sun & palette at ~10 Hz (or immediately on a settings change) ---
  paletteAccum += dt;
  if (forceRecompute || (paletteAccum >= 0.1 && (airMoved || ENV.hour !== lastPaletteHour))) {
    paletteAccum = 0;
    airMoved = false;
    lastPaletteHour = ENV.hour;
    const { hour, doy } = planDay ? PLAN_DAY : ENV;
    const sun = sunPosition(doy, hour);
    ENV.sunAltDeg = sun.altitudeDeg;
    ENV.sunDir = sun.dir;
    ENV.moonDir = moonAt(doy, hour, sun.dir);
    ENV.moonPhase = moonIllumination(sun.dir, ENV.moonDir);
    ENV.starBasis = equatorialBasis(siderealAngle(YEAR, doy, hour - polishUtcOffset(doy)));
    getSkyState(sun.altitudeDeg, ENV.sky);
    ENV.palette = computePalette(sun.altitudeDeg, planDay ? presetAir(WEATHER_PRESETS.clear) : ENV.air, { sinAlt: ENV.moonDir[1], phase: ENV.moonPhase }, ENV.sky);
    ENV.keyDir = ENV.palette.moonKey ? aboveHorizon(ENV.moonDir) : ENV.sunDir;
    ENV.paletteVersion += 1;
  }

  notifyAccum += dt;
  if (forceRecompute || notifyAccum >= 0.25) {
    notifyAccum = 0;
    notify();
  }
  forceRecompute = false;
}

/** Test / DEV helper: jump the smoothed weather state to its target at once */
export function settleWeather(): void {
  const preset = WEATHER_PRESETS[effective().weather];
  ENV.wetness = preset.wetTarget;
  ENV.snow = preset.snowTarget;
  ENV.precip = preset.precipIntensity;
  ENV.precipKind = preset.precip;
  Object.assign(ENV.air, presetAir(preset));
  updateWeatherGrip(ENV.wetness, ENV.snow);
  forceRecompute = true;
}

if (typeof window !== 'undefined' && import.meta.env?.DEV) {
  (window as unknown as Record<string, unknown>).__env = {
    set: (patch: Partial<EnvSettings>) => {
      setEnvSettings(patch);
      settleWeather();
    },
    /** Same as set, but keeps the gradual weather fade */
    fade: setEnvSettings,
    /** 'full' | 'new' | null (real Moon) */
    moon: (m: 'full' | 'new' | null) => {
      moonOverride = m;
      forceRecompute = true;
    },
    flash: () => {
      flashT = 0;
    },
    /** End this spell of the changing weather */
    next: () => {
      spellLeft = 0;
    },
    get: () => ({ settings: local, env: ENV }),
  };
}
