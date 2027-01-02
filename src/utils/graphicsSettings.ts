import { useSyncExternalStore } from 'react';

/**
 * Graphics settings of this device, kept in localStorage. They only change what is drawn: physics, traffic and
 * the room stay the same for everybody. The defaults are the full picture with the automatic sky tier; a phone starts
 * with less (see `defaults`).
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
  /** Fog with a body (volumeFog.ts); without it the plain one stays */
  fog: ['off', 'low', 'full'],
  mirrors: ['off', 'on'],
  /** Read once, when the WebGL context is created */
  antialias: ['off', 'on'],
  /** Only in Ray Tracing mode, and not a part of the presets */
  tracing: ['low', 'medium', 'high', 'max'],
} as const;

export type GraphicsKey = keyof typeof OPTIONS;
export type GraphicsSettings = { [K in GraphicsKey]: (typeof OPTIONS)[K][number] };
export type GraphicsPreset = 'low' | 'medium' | 'high';

const KEYS = Object.keys(OPTIONS) as GraphicsKey[];

/** A phone or a tablet: some things are drawn more cheaply there whatever the settings */
export const PHONE = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false);

export const GRAPHICS_PRESETS: Record<GraphicsPreset, Omit<GraphicsSettings, 'tracing'>> = {
  low: { resolution: 'low', shadows: 'off', sky: 'low', view: 'short', grass: 'off', effects: 'low', fog: 'off', mirrors: 'off', antialias: 'off' },
  // On a phone without what draws the scene again (mirrors) or marches through every pixel (fog), and with half the city
  medium: PHONE
    ? { resolution: 'medium', shadows: 'low', sky: 'auto', view: 'short', grass: 'low', effects: 'full', fog: 'off', mirrors: 'off', antialias: 'on' }
    : { resolution: 'medium', shadows: 'low', sky: 'medium', view: 'full', grass: 'low', effects: 'full', fog: 'low', mirrors: 'on', antialias: 'on' },
  high: { resolution: 'full', shadows: 'full', sky: 'auto', view: 'full', grass: 'full', effects: 'full', fog: 'full', mirrors: 'on', antialias: 'on' },
};

/** For a device where nothing was chosen yet */
function defaults(): GraphicsPreset {
  if (!PHONE) return 'high';
  // Safari does not tell the memory, and its number of cores means nothing: those phones count as good ones
  const { deviceMemory, hardwareConcurrency } = navigator as Navigator & { deviceMemory?: number };
  return deviceMemory !== undefined && (deviceMemory <= 4 || hardwareConcurrency <= 4) ? 'low' : 'medium';
}

function load(): GraphicsSettings {
  const out: Record<string, string> = { ...GRAPHICS_PRESETS[defaults()], tracing: 'medium' };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Record<string, unknown> | null;
    for (const k of KEYS) {
      const v = raw?.[k];
      if ((OPTIONS[k] as readonly unknown[]).includes(v)) out[k] = v as string;
    }
    // Settings from before this fog: as in the preset with the same sky
    if (raw && !raw.fog) out.fog = raw.sky === 'low' ? 'off' : raw.sky === 'medium' ? 'low' : 'full';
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
  return names.find((p) => KEYS.every((k) => k === 'tracing' || GRAPHICS_PRESETS[p][k] === s[k])) ?? null;
}

/** What the Ray Tracing mode may cost; `max` spares nothing */
export interface TracingLevel {
  /** Pixel ratio: least, at the start, most */
  dpr: readonly [number, number, number];
  samples: number;
  /** Rays through the depth of the picture (ssrPass.ts); reflections at this share of the resolution, no bounces = no bounced light */
  steps: number;
  /** Each step is this much longer than the last: fewer steps still have to reach as far */
  growth: number;
  rays: number; mirrorScale: number; bounces: number; shaftTaps: number;
  /** Shaded corners and glow */
  aoScale: number; aoSamples: number;
  /** Cube of the surroundings (rtAround.ts): its size, 0 = none, and how many faces are drawn anew each frame */
  aroundSize: number; aroundFaces: number;
  /** Mirror in the floor of the hall */
  floor: number; floorEveryFrame: boolean;
  /** Map of the sun's shadows, 0 = as set for the normal mode */
  shadowMap: number;
  /** The sky may get simpler when the computer cannot keep up */
  yields: boolean;
}

export const TRACING: Record<GraphicsSettings['tracing'], TracingLevel> = {
  low: { dpr: [0.8, 1.25, 1.35], samples: 2, steps: 32, growth: 1.16, rays: 1, mirrorScale: 0.5, bounces: 0, shaftTaps: 20, aoScale: 0.5, aoSamples: 6, aroundSize: 0, aroundFaces: 0, floor: 512, floorEveryFrame: false, shadowMap: 0, yields: true },
  medium: { dpr: [0.8, 1.25, 1.5], samples: 2, steps: 40, growth: 1.12, rays: 1, mirrorScale: 0.5, bounces: 4, shaftTaps: 32, aoScale: 0.5, aoSamples: 8, aroundSize: 256, aroundFaces: 1, floor: 512, floorEveryFrame: false, shadowMap: 0, yields: true },
  high: { dpr: [1.25, 1.75, 2], samples: 4, steps: 48, growth: 1.095, rays: 2, mirrorScale: 1, bounces: 10, shaftTaps: 48, aoScale: 1, aoSamples: 12, aroundSize: 512, aroundFaces: 2, floor: 1024, floorEveryFrame: true, shadowMap: 4096, yields: true },
  max: { dpr: [2, 2, 2], samples: 4, steps: 64, growth: 1.075, rays: 4, mirrorScale: 1, bounces: 14, shaftTaps: 64, aoScale: 1, aoSamples: 16, aroundSize: 512, aroundFaces: 5, floor: 1024, floorEveryFrame: true, shadowMap: 8192, yields: false },
};

/** Samples per pixel of the picture with antialiasing on; phones pay for each in memory bandwidth */
export const MSAA_SAMPLES = PHONE ? 2 : 4;

const RESOLUTION_SCALE = { low: 0.6, medium: 0.8, full: 1 } as const;

/** Range of the pixel ratio for the governor in Scene.tsx, and where it starts */
export function dprLimits(rayTracing: boolean): { min: number; start: number; max: number } {
  const screen = window.devicePixelRatio || 1;
  const k = RESOLUTION_SCALE[settings.resolution];
  const of = (v: number) => Math.min(screen, v) * k;
  const [min, start, max] = rayTracing ? TRACING[settings.tracing].dpr : [1, 1.5, 1.65];
  return { min: of(min), start: of(start), max: of(max) };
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
