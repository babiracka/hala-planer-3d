import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { CloudLook } from './weather';
import type { SkyTierConfig } from './skyQuality';
import { hasFloatTargets } from './skyQuality';
import { renderOrigin } from './renderOrigin';
import { CLOUD_SHADOW_PARAMS, CLOUD_SHADOW_TARGET } from './skyMaterialPatch';
import { CLOUD_MAP_FRAGMENT, CLOUD_SHADOW_FRAGMENT, FULLSCREEN_VERTEX, NOISE_FRAGMENT } from './skyShaders';

/**
 * Time-sliced volumetric clouds.
 *
 * The whole hemisphere is ray-marched into a square map, a few tiles per frame, on a hidden target.
 * The dome cross-fades between the two latest finished snapshots and re-projects both by wind and
 * camera movement, so the cost per frame is small and constant: it does not depend on the screen
 * resolution, and mirrors, the floor reflection and the reflection cube reuse the same map for the
 * price of a texture lookup.
 */

/** km/s; about three times a real breeze so that the drift is visible */
const WIND = new THREE.Vector2(0.021, 0.0125);
/** Ground square covered by the cloud shadow map (km) */
const SHADOW_EXTENT = 4;
const NOISE_SLICES_PER_FRAME = 4;

interface Snapshot {
  target: THREE.WebGLRenderTarget;
  offset: THREE.Vector2;
}

export interface CloudInput {
  keyDir: readonly [number, number, number];
  look: CloudLook;
  cameraX: number;
  cameraZ: number;
  /** 0 = sky not visible (pause), 1 = normal pace */
  pace: number;
}

export class CloudRenderer {
  /** Older / newer finished snapshot */
  a: Snapshot;
  b: Snapshot;
  mix = 1;
  ready = false;
  /** Current drift of the noise field relative to the camera (km) */
  readonly offset = new THREE.Vector2();

  private c: Snapshot;
  private noise: THREE.WebGL3DRenderTarget | null = null;
  private noiseSlice = 0;
  private noiseQuad: FullScreenQuad | null = null;
  private readonly mapQuad: FullScreenQuad;
  private readonly shadowQuad: FullScreenQuad;
  private readonly look: Record<string, THREE.IUniform>;
  private readonly mapUniforms: Record<string, THREE.IUniform>;
  private tile = 0;
  private tileDebt = 0;
  private finished = 0;
  private readonly shadowOffset = new THREE.Vector2();
  private readonly shadowCenter = new THREE.Vector2();
  private hasShadow = false;
  /** Values the snapshot under construction was started with */
  private latched = { x: 0, y: 1, z: 0, coverage: -1, density: 0, base: 0, thickness: 0 };

  constructor(private readonly gl: THREE.WebGLRenderer, readonly config: SkyTierConfig) {
    const makeSnapshot = (): Snapshot => ({
      target: new THREE.WebGLRenderTarget(config.mapSize, config.mapSize, {
        type: config.tier === 'high' && hasFloatTargets(gl) ? THREE.HalfFloatType : THREE.UnsignedByteType,
        depthBuffer: false,
        generateMipmaps: false,
      }),
      offset: new THREE.Vector2(),
    });
    this.a = makeSnapshot();
    this.b = makeSnapshot();
    this.c = makeSnapshot();

    let volumetric = config.volumetric;
    if (volumetric) {
      const n = config.noiseSize;
      const rt = new THREE.WebGL3DRenderTarget(n, n, n, { depthBuffer: false });
      // The 3D target replaces the texture it built from the options: configure it directly
      const t = rt.texture;
      t.format = THREE.RGBAFormat;
      t.type = THREE.UnsignedByteType;
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
      const prev = gl.getRenderTarget();
      gl.setRenderTarget(rt, 0);
      const ctx = gl.getContext();
      const ok = ctx.checkFramebufferStatus(ctx.FRAMEBUFFER) === ctx.FRAMEBUFFER_COMPLETE;
      gl.setRenderTarget(prev);
      if (ok) {
        this.noise = rt;
        this.noiseQuad = new FullScreenQuad(
          new THREE.ShaderMaterial({
            vertexShader: FULLSCREEN_VERTEX,
            fragmentShader: NOISE_FRAGMENT,
            uniforms: { uSlice: { value: 0 } },
            depthTest: false,
            depthWrite: false,
          })
        );
      } else {
        rt.dispose();
        volumetric = false;
      }
    }

    const defines: Record<string, string | number> = { MARCH_STEPS: config.marchSteps, LIGHT_STEPS: config.lightSteps };
    if (volumetric) defines.VOLUMETRIC = '';
    this.look = {
      uNoise: { value: this.noise?.texture ?? null },
      uOffset: { value: new THREE.Vector2() },
      uCoverage: { value: 0 },
      uDensity: { value: 1 },
      uBase: { value: 1.4 },
      uThickness: { value: 1 },
      uCumulus: { value: 1 },
      uKeyDir: { value: new THREE.Vector3(0, 1, 0) },
    };
    this.mapUniforms = { ...this.look, uSeed: { value: 0 } };
    const quad = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new FullScreenQuad(
        new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false })
      );
    this.mapQuad = quad(CLOUD_MAP_FRAGMENT, this.mapUniforms);
    this.shadowQuad = quad(CLOUD_SHADOW_FRAGMENT, { ...this.look, uExtent: { value: SHADOW_EXTENT } });
  }

  /** The key light turned, the weather moved or the player teleported: the current map is outdated */
  private isStale(input: CloudInput): boolean {
    const l = this.latched;
    const k = input.keyDir;
    const len = Math.hypot(k[0], k[1], k[2]) || 1;
    const dot = (k[0] * l.x + k[1] * l.y + k[2] * l.z) / len;
    return (
      dot < 0.9976 || // ~4 deg
      Math.abs(input.look.coverage - l.coverage) > 0.03 ||
      Math.abs(input.look.density - l.density) > 0.1 ||
      Math.abs(input.look.base - l.base) > 0.06 ||
      Math.abs(input.look.thickness - l.thickness) > 0.15 ||
      this.offset.distanceToSquared(this.b.offset) > 0.16
    );
  }

  /** Advance by one frame. Renders at most a few tiles; restores all renderer state it touches. */
  update(dt: number, input: CloudInput): void {
    // Wall clock, so all players in a room see roughly the same clouds
    const t = (Date.now() / 1000) % 20000;
    this.offset.set(input.cameraX / 1000 - WIND.x * t, input.cameraZ / 1000 - WIND.y * t);

    const gl = this.gl;
    const prevTarget = gl.getRenderTarget();
    const prevAutoClear = gl.autoClear;
    gl.autoClear = false;

    if (this.noise && this.noiseQuad) {
      const n = this.config.noiseSize;
      for (let i = 0; i < NOISE_SLICES_PER_FRAME && this.noiseSlice < n; i++, this.noiseSlice++) {
        (this.noiseQuad.material as THREE.ShaderMaterial).uniforms.uSlice.value = (this.noiseSlice + 0.5) / n;
        gl.setRenderTarget(this.noise, this.noiseSlice);
        this.noiseQuad.render(gl);
      }
      if (this.noiseSlice >= n) {
        (this.noiseQuad.material as THREE.Material).dispose();
        this.noiseQuad.dispose();
        this.noiseQuad = null;
      }
    } else {
      this.renderTiles(dt, input);
    }

    this.publishShadow(input);
    gl.setRenderTarget(prevTarget);
    gl.autoClear = prevAutoClear;
  }

  private renderTiles(dt: number, input: CloudInput): void {
    const { tiles, period, maxTiles, burstTiles, mapSize } = this.config;
    const total = tiles * tiles;
    const burst = this.finished < 2 || this.isStale(input);
    if (this.finished >= 2 && input.pace < 0) return;
    if (!burst && input.pace <= 0) return;

    let count: number;
    if (burst) {
      count = burstTiles;
      this.tileDebt = 0;
    } else {
      this.tileDebt = Math.min(maxTiles, this.tileDebt + (dt * total * input.pace) / period);
      count = Math.floor(this.tileDebt);
      this.tileDebt -= count;
    }

    const size = mapSize / tiles;
    const target = this.c.target;
    for (let i = 0; i < count; i++) {
      if (this.tile === 0) this.latch(input);
      target.scissorTest = true;
      target.scissor.set((this.tile % tiles) * size, Math.floor(this.tile / tiles) * size, size, size);
      this.gl.setRenderTarget(target);
      this.mapQuad.render(this.gl);
      this.tile += 1;
      if (this.tile < total) continue;
      // Snapshot complete: it becomes the newest one and the fade restarts from the previous
      this.tile = 0;
      this.finished += 1;
      const oldest = this.a;
      this.a = this.b;
      this.b = this.c;
      this.c = oldest;
      if (this.finished === 1) {
        // Nothing to fade from yet
        this.ready = true;
        this.mix = 1;
      }
      this.renderShadow();
      break;
    }
    if (this.finished >= 2) this.mix = this.tile / total;
  }

  private latch(input: CloudInput): void {
    const k = input.keyDir;
    const len = Math.hypot(k[0], k[1], k[2]) || 1;
    const l = this.latched;
    l.x = k[0] / len;
    l.y = k[1] / len;
    l.z = k[2] / len;
    l.coverage = input.look.coverage;
    l.density = input.look.density;
    l.base = input.look.base;
    l.thickness = input.look.thickness;
    const u = this.look;
    u.uKeyDir.value.set(l.x, l.y, l.z);
    u.uCoverage.value = l.coverage;
    u.uDensity.value = l.density;
    u.uBase.value = l.base;
    u.uThickness.value = l.thickness;
    u.uCumulus.value = input.look.cumulus;
    u.uOffset.value.copy(this.offset);
    this.mapUniforms.uSeed.value = (this.finished % 8) * 7.31;
    this.c.offset.copy(this.offset);
    this.shadowCenter.set(input.cameraX, input.cameraZ);
  }

  private renderShadow(): void {
    this.gl.setRenderTarget(CLOUD_SHADOW_TARGET);
    this.shadowQuad.render(this.gl);
    this.shadowOffset.copy(this.b.offset);
    this.hasShadow = true;
  }

  private publishShadow(input: CloudInput): void {
    const p = CLOUD_SHADOW_PARAMS;
    if (!this.hasShadow) {
      p[3] = 0;
      return;
    }
    // The square drifts with the wind between refreshes (camera movement cancels out)
    const windX = this.offset.x - input.cameraX / 1000 - (this.shadowOffset.x - this.shadowCenter.x / 1000);
    const windZ = this.offset.y - input.cameraZ / 1000 - (this.shadowOffset.y - this.shadowCenter.y / 1000);
    p[0] = this.shadowCenter.x - windX * 1000 - renderOrigin.x;
    p[2] = this.shadowCenter.y - windZ * 1000 - renderOrigin.z;
    p[1] = 1 / (SHADOW_EXTENT * 1000);
    p[3] = input.look.shadow;
  }

  dispose(): void {
    CLOUD_SHADOW_PARAMS[3] = 0;
    for (const s of [this.a, this.b, this.c]) s.target.dispose();
    this.noise?.dispose();
    for (const q of [this.mapQuad, this.shadowQuad, this.noiseQuad]) {
      if (!q) continue;
      (q.material as THREE.Material).dispose();
      q.dispose();
    }
  }
}
