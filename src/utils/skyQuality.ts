import type * as THREE from 'three';

/**
 * Sky quality tiers. The tier is picked once from the device's capabilities and can only step DOWN at
 * runtime (see `SkyLoadWatch`), so it never fights the DPR governor in Scene.tsx.
 * `?sky=low|medium|high` in the URL forces a tier.
 */
export type SkyTier = 'low' | 'medium' | 'high';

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

/** Tier pinned by `?sky=`: no automatic pick and no stepping down */
export function forcedSkyTier(): SkyTier | null {
  const t = new URLSearchParams(window.location.search).get('sky');
  return t === 'low' || t === 'medium' || t === 'high' ? t : null;
}

export function pickSkyTier(gl: THREE.WebGLRenderer): SkyTier {
  const forced = forcedSkyTier();
  if (forced) return forced;
  if (!hasFloatTargets(gl) || gl.capabilities.maxTextureSize < 4096) return 'low';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const touch = window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|Mobile/i.test(nav.userAgent);
  const weak = (nav.deviceMemory ?? 8) <= 3 || (nav.hardwareConcurrency ?? 8) <= 3;
  if (touch) return weak ? 'low' : 'medium';
  return weak ? 'medium' : 'high';
}

export function lowerTier(t: SkyTier): SkyTier | null {
  return t === 'high' ? 'medium' : t === 'medium' ? 'low' : null;
}

/**
 * Reports sustained slowness that the DPR governor could not fix: the pixel ratio already sits at its
 * floor and the frame rate still stays under ~40 FPS for 4 s.
 */
export class SkyLoadWatch {
  private slow = 0;
  private lastDpr = 0;

  /** Returns true when the sky should step down one tier */
  tick(dt: number, dpr: number, rayTracing: boolean): boolean {
    // Background tabs, loading hitches and debugger pauses are not GPU load
    if (dt > 0.2 || document.hidden) return false;
    const floor = Math.min(window.devicePixelRatio || 1, rayTracing ? 0.82 : 1.04);
    if (dpr > floor || dpr !== this.lastDpr) {
      this.lastDpr = dpr;
      this.slow = 0;
      return false;
    }
    this.slow = dt > 1 / 40 ? this.slow + dt : Math.max(0, this.slow - dt * 2);
    if (this.slow < 4) return false;
    this.slow = 0;
    return true;
  }
}
