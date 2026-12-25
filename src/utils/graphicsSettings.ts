import { useSyncExternalStore } from 'react';

/**
 * Graphics settings of this device, kept in localStorage. They only change what is drawn: physics, traffic and
 * the room stay the same for everybody. The defaults are the full picture with the automatic sky tier.
 */
const STORAGE_KEY = 'planer_hali_graphics_v1';

/** Allowed values of every setting, the cheapest first */
const OPTIONS = {
  resolution: ['low', 'medium', 'full'],
  shadows: ['off', 'low', 'full'],
  sky: ['low', 'medium', 'high', 'auto'],
  view: ['short', 'full'],
  grass: ['off', 'low', 'full'],
  effects: ['off', 'low', 'full'],
  mirrors: ['off', 'on'],
  /** Read once, when the WebGL context is created */
  antialias: ['off', 'on'],
} as const;

export type GraphicsKey = keyof typeof OPTIONS;
export type GraphicsSettings = { [K in GraphicsKey]: (typeof OPTIONS)[K][number] };
export type GraphicsPreset = 'low' | 'medium' | 'high';

const KEYS = Object.keys(OPTIONS) as GraphicsKey[];

export const GRAPHICS_PRESETS: Record<GraphicsPreset, GraphicsSettings> = {
  low: { resolution: 'low', shadows: 'off', sky: 'low', view: 'short', grass: 'off', effects: 'low', mirrors: 'off', antialias: 'off' },
  medium: { resolution: 'medium', shadows: 'low', sky: 'medium', view: 'full', grass: 'low', effects: 'full', mirrors: 'on', antialias: 'on' },
  high: { resolution: 'full', shadows: 'full', sky: 'auto', view: 'full', grass: 'full', effects: 'full', mirrors: 'on', antialias: 'on' },
};

function load(): GraphicsSettings {
  const out: Record<string, string> = { ...GRAPHICS_PRESETS.high };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;
    for (const k of KEYS) {
      const v = raw?.[k];
      if ((OPTIONS[k] as readonly unknown[]).includes(v)) out[k] = v as string;
    }
  } catch {
    /* damaged entry or private mode: the defaults */
  }
  return out as GraphicsSettings;
}

let settings = load();
const listeners = new Set<() => void>();

/** Antialiasing the running WebGL context was created with */
export const ACTIVE_ANTIALIAS = settings.antialias;

export function getGraphics(): GraphicsSettings {
  return settings;
}

export function setGraphics(patch: Partial<GraphicsSettings>): void {
  settings = { ...settings, ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* private mode: keep it for this session */
  }
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useGraphics(): GraphicsSettings {
  return useSyncExternalStore(subscribe, getGraphics);
}

/** The preset these settings add up to, null for a mix of one's own */
export function presetOf(s: GraphicsSettings): GraphicsPreset | null {
  const names = Object.keys(GRAPHICS_PRESETS) as GraphicsPreset[];
  return names.find((p) => KEYS.every((k) => GRAPHICS_PRESETS[p][k] === s[k])) ?? null;
}

const RESOLUTION_SCALE = { low: 0.6, medium: 0.8, full: 1 } as const;

/** Range of the pixel ratio for the governor in Scene.tsx, and where it starts */
export function dprLimits(rayTracing: boolean): { min: number; start: number; max: number } {
  const screen = window.devicePixelRatio || 1;
  const k = RESOLUTION_SCALE[settings.resolution];
  const of = (v: number) => Math.min(screen, v) * k;
  // Ray Tracing is for looks alone: always the sharpest picture
  return rayTracing ? { min: of(2), start: of(2), max: of(2) } : { min: of(1), start: of(1.5), max: of(1.65) };
}

/** Share of the smoke, sparks, spray, rain and snow that is drawn */
export function effectsAmount(): number {
  return settings.effects === 'off' ? 0 : settings.effects === 'low' ? 0.4 : 1;
}

/** Where the fog ends (m) with the short view, and what the camera sees at all */
const SHORT_VIEW = 240;
export const CAMERA_FAR = 800;
export const CAMERA_FAR_SHORT = SHORT_VIEW + 20;

/** End of the fog for the chosen view distance; `short` only on foot and in cars, the planning views look from afar */
export function fogEnd(fogFar: number, short: boolean): number {
  return short ? Math.min(fogFar, SHORT_VIEW) : fogFar;
}
