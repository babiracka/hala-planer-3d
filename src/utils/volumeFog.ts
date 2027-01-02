import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { playerLevel } from '../city/level';
import { HALL } from '../types';
import { ENV, isPlanDay } from './envState';
import { getGraphics, type GraphicsSettings } from './graphicsSettings';
import { MAX_BEAMS, MAX_LAMPS, NIGHT_PARS, NIGHT_UNIFORMS } from './nightLight';
import { detectMobileDevice } from './mobileControls';
import { renderOrigin } from './renderOrigin';
import { SKY_UNIFORMS } from './skyUniforms';

/**
 * Fog with a body: banks that drift with the wind and lie close to the ground, shafts of sunlight between houses and
 * trees, a glow around the street lamps and the beams of the headlights.
 *
 * A short march through the depth of the picture at half the resolution, laid over it by depth. The lamps are not
 * marched: their light along a ray has a closed form. The plain linear fog of the scene stays underneath, it hides the
 * edge of the city; here is only what lies in front of it.
 */

/** The light whose shadow map cuts the shafts, set by SunLight in Scene.tsx */
export const SUN_LIGHT: { current: THREE.DirectionalLight | null } = { current: null };

/** Phones always take the low one */
const STEPS = { low: 12, full: 26 } as const;
/** No march goes further (m) */
const REACH = 150;
/** Density of the thickest fog at the ground, per metre */
const DENSITY = 0.034;
/** The banks repeat after this far (m) */
const PERIOD = 96;
const WIND = [0.9, 0.05, 0.5] as const;

/** Mist on clear mornings: thickest around sunrise */
function morningMist(): number {
  if (ENV.hour > 12) return 0;
  const { smoothstep } = THREE.MathUtils;
  return 0.4 * smoothstep(ENV.sunAltDeg, -9, -1) * (1 - smoothstep(ENV.sunAltDeg, 5, 16));
}

/** How much of this fog there is now, 0..1 */
export function volumeFogAmount(): number {
  if (isPlanDay() || getGraphics().fog === 'off') return 0;
  const { haze } = ENV.air;
  return Math.max(haze * haze, morningMist());
}

/** Tiling value noise in two octaves; one fetch gives both */
function makeNoise(): THREE.Data3DTexture {
  const N = 32;
  const data = new Uint8Array(N * N * N);
  const octave = (cells: number, seed: number) => {
    const grid = new Float32Array(cells ** 3);
    let s = seed;
    for (let i = 0; i < grid.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      grid[i] = s / 4294967296;
    }
    const at = (x: number, y: number, z: number) => grid[(x % cells) + cells * ((y % cells) + cells * (z % cells))];
    const ease = (t: number) => t * t * (3 - 2 * t);
    return (x: number, y: number, z: number) => {
      const [px, py, pz] = [(x / N) * cells, (y / N) * cells, (z / N) * cells];
      const [ix, iy, iz] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
      const [fx, fy, fz] = [ease(px - ix), ease(py - iy), ease(pz - iz)];
      const { lerp } = THREE.MathUtils;
      const row = (dy: number, dz: number) => lerp(at(ix, iy + dy, iz + dz), at(ix + 1, iy + dy, iz + dz), fx);
      return lerp(lerp(row(0, 0), row(1, 0), fy), lerp(row(0, 1), row(1, 1), fy), fz);
    };
  };
  const [big, small] = [octave(4, 7), octave(8, 91)];
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) data[i++] = 255 * (0.65 * big(x, y, z) + 0.35 * small(x, y, z));
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const VERTEX = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Light the fog sends to the eye, and in the alpha how much of the picture behind it is left */
const MARCH = /* glsl */ `
#include <packing>
${NIGHT_PARS}
varying vec2 vUv;
uniform highp sampler2D tDepth;
uniform sampler2D tShadow;
uniform highp sampler3D tNoise;
uniform mat4 shadowMatrix;
uniform float hasShadow;
uniform vec2 range;
uniform mat4 unprojection;
uniform mat4 toWorld;
// In drawing coordinates, see renderOrigin.ts
uniform vec3 eye;
uniform vec3 drift;
uniform float density;
uniform float ground;
uniform float height;
uniform vec3 uFogColor;
uniform vec3 uKeyDir;
uniform vec3 sunColor;

float fogAt(vec3 p) {
  // No fog comes into the hall
  if (p.x > 0.0 && p.x < ${HALL.LENGTH.toFixed(2)} && p.z > 0.0 && p.z < ${HALL.WIDTH.toFixed(2)} && p.y > -0.4 && p.y < ${(HALL.HEIGHT + 0.5).toFixed(2)}) return 0.0;
  float low = exp(-max(p.y - ground, 0.0) / height);
  if (low < 0.01) return 0.0;
  vec3 q = (p - eye) / ${PERIOD.toFixed(1)} + drift;
  float n = texture(tNoise, q * vec3(1.0, 2.0, 1.0)).r * 0.7 + texture(tNoise, q * vec3(3.0, 5.0, 3.0)).r * 0.3;
  return density * low * (0.12 + 1.9 * smoothstep(0.36, 0.66, n));
}

float sunAt(vec3 p) {
  if (hasShadow < 0.5) return 1.0;
  vec3 s = (shadowMatrix * vec4(p, 1.0)).xyz;
  if (any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) return 1.0;
  return step(s.z, unpackRGBAToDepth(texture2D(tShadow, s.xy)) + 0.0005);
}

vec3 beamsAt(vec3 p, vec3 ray) {
  float sum = 0.0;
  for (int i = 0; i < ${MAX_BEAMS}; i++) {
    if (float(i) >= nightParams.z) break;
    vec4 from = nightBeamPos[i], beam = nightBeamDir[i];
    vec3 v = p - from.xyz;
    float ahead = dot(v, beam.xyz);
    if (ahead <= 0.05 || ahead >= from.w || nightBeamInside[i] > 0.5) continue;
    vec3 off = v - beam.xyz * ahead;
    float side = 1.0 - smoothstep(0.1, 0.55, length(off.xz) / ahead);
    float cut = mix(1.0, 0.04, smoothstep(-0.01, 0.06, off.y / ahead)) * (1.0 - smoothstep(0.05, 0.3, off.y / ahead));
    // Brightest towards whoever the car is coming at
    float c = dot(ray, -beam.xyz);
    sum += beam.w * side * cut * (1.0 - ahead / from.w) * smoothstep(0.0, 1.5, ahead) * (0.2 + 0.8 * max(c, 0.0) * c) / (1.0 + dot(v, v) * 0.012);
  }
  return vec3(1.0, 0.92, 0.78) * (sum * 1.5);
}

/** Light of the lamps along the ray up to \`end\`: the integral of 1 / distance squared, inside the reach of each */
vec3 lampsAlong(vec3 ray, float end) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_LAMPS}; i++) {
    if (float(i) >= nightParams.y) break;
    vec4 at = nightLampPos[i], lamp = nightLampColor[i];
    vec3 to = at.xyz - eye;
    float along = dot(to, ray), away = dot(to, to);
    float h2 = max(away - along * along, 0.0), in2 = at.w * at.w - h2;
    if (in2 <= 0.0) continue;
    float a = max(along - sqrt(in2), 0.0), b = min(along + sqrt(in2), end);
    if (b <= a) continue;
    float soft = h2 + 0.02 * lamp.w * lamp.w, h = sqrt(soft);
    float lit = (atan((b - along) / h) - atan((a - along) / h)) / h - (b - a) / (at.w * at.w + soft - h2);
    // The shade throws the light down
    float closest = eye.y + ray.y * clamp(along, a, b);
    float shade = mix(0.3, 1.0, smoothstep(-1.0, 1.5, at.y - closest));
    float d = sqrt(away);
    float fogThere = density * exp(-max(at.y - 2.0 - ground, 0.0) / height);
    // Fades well before the end of its reach, or the glow would have a rim
    float rim = in2 / (at.w * at.w);
    sum += lamp.rgb * lamp.w * lamp.w * max(lit, 0.0) * 0.4 * rim * rim * shade * fogThere * exp(-0.6 * density * d) * (1.0 - smoothstep(0.7 * nightParams.x, nightParams.x, d));
  }
  return sum * nightParams.w;
}

void main() {
  float depth = texture2D(tDepth, vUv).x;
  vec4 far = unprojection * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = far.xyz / far.w;
  float len = length(dir);
  float end = depth >= 1.0 ? ${REACH.toFixed(1)} : min(${REACH.toFixed(1)}, perspectiveDepthToViewZ(depth, range.x, range.y) / dir.z * len);
  vec3 ray = mat3(toWorld) * (dir / len);

  float c = dot(ray, uKeyDir);
  // Henyey-Greenstein, g = 0.65, 1 to the side of the sun
  float phase = 1.69 * 0.5775 / pow(1.4225 - 1.3 * c, 1.5);
  float dice = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 light = vec3(0.0);
  float left = 1.0, before = 0.0;
  for (int i = 0; i < STEPS; i++) {
    // Steps grow with the distance
    float s = float(i + 1) / float(STEPS);
    float next = end * s * (0.35 + 0.65 * s);
    float stride = next - before;
    vec3 p = eye + ray * (before + stride * dice);
    before = next;
    float fog = fogAt(p);
    if (fog <= 0.0) continue;
    float sun = sunAt(p);
    vec3 glow = uFogColor * (0.8 + 0.2 * sun) + sunColor * phase * sun;
    if (nightParams.z > 0.0) glow += beamsAt(p, ray);
    float kept = exp(-fog * stride);
    light += glow * left * (1.0 - kept);
    left *= kept;
    if (left < 0.01) break;
  }
  if (nightParams.y > 0.0) light += lampsAlong(ray, end);
  gl_FragColor = vec4(light, left);
}`;

/** Of the coarse pixels around only those at the same depth count; nine of them also even out the dither */
const BLEND = /* glsl */ `
#include <packing>
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform highp sampler2D tDepth;
uniform sampler2D tFog;
uniform vec2 texel;
uniform vec2 range;
float away(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, range.x, range.y); }
void main() {
  float z = away(vUv);
  vec4 sum = vec4(0.0);
  float all = 0.0;
  vec2 mid = (floor(vUv / texel) + 0.5) * texel;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 uv = mid + vec2(float(x), float(y)) * texel;
    float w = 0.0001 + exp(-abs(away(uv) - z) / (0.2 + 0.04 * z));
    sum += texture2D(tFog, uv) * w;
    all += w;
  }
  sum /= all;
  vec4 base = texture2D(tDiffuse, vUv);
  gl_FragColor = vec4(base.rgb * sum.a + sum.rgb, base.a);
}`;

/** Needs the depth of the picture in a buffer other than the one it writes to */
export class VolumeFogPass extends Pass {
  depth: THREE.Texture | null = null;
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly noise = makeNoise();
  private readonly shared = { tDepth: { value: null as THREE.Texture | null }, range: { value: new THREE.Vector2() } };
  private readonly own = {
    tShadow: { value: null as THREE.Texture | null }, tNoise: { value: this.noise }, shadowMatrix: { value: new THREE.Matrix4() }, hasShadow: { value: 0 },
    unprojection: { value: new THREE.Matrix4() }, toWorld: { value: new THREE.Matrix4() }, eye: { value: new THREE.Vector3() }, drift: { value: new THREE.Vector3() },
    density: { value: 0 }, ground: { value: 0 }, height: { value: 10 }, sunColor: { value: new THREE.Vector3() },
  };
  private readonly march: THREE.ShaderMaterial;
  private readonly blend = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: BLEND, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { ...this.shared, tDiffuse: { value: null }, tFog: { value: this.target.texture }, texel: { value: new THREE.Vector2(1, 1) } },
  });
  private readonly quad = new FullScreenQuad();
  private ground = NaN;

  constructor(private readonly camera: THREE.PerspectiveCamera, quality: GraphicsSettings['fog']) {
    super();
    this.march = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: MARCH, depthTest: false, depthWrite: false, toneMapped: false, defines: { STEPS: STEPS[quality === 'full' && !detectMobileDevice() ? 'full' : 'low'] },
      uniforms: { ...this.shared, ...this.own, ...NIGHT_UNIFORMS, uFogColor: SKY_UNIFORMS.uFogColor, uKeyDir: SKY_UNIFORMS.uKeyDir },
    });
  }

  override setSize(width: number, height: number): void {
    const [w, h] = [Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))];
    this.target.setSize(w, h);
    (this.blend.uniforms.texel.value as THREE.Vector2).set(1 / w, 1 / h);
  }

  /** Before each picture; without fog the pass is skipped */
  update(depth: THREE.Texture | null): void {
    const amount = volumeFogAmount();
    this.depth = depth;
    this.enabled = depth !== null && amount > 0.01;
    if (!this.enabled) return;
    const u = this.own;
    const { x, y, z } = this.camera.position;
    u.eye.value.set(x - renderOrigin.x, y, z - renderOrigin.z);
    // Wrapped here: 32-bit floats far from the hall would make the banks jump
    const t = performance.now() / 1000;
    const wrap = (v: number) => ((v / PERIOD) % 1 + 1) % 1;
    u.drift.value.set(wrap(x - WIND[0] * t), wrap(y - WIND[1] * t), wrap(z - WIND[2] * t));
    // The fog follows the ground the player is on, but not every kerb and bridge at once
    const level = playerLevel.y || 0;
    this.ground = Math.abs(level - this.ground) < 30 ? this.ground + (level - this.ground) * 0.03 : level;
    u.ground.value = this.ground;
    u.height.value = THREE.MathUtils.lerp(2.5, 14, Math.min(1, ENV.air.haze * 1.5));
    u.density.value = DENSITY * amount;

    const sun = SUN_LIGHT.current;
    const map = sun?.castShadow ? sun.shadow.map : null;
    u.hasShadow.value = map ? 1 : 0;
    u.tShadow.value = map?.texture ?? null;
    if (sun) {
      u.shadowMatrix.value.copy(sun.shadow.matrix);
      u.sunColor.value.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.intensity * 0.09);
    }
  }

  override render(gl: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const cam = this.camera;
    this.shared.tDepth.value = this.depth;
    this.shared.range.value.set(cam.near, cam.far);
    this.own.unprojection.value.copy(cam.projectionMatrixInverse);
    this.own.toWorld.value.copy(cam.matrixWorld);
    this.blend.uniforms.tDiffuse.value = readBuffer.texture;
    this.quad.material = this.march;
    gl.setRenderTarget(this.target);
    this.quad.render(gl);
    this.quad.material = this.blend;
    gl.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(gl);
  }

  override dispose(): void {
    this.target.dispose();
    this.noise.dispose();
    this.march.dispose();
    this.blend.dispose();
    this.quad.dispose();
  }
}
