import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import type { TracingLevel } from './graphicsSettings';
import { RT_AROUND, RT_AROUND_CUBE, RT_AROUND_GLSL } from './rtAround';
import { SKY_UNIFORMS } from './skyUniforms';

/**
 * Light of the Ray Tracing mode, traced through the depth of the finished picture. How finely depends on the slider in the graphics settings (TRACING):
 * - reflections on wet streets, puddles, ponds and window panes. How much a pixel mirrors comes in the alpha of the
 *   picture (1 = not at all, `rtMirror` in skyMaterialPatch.ts). What is not on the screen comes from the cube
 *   around the player (rtAround.ts), further away from the horizon
 * - light bouncing off everything bright nearby, in its colour
 * - shafts of sunlight between houses and trees
 *
 * Has to come right after the RenderPass, reads the depth that one has written, and always writes alpha 1.
 */
/** Draws the whole picture at another resolution, for photos; null outside Ray Tracing mode */
export const TRACED_PICTURE: { draw: ((pixelRatio: number) => void) | null } = { draw: null };

const VERTEX = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const COMMON = /* glsl */ `
#include <packing>
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform highp sampler2D tDepth;
uniform vec2 texel;
uniform vec2 range;
uniform mat4 projection;
uniform mat4 unprojection;
uniform mat4 toWorld;
uniform vec3 eyeAt;

float viewZ(vec2 uv) { return perspectiveDepthToViewZ(texture2D(tDepth, uv).x, range.x, range.y); }
vec3 viewAt(vec2 uv) {
  float z = viewZ(uv);
  vec4 far = unprojection * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  return far.xyz / far.z * z;
}
vec2 toScreen(vec3 p) {
  vec4 c = projection * vec4(p, 1.0);
  return c.xy / c.w * 0.5 + 0.5;
}
bool outside(vec2 uv) { return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))); }
// Of the neighbours on either side the nearer in depth: the other may lie beyond an edge
vec3 slope(vec3 p, vec2 d) {
  vec3 a = viewAt(vUv + d) - p, b = p - viewAt(vUv - d);
  return abs(a.z) < abs(b.z) ? a : b;
}
vec3 normalOf(vec3 p) { return normalize(cross(slope(p, vec2(texel.x, 0.0)), slope(p, vec2(0.0, texel.y)))); }
float dither(float k) { return fract(52.9829189 * fract(dot(gl_FragCoord.xy + k * 5.588238, vec2(0.06711056, 0.00583715)))); }
`;

const REFLECT = /* glsl */ `
${COMMON}
${RT_AROUND_GLSL}
uniform vec3 uFogColor;
uniform float uTime;

vec3 trace(vec3 p, vec3 n, vec3 eye, float away, float mirror, bool ground, float dice, vec3 own) {
  vec3 ray = reflect(eye, n);
  float rough = (1.0 - mirror) * (1.0 - mirror);
  vec3 from = p + n * (0.02 + away * 0.002);
  float stride = 0.12 + away * 0.006;
  // In a pane the uneven start would show as grain, and thin things as holes
  float t = ground ? stride * dice : stride, last = 0.0;
  float thick = ground ? 1.6 : 1.1;
  vec2 hit = vec2(-1.0);
  for (int i = 0; i < STEPS; i++) {
    last = t;
    t += stride;
    stride *= GROWTH;
    vec3 q = from + ray * t;
    if (q.z > -range.x) break;
    vec2 uv = toScreen(q);
    if (outside(uv)) break;
    float behind = viewZ(uv) - q.z;
    if (behind > 0.0 && behind < stride * thick + 0.25) {
      float lo = last, hi = t;
      for (int k = 0; k < 6; k++) {
        float mid = (lo + hi) * 0.5;
        vec3 m = from + ray * mid;
        if (viewZ(toScreen(m)) > m.z) hi = mid; else lo = mid;
      }
      t = hi;
      hit = toScreen(from + ray * hi);
      break;
    }
  }

  vec3 missed = own;
  if (ground) {
    missed = uFogColor;
    vec3 place = eyeAt + mat3(toWorld) * p;
    float known = rtAround.w > 0.0 ? 1.0 - smoothstep(35.0, 80.0, distance(place, rtAround.xyz)) : 0.0;
    if (known > 0.0) missed = mix(missed, rtAroundAt(place, mat3(toWorld) * ray, 1.0 + 2.0 * (1.0 - mirror)), known);
  }
  if (hit.x < 0.0) return min(missed, vec3(6.0));
  // Rough ground draws lights out towards the eye
  float smear = (ground ? 0.015 + 0.12 * rough : 0.002) * t / (t + away);
  vec3 sum = vec3(0.0);
  for (int k = -2; k <= 2; k++) sum += min(texture2D(tDiffuse, clamp(hit + vec2(0.0, (float(k) + (ground ? dice - 0.5 : 0.0)) * smear), 0.0, 1.0)).rgb, vec3(6.0));
  vec2 edge = smoothstep(vec2(0.0), vec2(0.1, 0.06), hit) * smoothstep(vec2(0.0), vec2(0.1, 0.06), 1.0 - hit);
  return mix(missed, sum * 0.2, edge.x * edge.y);
}

void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  gl_FragColor = vec4(0.0);
  float mirror = 1.0 - base.a;
  if (mirror < 0.02 || texture2D(tDepth, vUv).x >= 1.0) return;

  vec3 p = viewAt(vUv);
  float away = length(p);
  vec3 eye = p / away;
  vec3 n = normalOf(p);
  vec3 up = normalize((vec4(0.0, 1.0, 0.0, 0.0) * toWorld).xyz);
  bool ground = dot(n, up) > 0.8;
  vec2 wave = vec2(0.0);
  if (ground) {
    // Streets are all but level: this is steadier than depth far away. Small ripples, still in the distance
    vec2 w = (toWorld * vec4(p, 1.0)).xz;
    wave = sin(w * vec2(7.0, 5.0) + w.yx * vec2(3.0, -8.0) + uTime * vec2(2.1, 1.7)) + sin(w * vec2(-13.0, 11.0) + w.yx * 6.0 - uTime * 2.6);
    wave *= 0.006 * (1.4 - mirror) / (1.0 + away * 0.06);
    n = normalize((vec4(wave.x, 1.0, wave.y, 0.0) * toWorld).xyz);
  }
  float facing = clamp(-dot(eye, n), 0.0, 1.0);
  float strength = (ground ? 0.12 + 0.88 * pow(1.0 - facing, 3.0) : 0.07 + 0.93 * pow(1.0 - facing, 4.0));

  // The less a surface mirrors, the more blurred
  float rough = (1.0 - mirror) * (1.0 - mirror);
  vec3 seen = vec3(0.0);
  for (int r = 0; r < RAYS; r++) {
    float a = 6.2832 * (float(r) + dither(3.0)) / float(RAYS);
    // Wet asphalt is not a perfect mirror: a bundle of rays
    vec3 m = ground ? normalize(n + (vec4(cos(a), 0.0, sin(a), 0.0) * toWorld).xyz * (0.003 + 0.07 * rough)) : n;
    seen += trace(p, m, eye, away, mirror, ground, (float(r) + dither(0.0)) / float(RAYS), base.rgb);
    if (!ground) { seen *= float(RAYS); break; }
  }
  gl_FragColor = vec4(seen / float(RAYS) * strength, strength);
}`;

/** Light that has bounced once: rays into the half sphere over each point, as far as a few metres */
const BOUNCE = /* glsl */ `
${COMMON}
void main() {
  gl_FragColor = vec4(0.0);
  if (texture2D(tDepth, vUv).x >= 1.0) return;
  vec3 p = viewAt(vUv);
  float away = length(p);
  if (away > 120.0) return;
  vec3 n = normalOf(p);
  if (dot(n, p) > 0.0) n = -n;
  vec3 side = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
  vec3 over = cross(n, side);
  vec3 from = p + n * (0.03 + away * 0.004);
  float reach = 4.0 + away * 0.12;
  float turn = dither(0.0), start = dither(7.0);
  vec3 sum = vec3(0.0);
  for (int r = 0; r < BOUNCES; r++) {
    float u = (float(r) + 0.5) / float(BOUNCES);
    float a = 6.2832 * fract(float(r) * 0.618034 + turn);
    vec3 ray = n * sqrt(1.0 - u) + (side * cos(a) + over * sin(a)) * sqrt(u);
    for (int i = 1; i <= 14; i++) {
      float s = (float(i) - start) / 14.0;
      vec3 q = from + ray * reach * s * s;
      if (q.z > -range.x) break;
      vec2 uv = toScreen(q);
      if (outside(uv)) break;
      float behind = viewZ(uv) - q.z;
      if (behind > 0.02 && behind < 0.35 + reach * s * 0.2) {
        sum += min(texture2D(tDiffuse, uv).rgb, vec3(2.5)) * (1.0 - s * s * s);
        break;
      }
    }
  }
  gl_FragColor = vec4(sum / float(BOUNCES) * smoothstep(120.0, 60.0, away), 1.0);
}`;

/** Smooths the grain of the few rays, but not across edges */
const SMOOTH = /* glsl */ `
${COMMON}
uniform sampler2D tLight;
uniform vec2 along;
void main() {
  float z = viewZ(vUv);
  vec3 sum = vec3(0.0);
  float all = 0.0;
  for (int i = -5; i <= 5; i++) {
    vec2 uv = vUv + along * float(i);
    float w = exp(-float(i * i) * 0.06) * exp(-abs(viewZ(uv) - z) / (0.06 + abs(z) * 0.02));
    sum += texture2D(tLight, uv).rgb * w;
    all += w;
  }
  gl_FragColor = vec4(sum / max(all, 0.0001), 1.0);
}`;

/** How much of the sun's glow in the haze reaches the eye past what stands in front of it */
const SHAFTS = /* glsl */ `
${COMMON}
uniform vec3 sunView;
void main() {
  gl_FragColor = vec4(0.0);
  if (sunView.z > -0.05) return;
  vec4 far = unprojection * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  float phase = pow(max(dot(normalize(far.xyz), sunView), 0.0), 6.0);
  vec2 sun = toScreen(sunView * 100.0);
  float sum = 0.0, all = 0.0, dice = dither(0.0);
  for (int i = 0; i < TAPS; i++) {
    float s = (float(i) + dice) / float(TAPS);
    vec2 uv = mix(vUv, sun, s);
    float w = 1.0 - s * 0.6;
    all += w;
    if (!outside(uv)) sum += w * step(1.0, texture2D(tDepth, uv).x);
  }
  gl_FragColor = vec4(phase * sum / all);
}`;

/**
 * Lays it all over the picture; how much a pixel mirrors stays sharp. The colour of a surface itself is not known:
 * a guess from how it looks, half way to grey.
 */
const BLEND = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform sampler2D tTraced;
uniform sampler2D tLight;
uniform sampler2D tShafts;
uniform vec3 sunColor;
void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  vec4 traced = texture2D(tTraced, vUv) * clamp(1.0 - base.a, 0.0, 1.0);
  vec3 hue = base.rgb / (max(base.r, max(base.g, base.b)) + 0.02);
#if BOUNCES > 0
  // Bounced light shows in the shade; what is lit already must not wash out
  float bright = dot(base.rgb, vec3(0.2126, 0.7152, 0.0722));
  // and black stays black
  float dark = 0.3 + 0.7 * smoothstep(0.0, 0.14, max(base.r, max(base.g, base.b)));
  vec3 lit = base.rgb + texture2D(tLight, vUv).rgb * mix(vec3(0.3), hue * 0.6, 0.6) * dark / (1.0 + bright * bright * 6.0);
#else
  vec3 lit = base.rgb;
#endif
  gl_FragColor = vec4(lit * (1.0 - traced.a) + traced.rgb + sunColor * texture2D(tShafts, vUv).r, 1.0);
}`;

const half = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });

export class SsrPass extends Pass {
  /** Depth the RenderPass has just written; the composer swaps its two buffers */
  depth: THREE.Texture | null = null;
  private readonly shared = {
    tDiffuse: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null },
    texel: { value: new THREE.Vector2(1, 1) }, range: { value: new THREE.Vector2() },
    projection: { value: new THREE.Matrix4() }, unprojection: { value: new THREE.Matrix4() }, toWorld: { value: new THREE.Matrix4() },
    eyeAt: { value: new THREE.Vector3() },
  };
  private readonly traced = half();
  private readonly light = [half(), half()];
  private readonly shafts = half();
  private readonly reflect = this.make(REFLECT, {
    uFogColor: SKY_UNIFORMS.uFogColor, uTime: SKY_UNIFORMS.uTime, rtAround: { value: RT_AROUND }, rtAroundMap: { value: RT_AROUND_CUBE.texture },
  });
  private readonly bounce = this.make(BOUNCE);
  private readonly smooth = this.make(SMOOTH, { tLight: { value: null }, along: { value: new THREE.Vector2() } });
  private readonly shaft = this.make(SHAFTS, { sunView: { value: new THREE.Vector3() } });
  private readonly blend = this.make(BLEND, {
    tTraced: { value: this.traced.texture }, tLight: { value: this.light[0].texture }, tShafts: { value: this.shafts.texture }, sunColor: { value: new THREE.Vector3() },
  });
  private readonly quad = new FullScreenQuad();

  constructor(private readonly camera: THREE.PerspectiveCamera, private readonly level: TracingLevel) {
    super();
    // Not in make(): it runs before `level` is set
    const defines = { STEPS: level.steps, GROWTH: level.growth, RAYS: level.rays, BOUNCES: level.bounces, TAPS: level.shaftTaps };
    for (const m of [this.reflect, this.bounce, this.shaft, this.blend]) m.defines = defines;
  }

  private make(fragmentShader: string, own: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms: { ...this.shared, ...own }, depthTest: false, depthWrite: false, toneMapped: false });
  }

  override setSize(width: number, height: number): void {
    this.shared.texel.value.set(1 / width, 1 / height);
    const { mirrorScale } = this.level;
    this.traced.setSize(Math.max(1, Math.floor(width * mirrorScale)), Math.max(1, Math.floor(height * mirrorScale)));
    const [w, h] = [Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))];
    for (const t of [...this.light, this.shafts]) t.setSize(w, h);
  }

  private draw(gl: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    gl.setRenderTarget(target);
    this.quad.render(gl);
  }

  /** `eye`: where the camera is as drawn, see renderOrigin.ts */
  eye(x: number, y: number, z: number): void { this.shared.eyeAt.value.set(x, y, z); }

  override render(gl: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const u = this.shared;
    const cam = this.camera;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = this.depth;
    u.range.value.set(cam.near, cam.far);
    u.projection.value.copy(cam.projectionMatrix);
    u.unprojection.value.copy(cam.projectionMatrixInverse);
    u.toWorld.value.copy(cam.matrixWorld);
    this.draw(gl, this.reflect, this.traced);

    const s = this.smooth.uniforms;
    if (this.level.bounces) this.draw(gl, this.bounce, this.light[0]);
    // Wide first, then fine
    for (const step of this.level.bounces ? [3, 1.4] : []) {
      for (const [i, x, y] of [[0, 1, 0], [1, 0, 1]] as const) {
        s.tLight.value = this.light[i].texture;
        s.along.value.set(x * step * 2 * u.texel.value.x, y * step * 2 * u.texel.value.y);
        this.draw(gl, this.smooth, this.light[1 - i]);
      }
    }

    const sun = SKY_UNIFORMS.uSunDir.value;
    this.shaft.uniforms.sunView.value.copy(sun).transformDirection(cam.matrixWorldInverse);
    const shine = 0.3 * THREE.MathUtils.smoothstep(sun.y, -0.02, 0.06) * (1 - SKY_UNIFORMS.uOvercastMix.value) * (1.3 - 0.8 * Math.max(sun.y, 0));
    this.blend.uniforms.sunColor.value.copy(SKY_UNIFORMS.uCloudKey.value).multiplyScalar(shine);
    this.draw(gl, this.shaft, this.shafts);

    this.draw(gl, this.blend, this.renderToScreen ? null : writeBuffer);
  }

  override dispose(): void {
    for (const m of [this.reflect, this.bounce, this.smooth, this.shaft, this.blend]) m.dispose();
    for (const t of [this.traced, this.shafts, ...this.light]) t.dispose();
    this.quad.dispose();
  }
}
