import type * as THREE from 'three';
import { TRACING, dprLimits, getGraphics } from './graphicsSettings';

/**
 * Sky quality tiers. The tier is picked once from the device's capabilities. At runtime it steps DOWN
 * under load, and back up only when a step turned out not to help (see `SkyLoadWatch`), so it never
 * fights the DPR governor in Scene.tsx.
 * `?sky=low|medium|high` in the URL forces a tier, and so do the graphics settings.
 */
export type SkyTier = 'low' | 'medium' | 'high';

/** Tier in use now, for effects that scale with it without re-rendering (set by EnvironmentLights) */
export const currentSky: { tier: SkyTier } = { tier: 'high' };

export interface SkyTierConfig {
  tier: SkyTier;
  /** Ray-marched 3D noise; false = flat 2D noise clouds through the same display path */
  volumetric: boolean;
  /** Side of the hemispherical cloud map (texels) */
  mapSize: number;
  /** Tiles per side the map is split into: one snapshot = tiles^2 draws spread over many frames */
  tiles: number;
  marchSteps: number;
  lightSteps: number;
  /** 3D noise resolution */
  noiseSize: number;
  /** Seconds a cloud snapshot takes to build in the background */
  period: number;
  /** Upper bound of tiles per frame in normal operation / while catching up after a sudden change */
  maxTiles: number;
  burstTiles: number;
  /** Reflection cube face size and the minimum time between refreshes (s) */
  iblSize: number;
  iblInterval: number;
  stars: number;
}

export const SKY_TIERS: Record<SkyTier, SkyTierConfig> = {
  high: {
    tier: 'high', volumetric: true, mapSize: 1024, tiles: 8, marchSteps: 56, lightSteps: 5, noiseSize: 96,
    period: 1.2, maxTiles: 2, burstTiles: 6, iblSize: 128, iblInterval: 0.5, stars: 2600,
  },
  medium: {
    tier: 'medium', volumetric: true, mapSize: 640, tiles: 8, marchSteps: 30, lightSteps: 3, noiseSize: 64,
    period: 2, maxTiles: 2, burstTiles: 4, iblSize: 64, iblInterval: 1.5, stars: 1500,
  },
  low: {
    tier: 'low', volumetric: false, mapSize: 384, tiles: 4, marchSteps: 1, lightSteps: 1, noiseSize: 0,
    period: 2.5, maxTiles: 1, burstTiles: 2, iblSize: 64, iblInterval: 4, stars: 700,
  },
};

export function hasFloatTargets(gl: THREE.WebGLRenderer): boolean {
  return gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float');
}

/** Tier pinned by `?sky=` */
function urlSkyTier(): SkyTier | null {
  const t = new URLSearchParams(window.location.search).get('sky');
  return t === 'low' || t === 'medium' || t === 'high' ? t : null;
}

/** Pinned by the URL or the graphics settings: no automatic pick and no stepping down */
export function isSkyPinned(): boolean {
  return urlSkyTier() !== null || getGraphics().sky !== 'auto';
}

export function pickSkyTier(gl: THREE.WebGLRenderer): SkyTier {
  const forced = urlSkyTier();
  if (forced) return forced;
  if (!hasFloatTargets(gl) || gl.capabilities.maxTextureSize < 4096) return 'low';
  const chosen = getGraphics().sky;
  if (chosen !== 'auto') return chosen;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const touch = window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|Mobile/i.test(nav.userAgent);
  const weak = (nav.deviceMemory ?? 8) <= 3 || (nav.hardwareConcurrency ?? 8) <= 3;
  if (touch) return weak ? 'low' : 'medium';
  return weak ? 'medium' : 'high';
}

export function lowerTier(t: SkyTier): SkyTier | null {
  return t === 'high' ? 'medium' : t === 'medium' ? 'low' : null;
}

export type SkyLoadVerdict = 'lower' | 'restore' | null;

/** Seconds ignored after a step down (the new clouds build up), then seconds measured */
const TRIAL_SETTLE = 1.5;
const TRIAL_LENGTH = 3;

/**
 * Reports sustained slowness that the DPR governor could not fix: the pixel ratio already sits at its
 * floor and the frame rate still stays under ~40 FPS for 4 s.
 *
 * A browser that caps the frame rate (30 FPS while saving battery) looks the same from here, so every
 * step down is a trial: if frames did not get shorter, the sky was not the cause and its tier comes back.
 */
export class SkyLoadWatch {
  private slow = 0;
  private lastDpr = 0;
  /** Frame time while slow: total seconds and frame count */
  private slowTime = 0;
  private slowFrames = 0;
  /** Running trial: the frame time to beat, elapsed and measured time */
  private trial: { before: number; age: number; time: number; frames: number } | null = null;
  /** The sky was cleared of blame; asked again only after the frame rate has recovered */
  private cleared = false;
  private fast = 0;

  /** 'lower': step down one tier; 'restore': the last step did not help, take it back */
  tick(dt: number, dpr: number, rayTracing: boolean): SkyLoadVerdict {
    // Background tabs, loading hitches and debugger pauses are not GPU load
    // and Ray Tracing at its best never trades looks for speed
    if ((rayTracing && !TRACING[getGraphics().tracing].yields) || dt > 0.2 || document.hidden) return null;
    const floor = dprLimits(rayTracing).min + 0.03;

    const trial = this.trial;
    if (trial) {
      trial.age += dt;
      if (trial.age > TRIAL_SETTLE) {
        trial.time += dt;
        trial.frames += 1;
      }
      // The governor raising the resolution again is proof enough that the step helped
      if (dpr > floor) this.trial = null;
      else if (trial.time >= TRIAL_LENGTH) {
        this.trial = null;
        if (trial.time / trial.frames > trial.before * 0.92) {
          this.cleared = true;
          this.fast = 0;
          return 'restore';
        }
      }
      return null;
    }

    if (this.cleared) {
      this.fast = dt < 1 / 45 ? this.fast + dt : Math.max(0, this.fast - dt * 2);
      if (this.fast > 4) this.cleared = false;
      return null;
    }

    if (dpr > floor || dpr !== this.lastDpr) {
      this.lastDpr = dpr;
      this.resetSlow();
      return null;
    }
    this.slow = dt > 1 / 40 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow === 0) this.resetSlow();
    else {
      this.slowTime += dt;
      this.slowFrames += 1;
    }
    if (this.slow < 4) return null;
    this.trial = { before: this.slowTime / this.slowFrames, age: 0, time: 0, frames: 0 };
    this.resetSlow();
    return 'lower';
  }

  private resetSlow(): void {
    this.slow = 0;
    this.slowTime = 0;
    this.slowFrames = 0;
  }
}
