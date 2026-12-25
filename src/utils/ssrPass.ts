import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { detectMobileDevice } from './mobileControls';
import { SKY_UNIFORMS } from './skyUniforms';

/**
 * Reflections by tracing rays through the depth of the finished picture: wet streets, puddles, ponds, window panes.
 * How much a pixel mirrors comes in the alpha of the picture (1 = not at all, `rtMirror` in skyMaterialPatch.ts), so
 * there is no second geometry pass and everything else costs two texture reads. Rays are traced at half resolution. What is not on the screen cannot be
 * mirrored: the ground shows the horizon there, a window keeps the sky it already has.
 *
 * Has to come right after the RenderPass, and always writes alpha 1.
 */
const STEPS = typeof window !== 'undefined' && detectMobileDevice() ? 20 : 36;

const VERTEX = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Lays the traced colours (times their strength, which is in the alpha) over the picture; how much a pixel mirrors stays sharp */
const BLEND = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform sampler2D tTraced;
void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  vec4 traced = texture2D(tTraced, vUv) * clamp(1.0 - base.a, 0.0, 1.0);
  gl_FragColor = vec4(base.rgb * (1.0 - traced.a) + traced.rgb, 1.0);
}`;

const FRAGMENT = /* glsl */ `
#include <packing>
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform highp sampler2D tDepth;
uniform vec2 texel;
uniform vec2 range;
uniform mat4 projection;
uniform mat4 unprojection;
uniform mat4 toWorld;
uniform vec3 uFogColor;
uniform float uTime;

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
// Of the neighbours on either side the nearer in depth: the other may lie beyond an edge
vec3 slope(vec3 p, vec2 d) {
  vec3 a = viewAt(vUv + d) - p, b = p - viewAt(vUv - d);
  return abs(a.z) < abs(b.z) ? a : b;
}

void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  gl_FragColor = vec4(0.0);
  float mirror = 1.0 - base.a;
  if (mirror < 0.02 || texture2D(tDepth, vUv).x >= 1.0) return;

  vec3 p = viewAt(vUv);
  float away = length(p);
  vec3 eye = p / away;
  vec3 n = normalize(cross(slope(p, vec2(texel.x, 0.0)), slope(p, vec2(0.0, texel.y))));
  vec3 up = normalize((vec4(0.0, 1.0, 0.0, 0.0) * toWorld).xyz);
  bool ground = dot(n, up) > 0.8;
  if (ground) {
    // Streets are all but level: this is steadier than depth far away. Small ripples, still in the distance
    vec2 w = (toWorld * vec4(p, 1.0)).xz;
    vec2 wave = sin(w * vec2(7.0, 5.0) + w.yx * vec2(3.0, -8.0) + uTime * vec2(2.1, 1.7)) + sin(w * vec2(-13.0, 11.0) + w.yx * 6.0 - uTime * 2.6);
    wave *= 0.006 * (1.4 - mirror) / (1.0 + away * 0.06);
    n = normalize((vec4(wave.x, 1.0, wave.y, 0.0) * toWorld).xyz);
  }
  vec3 ray = reflect(eye, n);
  float facing = clamp(-dot(eye, n), 0.0, 1.0);
  float strength = (ground ? 0.12 + 0.88 * pow(1.0 - facing, 3.0) : 0.07 + 0.93 * pow(1.0 - facing, 4.0));

  float dice = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 from = p + n * (0.02 + away * 0.002);
  float stride = 0.25 + away * 0.012;
  // In a pane the uneven start would show as grain, and thin things as holes
  float t = ground ? stride * dice : stride, last = 0.0;
  float thick = ground ? 1.6 : 1.1;
  vec2 hit = vec2(-1.0);
  for (int i = 0; i < ${STEPS}; i++) {
    last = t;
    t += stride;
    stride *= 1.13;
    vec3 q = from + ray * t;
    if (q.z > -range.x) break;
    vec2 uv = toScreen(q);
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) break;
    float behind = viewZ(uv) - q.z;
    if (behind > 0.0 && behind < stride * thick + 0.25) {
      float lo = last, hi = t;
      for (int k = 0; k < 5; k++) {
        float mid = (lo + hi) * 0.5;
        vec3 m = from + ray * mid;
        if (viewZ(toScreen(m)) > m.z) hi = mid; else lo = mid;
      }
      t = hi;
      hit = toScreen(from + ray * hi);
      break;
    }
  }

  vec3 missed = ground ? uFogColor : base.rgb;
  vec3 seen = missed;
  if (hit.x >= 0.0) {
    // Rough ground draws lights out towards the eye
    float smear = (ground ? 0.045 * (1.25 - mirror) : 0.004) * t / (t + away);
    vec3 sum = vec3(0.0);
    for (int k = -2; k <= 2; k++) sum += min(texture2D(tDiffuse, clamp(hit + vec2(0.0, (float(k) + (ground ? dice - 0.5 : 0.0)) * smear), 0.0, 1.0)).rgb, vec3(6.0));
    vec2 edge = smoothstep(vec2(0.0), vec2(0.1, 0.06), hit) * smoothstep(vec2(0.0), vec2(0.1, 0.06), 1.0 - hit);
    seen = mix(missed, sum * 0.2, edge.x * edge.y);
  }
  gl_FragColor = vec4(seen * strength, strength);
}`;

export class SsrPass extends Pass {
  /** Depth the RenderPass has just written; the composer swaps its two buffers */
  depth: THREE.Texture | null = null;
  private readonly material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      tDiffuse: { value: null }, tDepth: { value: null }, texel: { value: new THREE.Vector2(1, 1) }, range: { value: new THREE.Vector2() },
      projection: { value: null }, unprojection: { value: null }, toWorld: { value: null },
      uFogColor: SKY_UNIFORMS.uFogColor, uTime: SKY_UNIFORMS.uTime,
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly traced = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly blend = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: BLEND,
    uniforms: { tDiffuse: { value: null }, tTraced: { value: this.traced.texture } },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly quad = new FullScreenQuad(this.material);

  constructor(private readonly camera: THREE.PerspectiveCamera) { super(); }

  override setSize(width: number, height: number): void {
    this.material.uniforms.texel.value.set(1 / width, 1 / height);
    this.traced.setSize(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2)));
  }

  override render(gl: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const u = this.material.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = this.depth;
    u.range.value.set(this.camera.near, this.camera.far);
    u.projection.value = this.camera.projectionMatrix;
    u.unprojection.value = this.camera.projectionMatrixInverse;
    u.toWorld.value = this.camera.matrixWorld;
    this.quad.material = this.material;
    gl.setRenderTarget(this.traced);
    this.quad.render(gl);

    this.blend.uniforms.tDiffuse.value = readBuffer.texture;
    this.quad.material = this.blend;
    gl.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(gl);
  }

  override dispose(): void {
    this.material.dispose();
    this.blend.dispose();
    this.traced.dispose();
    this.quad.dispose();
  }
}
