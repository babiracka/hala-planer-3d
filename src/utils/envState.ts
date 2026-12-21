import {
  LightingPalette,
  Season,
  computePalette,
  moonDirection,
  seasonDayOfYear,
  sunPosition,
} from './dayCycle';
import { WEATHER_PRESETS, WeatherKind, isWeatherKind, updateWeatherGrip } from './weather';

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
}

/** Wire format of the host's environment (multiplayer `env_state`) */
export interface EnvStatePayload {
  timeMode: TimeMode;
  hour: number;
  season: Season;
  /** Host's day of year, so guests on another date (season 'today') see the same sun */
  doy: number;
  weather: WeatherKind;
}

export interface EnvRuntime {
  hour: number;
  doy: number;
  sunAltDeg: number;
  sunDir: [number, number, number];
  moonDir: [number, number, number];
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
  /** Lightning flash brightness 0..1 (storm only) */
  flash: number;
  /** Bumped whenever palette values change (consumers can skip unchanged frames) */
  paletteVersion: number;
}

const STORAGE_KEY = 'hala-planer-env-v1';

const DEFAULT_SETTINGS: EnvSettings = {
  timeMode: 'manual',
  hour: 12,
  season: 'summer',
  weather: 'clear',
};

function clampHour(h: number): number {
  if (!Number.isFinite(h)) return 12;
  return ((h % 24) + 24) % 24;
}

function sanitizeSettings(raw: unknown): EnvSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    timeMode: TIME_MODES.includes(r.timeMode as TimeMode) ? (r.timeMode as TimeMode) : DEFAULT_SETTINGS.timeMode,
    hour: typeof r.hour === 'number' ? clampHour(r.hour) : DEFAULT_SETTINGS.hour,
    season: SEASONS.includes(r.season as Season) ? (r.season as Season) : DEFAULT_SETTINGS.season,
    weather: isWeatherKind(r.weather) ? r.weather : DEFAULT_SETTINGS.weather,
  };
}

export function sanitizeEnvPayload(raw: unknown): EnvStatePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isWeatherKind(r.weather) || typeof r.hour !== 'number' || !Number.isFinite(r.hour)) return null;
  const s = sanitizeSettings(r);
  const doy = typeof r.doy === 'number' && Number.isFinite(r.doy) ? Math.min(366, Math.max(1, Math.round(r.doy))) : 172;
  return { timeMode: s.timeMode, hour: s.hour, season: s.season, doy, weather: s.weather };
}

function loadSettings(): EnvSettings {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) return sanitizeSettings(JSON.parse(raw));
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

function effective(): { timeMode: TimeMode; season: Season; weather: WeatherKind } {
  return host ? host.payload : local;
}

function currentDoy(): number {
  return host ? host.payload.doy : seasonDayOfYear(local.season);
}

function currentHour(): number {
  if (host) return host.hour;
  return local.timeMode === 'realtime' ? wallClockHour() : local.hour;
}

const initialHour = currentHour();
const initialSun = sunPosition(currentDoy(), initialHour);
const initialWeather = WEATHER_PRESETS[effective().weather];

/** Live environment values, mutated in place every frame */
export const ENV: EnvRuntime = {
  hour: initialHour,
  doy: currentDoy(),
  sunAltDeg: initialSun.altitudeDeg,
  sunDir: initialSun.dir,
  moonDir: moonDirection(initialSun.dir),
  keyDir: initialSun.dir,
  palette: computePalette(initialSun.altitudeDeg, initialWeather),
  weather: effective().weather,
  wetness: initialWeather.wetTarget,
  snow: initialWeather.snowTarget,
  precip: initialWeather.precipIntensity,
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
  hour: number;
  sunAltDeg: number;
  hostControlled: boolean;
}

const listeners = new Set<() => void>();
let uiSnapshot: EnvUiSnapshot = buildSnapshot();

function buildSnapshot(): EnvUiSnapshot {
  const e = effective();
  return {
    settings: local,
    timeMode: e.timeMode,
    season: e.season,
    weather: e.weather,
    hour: ENV.hour,
    sunAltDeg: ENV.sunAltDeg,
    hostControlled: host !== null,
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

/** Change local settings (ignored for the effective state while a host controls it) */
export function setEnvSettings(patch: Partial<EnvSettings>): void {
  const next = sanitizeSettings({ ...local, ...patch });
  // Switching into accelerated mode from real time: continue from the current clock
  if (patch.timeMode === 'accelerated' && local.timeMode === 'realtime' && patch.hour === undefined) {
    next.hour = clampHour(wallClockHour());
  }
  if (patch.timeMode === 'manual' && local.timeMode !== 'manual' && patch.hour === undefined) {
    next.hour = clampHour(ENV.hour);
  }
  local = next;
  saveSettingsSoon();
  forceRecompute = true;
  notify();
  changeListeners.forEach((fn) => fn());
}

/** Snapshot of what this client shows (the host sends it to guests) */
export function getEnvStatePayload(): EnvStatePayload {
  const e = effective();
  return { timeMode: e.timeMode, hour: ENV.hour, season: e.season, doy: ENV.doy, weather: e.weather };
}

/** Guest: take over the host's environment. Small clock drift is corrected smoothly. */
export function applyHostEnvState(raw: unknown): void {
  const payload = sanitizeEnvPayload(raw);
  if (!payload) return;
  const changed =
    !host ||
    host.payload.weather !== payload.weather ||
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
let nextFlashIn = 6;
let flashT = -1;

function approach(cur: number, target: number, ratePerSec: number, dt: number): number {
  const step = ratePerSec * dt;
  return Math.abs(target - cur) <= step ? target : cur + Math.sign(target - cur) * step;
}

/** Advance the clock, the sun and the weather transitions. Call once per frame. */
export function tickEnvironment(dt: number): void {
  dt = Math.min(dt, 0.25);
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
  ENV.precip = approach(ENV.precip, preset.precipIntensity, 0.5, dt);
  if (ENV.wetness !== prevWet || ENV.snow !== prevSnow) updateWeatherGrip(ENV.wetness, ENV.snow);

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

  // --- sun & palette at ~10 Hz (or immediately on a settings change) ---
  paletteAccum += dt;
  if (forceRecompute || (paletteAccum >= 0.1 && ENV.hour !== lastPaletteHour)) {
    paletteAccum = 0;
    lastPaletteHour = ENV.hour;
    const sun = sunPosition(ENV.doy, ENV.hour);
    ENV.sunAltDeg = sun.altitudeDeg;
    ENV.sunDir = sun.dir;
    ENV.moonDir = moonDirection(sun.dir);
    ENV.palette = computePalette(sun.altitudeDeg, preset);
    ENV.keyDir = ENV.palette.moonKey ? ENV.moonDir : ENV.sunDir;
    ENV.paletteVersion += 1;
  }

  notifyAccum += dt;
  if (forceRecompute || notifyAccum >= 0.25) {
    notifyAccum = 0;
    notify();
  }
  forceRecompute = false;
}

/**
 * Ray Tracing mode keeps drei's physical Sky while the sun is up and the sky mostly clear;
 * otherwise (night, overcast) the gradient dome takes over.
 */
export function rtSkyVisible(rayTracing: boolean): boolean {
  return rayTracing && ENV.sunAltDeg > -2 && WEATHER_PRESETS[ENV.weather].cloudCover < 0.5;
}

/** Test / DEV helper: jump the smoothed weather state to its target at once */
export function settleWeather(): void {
  const preset = WEATHER_PRESETS[effective().weather];
  ENV.wetness = preset.wetTarget;
  ENV.snow = preset.snowTarget;
  ENV.precip = preset.precipIntensity;
  updateWeatherGrip(ENV.wetness, ENV.snow);
  forceRecompute = true;
}

if (typeof window !== 'undefined' && import.meta.env?.DEV) {
  (window as unknown as Record<string, unknown>).__env = {
    set: (patch: Partial<EnvSettings>) => {
      setEnvSettings(patch);
      settleWeather();
    },
    get: () => ({ settings: local, env: ENV }),
  };
}
