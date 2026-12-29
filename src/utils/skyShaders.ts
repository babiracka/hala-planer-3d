import { MIE_G, SKY_H, SKY_W } from './atmosphere';
import { NIGHT_HORIZON_GAIN } from './dayCycle';

/**
 * GLSL of the sky: 3D noise, the cloud ray marcher (writes lighting TERMS into a hemispherical map),
 * the cloud shadow map, the Milky Way bake, and the dome that composes everything per pixel.
 */

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

export const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const HASH = /* glsl */ `
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float valueNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 w = fract(p);
  w = w * w * (3.0 - 2.0 * w);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), w.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), w.x), w.y),
    mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), w.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), w.x), w.y),
    w.z);
}
`;

/** One slice of the tileable noise volume: R Perlin-Worley, GBA Worley octaves */
export const NOISE_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uSlice;
varying vec2 vUv;
${HASH}
vec3 grad(vec3 cell, float period) { return hash33(mod(cell, period) + 17.0) * 2.0 - 1.0; }
float perlin(vec3 p, float period) {
  vec3 i = floor(p);
  vec3 w = fract(p);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  float n[8];
  for (int k = 0; k < 8; k++) {
    vec3 o = vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1));
    n[k] = dot(grad(i + o, period), w - o);
  }
  return mix(mix(mix(n[0], n[1], u.x), mix(n[2], n[3], u.x), u.y), mix(mix(n[4], n[5], u.x), mix(n[6], n[7], u.x), u.y), u.z);
}
float worley(vec3 p, float period) {
  vec3 i = floor(p);
  vec3 w = fract(p);
  float d = 1.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      for (int z = -1; z <= 1; z++) {
        vec3 o = vec3(float(x), float(y), float(z));
        vec3 r = o + hash33(mod(i + o, period) + 5.0) - w;
        d = min(d, dot(r, r));
      }
  return 1.0 - sqrt(d);
}
void main() {
  vec3 p = vec3(vUv, uSlice);
  float pn = 0.0;
  float a = 0.55;
  float fr = 4.0;
  for (int i = 0; i < 4; i++) { pn += a * perlin(p * fr, fr); fr *= 2.0; a *= 0.5; }
  pn = clamp(pn * 1.1 + 0.5, 0.0, 1.0);
  float w1 = worley(p * 4.0, 4.0);
  float w2 = worley(p * 8.0, 8.0);
  float w3 = worley(p * 16.0, 16.0);
  float wf = clamp(w1 * 0.625 + w2 * 0.25 + w3 * 0.125, 0.0, 1.0);
  // Perlin dilated by Worley: connected, but with billowy tops
  float pw = clamp((pn - (wf - 1.0)) / (2.0 - wf), 0.0, 1.0);
  gl_FragColor = vec4(pw, w1, w2, w3);
}
`;

/** Hemisphere <-> square: octahedral map, densest near the horizon where most of the sky is seen */
const OCTA = /* glsl */ `
vec3 octaDecode(vec2 uv) {
  vec2 e = uv * 2.0 - 1.0;
  vec2 p = vec2(e.x + e.y, e.x - e.y) * 0.5;
  return normalize(vec3(p.x, max(0.0005, 1.0 - abs(p.x) - abs(p.y)), p.y));
}
vec2 octaEncode(vec3 d) {
  vec2 p = d.xz / (abs(d.x) + abs(d.y) + abs(d.z));
  return vec2(p.x + p.y, p.x - p.y) * 0.5 + 0.5;
}
`;

/** Distance (km) along direction elevation y to a shell h km above a round Earth */
const SHELL = /* glsl */ `
float shellDist(float y, float h) {
  float b = 6360.0 * y;
  float c = 2.0 * 6360.0 * h + h * h;
  return c / (b + sqrt(b * b + c));
}
`;

const CLOUD_DENSITY = /* glsl */ `
uniform vec2 uOffset;
uniform float uCoverage;
uniform float uDensity;
uniform float uBase;
uniform float uThickness;
uniform float uCumulus;
float remap01(float v, float lo) { return clamp((v - lo) / max(1e-4, 1.0 - lo), 0.0, 1.0); }

#ifdef VOLUMETRIC
uniform highp sampler3D uNoise;
// p: km, x/z relative to the camera, y = altitude
float cloudDensity(vec3 p, bool detail) {
  float h = (p.y - uBase) / uThickness;
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec3 q = vec3(p.xz + uOffset, p.y);
  // Large patches: clusters of cloud and open gaps
  float patchy = texture(uNoise, vec3(q.xy * 0.035, 0.37)).r;
  float cov = clamp(uCoverage + (patchy - 0.52) * 1.5 * (1.0 - uCoverage * 0.8), 0.0, 1.0);
  // Every cell gets its own height, so tops are uneven
  float tall = texture(uNoise, vec3(q.xy * 0.11, 0.81)).r;
  float top = mix(0.92, clamp(0.35 + tall * 0.95, 0.3, 1.0), uCumulus);
  float profile = smoothstep(0.0, mix(0.18, 0.07, uCumulus), h) * (1.0 - smoothstep(top * mix(0.75, 0.3, uCumulus), top, h));
  if (profile <= 0.0) return 0.0;
  vec4 n = texture(uNoise, q * vec3(0.24, 0.24, 0.3));
  float d = remap01(n.r * mix(0.8, 1.0, profile), 1.0 - cov * 0.72 * mix(0.55, 1.0, profile));
  d *= profile;
  if (d <= 0.0) return 0.0;
  if (detail) {
    vec4 e = texture(uNoise, q * vec3(1.13, 1.13, 1.27) + vec3(0.0, 0.0, uOffset.x * 0.05));
    float er = e.g * 0.55 + e.b * 0.3 + e.a * 0.15;
    // Wispy at the base, cauliflower at the top
    er = mix(1.0 - er, er, clamp(h * 5.0, 0.0, 1.0));
    d = remap01(d, (1.0 - er) * mix(0.32, 0.55, uCumulus) * (1.0 - d * 0.6));
  }
  return d * uDensity;
}
#else
// Fallback without 3D textures: one flat layer of 2D fbm
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 w = fract(p);
  w = w * w * (3.0 - 2.0 * w);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), w.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), w.x), w.y);
}
float flatDensity(vec2 p) {
  vec2 q = (p + uOffset) * 0.9;
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise2(q); q = mat2(1.6, 1.2, -1.2, 1.6) * q + 7.3; a *= 0.5; }
  // The second term closes the gaps in overcast weather without touching fair-weather clouds
  float cov = 1.0 - uCoverage * 0.78 - 0.17 * smoothstep(0.4, 0.7, uCoverage);
  return smoothstep(cov - 0.12, cov + 0.3, v + 0.06);
}
#endif
`;

/**
 * Cloud map: R = directly lit light (single scattering), G = softly diffused light (approximated
 * multiple scattering), B = sky light, A = transmittance. RGB stored as square roots.
 * Colours are applied in the dome shader, so sunsets and lightning react at once.
 */
export const CLOUD_MAP_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uKeyDir;
uniform float uSeed;
varying vec2 vUv;
${HASH}
${OCTA}
${SHELL}
${CLOUD_DENSITY}
const float SIGMA = 26.0;

void main() {
  vec3 d = octaDecode(vUv);
#ifdef VOLUMETRIC
  float t0 = shellDist(d.y, uBase);
  float t1 = shellDist(d.y, uBase + uThickness);
  // Grazing rays run through the layer for tens of km: haze hides that part anyway
  t1 = min(t1, t0 + 14.0);
  if (t0 > 75.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float dt = (t1 - t0) / float(MARCH_STEPS);
  float t = t0 + dt * hash13(vec3(gl_FragCoord.xy, uSeed));
  float through = 1.0;
  vec3 lit = vec3(0.0);
  vec3 L = normalize(vec3(uKeyDir.x, max(uKeyDir.y, 0.02), uKeyDir.z));
  for (int i = 0; i < MARCH_STEPS; i++) {
    vec3 p = d * t;
    p.y += dot(p.xz, p.xz) / 12720.0;
    float den = cloudDensity(p, true);
    if (den > 0.002) {
      // Optical depth towards the light, with growing steps
      float tau = 0.0;
      float s = 0.06;
      float at = 0.0;
      for (int k = 0; k < LIGHT_STEPS; k++) {
        tau += cloudDensity(p + L * (at + s * 0.5), k < 2) * s;
        at += s;
        s *= 1.9;
      }
      tau *= SIGMA;
      float h = clamp((p.y - uBase) / uThickness, 0.0, 1.0);
      float seg = exp(-den * SIGMA * dt);
      float w = through * (1.0 - seg);
      // "Powder": thin edges facing the light scatter less
      float powder = 1.0 - 0.55 * exp(-den * SIGMA * 0.09);
      lit.r += w * exp(-tau) * powder;
      lit.g += w * (exp(-tau * 0.22) * 0.7 + exp(-tau * 0.06) * 0.3) * mix(0.75, 1.0, h);
      lit.b += w * mix(0.32, 1.0, pow(h, 0.7)) * (1.0 - 0.35 * den);
      through *= seg;
      if (through < 0.01) { through = 0.0; break; }
    }
    t += dt;
  }
  gl_FragColor = vec4(sqrt(lit), through);
#else
  float t = shellDist(d.y, uBase + uThickness * 0.3);
  if (t > 75.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec2 p = d.xz * t;
  float den = flatDensity(p);
  float toward = flatDensity(p + uKeyDir.xz / max(0.25, uKeyDir.y) * 0.22);
  float a = 1.0 - exp(-den * (2.0 + uDensity * 3.0));
  float shade = exp(-toward * 1.6 * uDensity);
  vec3 lit = a * vec3(shade * 0.6, mix(0.35, 0.95, shade), mix(1.0, 0.45, den * min(uDensity, 1.4) * 0.8));
  gl_FragColor = vec4(sqrt(lit), 1.0 - a);
#endif
}
`;

/** Transmittance of the cloud layer towards the key light over a square of ground around the camera */
export const CLOUD_SHADOW_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uKeyDir;
uniform float uExtent;
varying vec2 vUv;
${CLOUD_DENSITY}
void main() {
  vec3 L = normalize(vec3(uKeyDir.x, max(uKeyDir.y, 0.16), uKeyDir.z));
  vec2 g = (vUv - 0.5) * uExtent;
#ifdef VOLUMETRIC
  float tau = 0.0;
  const int N = 7;
  for (int i = 0; i < N; i++) {
    float y = uBase + uThickness * (float(i) + 0.5) / float(N);
    tau += cloudDensity(vec3(g.x + L.x / L.y * y, y, g.y + L.z / L.y * y), false);
  }
  float tr = exp(-tau * uThickness / float(N) * 9.0);
#else
  float y = uBase + uThickness * 0.3;
  float tr = exp(-flatDensity(g + L.xz / L.y * y) * 2.5 * uDensity);
#endif
  gl_FragColor = vec4(vec3(tr), 1.0);
}
`;

/** Milky Way in galactic longitude (x, centre = galactic centre) / latitude (y, +-45 deg) */
export const MILKY_WAY_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
${HASH}
float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 6; i++) { v += a * valueNoise(p); p = p * 2.07 + 3.1; a *= 0.5; }
  return v;
}
void main() {
  float l = (vUv.x - 0.5) * 6.2831853;
  float b = (vUv.y - 0.5) * 1.5707963;
  vec3 p = vec3(cos(b) * cos(l), cos(b) * sin(l), sin(b));
  float centre = exp(-l * l * 0.55);
  float warp = (fbm(p * 3.0) - 0.5) * 0.16;
  float width = mix(0.13, 0.24, centre);
  // x * x: pow() of a negative base is undefined in GLSL
  float bandX = (b + warp) / width;
  float band = exp(-bandX * bandX);
  float clouds = fbm(p * 7.0 + 11.0);
  float glow = band * mix(0.35, 1.0, centre) * smoothstep(0.2, 0.85, clouds + 0.22);
  // The Great Rift: dust lanes near the plane
  float dustX = (b + warp * 1.4 + 0.015) / 0.055;
  float dust = exp(-dustX * dustX) * smoothstep(0.38, 0.62, fbm(p * 5.0 + 40.0));
  glow *= 1.0 - 0.8 * dust;
  float grain = fbm(p * 60.0);
  glow *= 0.75 + 0.5 * grain;
  vec3 col = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.86, 0.7), centre * 0.7) * glow;
  gl_FragColor = vec4(sqrt(col), 1.0);
}
`;

export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // Rotation only: the dome is infinitely far for every camera (main view, mirrors, floor reflection)
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  // Pin to the far plane: drawn after the opaque scene, only where nothing covers it
  gl_Position = p.xyww;
}
`;

const CLOUD_LOOKUP = /* glsl */ `
uniform sampler2D uCloudA;
uniform sampler2D uCloudB;
uniform vec4 uCloudShift;
uniform float uCloudMix;
uniform float uCloudMid;
uniform float uCloudOn;
${OCTA}
${SHELL}
// The map is centred on where the camera and the wind were when it was rendered: re-project through
// the layer so that clouds drift smoothly between snapshots
vec4 cloudAt(sampler2D map, vec3 d, float dist, vec2 shift) {
  vec4 c = texture2D(map, octaEncode(vec3(d.x * dist + shift.x, d.y * dist, d.z * dist + shift.y)));
  return vec4(c.rgb * c.rgb, c.a);
}
vec4 clouds(vec3 d, out float dist) {
  dist = shellDist(max(d.y, 0.0), uCloudMid);
  if (uCloudOn < 0.5 || d.y <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
  return mix(cloudAt(uCloudA, d, dist, uCloudShift.xy), cloudAt(uCloudB, d, dist, uCloudShift.zw), uCloudMix);
}
`;

/** Defines: CAPTURE = reflection cube variant (no discs, no stars, no lightning, lit ground below) */
export const SKY_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uTime;
uniform sampler2D uSkyBase;
uniform sampler2D uSkyMie;
uniform vec3 uSunDir;
uniform vec3 uSunDisc;
uniform vec3 uNightSky;
uniform vec3 uOvercast;
uniform float uOvercastMix;
uniform vec3 uCloudKey;
uniform vec3 uCloudAmbient;
uniform vec3 uKeyDir;
uniform vec3 uFogColor;
uniform float uHazeHeight;
uniform float uNight;
varying vec3 vDir;
#ifdef CAPTURE
uniform vec3 uGroundColor;
uniform float uBlend;
#else
uniform sampler2D uMilky;
uniform mat3 uToGalactic;
uniform float uStars;
uniform vec3 uMoonDir;
uniform vec3 uMoonUp;
uniform float uMoonDisc;
uniform float uMoonGlow;
uniform float uFlash;
uniform vec3 uFlashDir;
uniform vec2 uCamXZ;
uniform float uParallax;
#endif
${HASH}
${CLOUD_LOOKUP}
const float PI_ = 3.14159265;

float miePhase(float c) {
  const float g = ${f(MIE_G)};
  return (3.0 / (8.0 * PI_)) * ((1.0 - g * g) / (2.0 + g * g)) * (1.0 + c * c) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
}
// Henyey-Greenstein relative to isotropic scattering
float hg(float c, float g) {
  return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
}

vec3 scatteredSky(vec3 d) {
  float el = asin(clamp(d.y, 0.0, 1.0));
  vec2 dh = normalize(d.xz + vec2(1e-5, 0.0));
  vec2 sh = normalize(uSunDir.xz + vec2(1e-5, 0.0));
  float az = acos(clamp(dot(dh, sh), -1.0, 1.0)) / PI_;
  vec2 uv = vec2((az * ${f(SKY_W - 1)} + 0.5) / ${f(SKY_W)}, (sqrt(el / (0.5 * PI_)) * ${f(SKY_H - 1)} + 0.5) / ${f(SKY_H)});
#ifdef CAPTURE
  float cap = 1.2;
#else
  float cap = 6.0;
#endif
  return texture2D(uSkyBase, uv).rgb + texture2D(uSkyMie, uv).rgb * min(miePhase(dot(d, uSunDir)), cap);
}

#ifndef CAPTURE
// Lunar maria as soft blobs in disc coordinates (x right, y north), as seen from Earth
float maria(vec2 p) {
  float m = 0.0;
  m += smoothstep(0.36, 0.2, length((p - vec2(-0.28, 0.52)) * vec2(1.0, 1.1)));   // Imbrium
  m += smoothstep(0.24, 0.13, length(p - vec2(0.27, 0.46)));                        // Serenitatis
  m += smoothstep(0.26, 0.14, length((p - vec2(0.48, 0.14)) * vec2(1.0, 1.2)));   // Tranquillitatis
  m += smoothstep(0.13, 0.07, length((p - vec2(0.8, 0.29)) * vec2(1.4, 1.0)));    // Crisium
  m += smoothstep(0.18, 0.09, length((p - vec2(0.7, -0.11)) * vec2(1.3, 1.0)));   // Fecunditatis
  m += smoothstep(0.13, 0.07, length(p - vec2(0.5, -0.27)));                        // Nectaris
  m += smoothstep(0.5, 0.2, length((p - vec2(-0.62, 0.2)) * vec2(1.5, 0.8)));      // Procellarum
  m += smoothstep(0.24, 0.12, length(p - vec2(-0.22, -0.32)));                      // Nubium
  m += smoothstep(0.13, 0.07, length(p - vec2(-0.6, -0.4)));                        // Humorum
  return min(m, 1.0);
}
#endif

void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 sky = scatteredSky(d);
  // Airglow, moonlit air, and the faint dome of Wroclaw's lights to the north (-X)
  sky += uNightSky * (1.0 + ${f(NIGHT_HORIZON_GAIN - 1)} * exp(-h * 5.0));
  vec3 city = vec3(0.015, 0.0105, 0.006) * uNight * exp(-h * 6.0) * smoothstep(-0.5, 1.0, -d.x);
  sky += city;
  // Overcast: the light above the clouds is already mixed on its way down (CIE overcast gradient)
  sky = mix(sky, uOvercast * (0.72 + 0.5 * h), uOvercastMix);

  float dist;
  vec4 c = clouds(d, dist);

#ifndef CAPTURE
  // --- everything behind the clouds ---
  float md = dot(d, uMoonDir);
  vec3 behind = sky;
  if (uStars > 0.01 && h > 0.0) {
    vec3 g = uToGalactic * d;
    float b = asin(clamp(g.z, -1.0, 1.0));
    vec2 muv = vec2(atan(g.y, g.x) / 6.2831853 + 0.5, b / 1.5707963 + 0.5);
    // textureLod: atan wraps around, which would break the automatic mip level
    vec3 mw = textureLod(uMilky, muv, 0.0).rgb;
    behind += mw * mw * 0.12 * uStars * uStars * smoothstep(0.02, 0.45, h) * step(abs(b), 0.78);
  }
  if (md > 0.99985 && uMoonDisc > 0.001) {
    const float RADIUS = 0.0155;
    vec3 right = normalize(cross(uMoonDir, uMoonUp));
    vec3 up = cross(right, uMoonDir);
    vec2 q = vec2(dot(d, right), dot(d, up)) / RADIUS;
    float r = length(q);
    float disc = smoothstep(1.03, 0.97, r);
    vec3 n = normalize(right * q.x + up * q.y - uMoonDir * sqrt(max(0.0, 1.0 - min(r, 1.0) * min(r, 1.0))));
    float lit = smoothstep(-0.03, 0.3, dot(n, uSunDir));
    float rough = valueNoise(vec3(q * 5.0, 3.0)) * 0.6 + valueNoise(vec3(q * 13.0, 9.0)) * 0.4;
    float albedo = mix(1.0, 0.52, maria(q + (rough - 0.5) * 0.12)) * (0.82 + 0.3 * rough);
    // Tycho and its rays
    vec2 ty = q - vec2(-0.12, -0.68);
    float ang = atan(ty.y, ty.x);
    albedo += 0.25 * smoothstep(0.09, 0.02, length(ty)) + 0.1 * pow(0.5 + 0.5 * sin(ang * 9.0 + 1.0), 6.0) * smoothstep(0.8, 0.05, length(ty));
    behind = mix(behind, sky + vec3(1.0, 0.965, 0.9) * albedo * (lit + 0.015) * uMoonDisc, disc);
  }
  // Moon aureole
  behind += vec3(0.62, 0.75, 1.0) * uMoonGlow * (0.05 * pow(max(md, 0.0), 900.0) + 0.022 * pow(max(md, 0.0), 60.0));
  float sd = dot(d, uSunDir);
  float sunAng = acos(clamp(sd, -1.0, 1.0));
  behind += uSunDisc * smoothstep(0.0118, 0.0098, sunAng);
  // Thick cloud hides the discs completely, thin haze lets them glow through
  float seen = c.a * c.a * (1.0 - uOvercastMix);
  vec3 col = mix(sky, behind, seen);
#else
  vec3 col = sky;
#endif

  // --- clouds ---
  float cosKey = dot(d, uKeyDir);
#ifdef CAPTURE
  float single = min(mix(hg(cosKey, 0.6), 1.0, 0.4), 1.6);
#else
  // Strong forward peak = bright rim against the light
  float single = min(mix(hg(cosKey, 0.82), hg(cosKey, -0.25), 0.35), 7.0);
#endif
  vec3 cl = uCloudKey * (c.r * single * 0.42 + c.g * (0.55 + 0.3 * hg(cosKey, 0.35)) * 0.62) + (uCloudAmbient + city * 2.0) * c.b;
#ifndef CAPTURE
  if (uFlash > 0.0) {
    float near = max(dot(d, uFlashDir), 0.0);
    cl += vec3(0.62, 0.7, 1.0) * uFlash * (1.0 - c.a) * (0.12 + 0.9 * pow(near, 5.0) * (0.45 + 0.9 * c.b + 0.6 * c.g));
    col += vec3(0.62, 0.7, 1.0) * uFlash * 0.06;
  }
#endif
  // Aerial perspective: distant clouds sink into the sky behind them
  float air = 1.0 - exp(-dist / 34.0);
  cl = mix(cl, sky * (1.0 - c.a), air);
  col = col * c.a + cl;

#ifndef CAPTURE
  // Three far layers of cloud banks at the horizon. Each sits at its own distance, so walking or driving
  // slides them along the horizon at different speeds (near the quickest) - the parallax of the backdrop.
  if (uParallax > 0.5 && d.y > 0.0) {
    float az = atan(d.z, d.x);
    vec2 side = vec2(-sin(az), cos(az));
    float vis = 1.0 - 0.55 * uOvercastMix;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      // Distance to the layer (km): the nearest slides the fastest
      float dist = mix(0.9, 5.2, fi * 0.5);
      float a = az - dot(uCamXZ, side) * 0.001 / dist + uTime * (0.0045 - fi * 0.0012);
      vec2 circ = vec2(cos(a), sin(a));
      float n = valueNoise(vec3(circ * (2.6 + fi * 1.5), 3.0 + fi * 7.0)) * 0.6
              + valueNoise(vec3(circ * (7.0 + fi * 4.0), 11.0 + fi * 5.0)) * 0.4;
      float top = mix(0.15, 0.05, fi * 0.5) * (0.3 + 0.95 * n);
      float edge = 0.016 - fi * 0.004;
      float band = smoothstep(top + edge, top - edge, d.y) * smoothstep(0.0, 0.012, d.y);
      vec3 bank = mix(uCloudAmbient * 0.8 + uCloudKey * 0.22, uFogColor, 0.62 - fi * 0.13);
      col = mix(col, bank, band * (0.3 + 0.1 * fi) * vis);
    }
  }
#endif

  // Ground haze / fog: the same colour three.js fades distant objects to, so there is no seam
  float haze = d.y > 0.0 ? exp(-h / uHazeHeight) : 1.0;
  col = mix(col, uFogColor, haze);

#ifdef CAPTURE
  col = mix(col, uGroundColor, smoothstep(0.0, -0.12, d.y));
  gl_FragColor = vec4(col, uBlend);
#else
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Night gradients band without a little noise
  gl_FragColor.rgb += (hash13(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
#endif
}
`;

export const STAR_VERTEX = /* glsl */ `
attribute vec3 aColor;
attribute float aFlux;
uniform mat3 uStarBasis;
uniform float uStars;
uniform float uTime;
uniform float uPixelRatio;
varying vec3 vColor;
${CLOUD_LOOKUP}
void main() {
  vec3 d = uStarBasis * position;
  float dist;
  float tr = clouds(d, dist).a;
  // Atmospheric extinction near the horizon and scintillation, stronger when low
  float ext = smoothstep(0.01, 0.35, d.y);
  float phase = dot(position, vec3(91.7, 57.3, 133.1));
  float twinkle = 1.0 + (0.35 - 0.25 * ext) * sin(uTime * (5.0 + fract(phase) * 6.0) + phase * 7.0);
  float flux = aFlux * uStars * ext * tr * tr * twinkle;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
  gl_Position = flux < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : p.xyww;
  float size = clamp(1.7 + sqrt(flux) * 2.1, 1.7, 6.0);
  gl_PointSize = size * uPixelRatio;
  vColor = aColor * min(flux * 2.4, 1.7);
}
`;

export const STAR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.15, r);
  gl_FragColor = vec4(vColor * a, 1.0);
  #include <colorspace_fragment>
}
`;
