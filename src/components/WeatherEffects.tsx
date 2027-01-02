import { isInHills } from '../city/bounds';
import { cellarAt } from '../city/landmarks/cellarParks';
import { playerLevel } from '../city/level';
import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CameraMode } from '../types';
import { HOUSE, policeHouse, policeStationNear } from '../police/stations';
import { HALINA, HALINA_CENTRE, HALINA_PLACE, isNearHalina } from '../utils/halina';
import { renderOrigin } from '../utils/renderOrigin';
import { getGroundY, HALL_ELEVATION, RAMP_Z_MAX, RAMP_Z_MIN } from '../utils/geometry';
import { STRUCTURES } from '../haliniarstwo/walls';
import { SITE_BUILDINGS } from '../utils/smardzowSite';
import { ENV, isPlanDay } from '../utils/envState';
import { effectsAmount } from '../utils/graphicsSettings';
import { IBL_HOLDER } from '../utils/lighting';
import { RT_PARAMS } from '../utils/skyMaterialPatch';

/**
 * Weather visuals:
 * - rain / snow as one instanced draw call each, animated entirely in the vertex shader inside a box
 *   that follows the camera (zero CPU work per particle). Particles under any roof (our long building,
 *   neighbouring halls) and below the ground are collapsed in the shader.
 * - wet / snowy ground: registered outdoor materials get darker, glossier (wet) or whiter (snow).
 */

// ---------------------------------------------------------------------------
// Wet / snowy materials
// ---------------------------------------------------------------------------

export type WeatherMaterialKind = 'ground' | 'grass' | 'roof';

interface WeatherMaterialEntry {
  kind: WeatherMaterialKind;
  baseColor: THREE.Color;
  baseRoughness: number;
  baseEnvMap: THREE.Texture | null;
  baseEnvIntensity: number;
}

const weatherMaterials = new Map<THREE.MeshStandardMaterial, WeatherMaterialEntry>();
let weatherMaterialsVersion = 0;

/**
 * Let the weather darken / gloss / whiten outdoor materials. Returns an unregister function that
 * restores the original values. Call from the component that owns the materials.
 */
export function registerWeatherMaterials(
  groups: Partial<Record<WeatherMaterialKind, THREE.MeshStandardMaterial[]>>
): () => void {
  const added: THREE.MeshStandardMaterial[] = [];
  (Object.keys(groups) as WeatherMaterialKind[]).forEach((kind) => {
    for (const mat of groups[kind] ?? []) {
      if (!mat || weatherMaterials.has(mat)) continue;
      weatherMaterials.set(mat, {
        kind,
        baseColor: mat.color.clone(),
        baseRoughness: mat.roughness,
        baseEnvMap: mat.envMap,
        baseEnvIntensity: mat.envMapIntensity,
      });
      // Puddles in Ray Tracing mode (skyMaterialPatch.ts)
      if (kind === 'ground' && !('WET_GROUND' in (mat.defines ?? {}))) {
        mat.defines = { ...mat.defines, WET_GROUND: '' };
        mat.needsUpdate = true;
      }
      added.push(mat);
    }
  });
  weatherMaterialsVersion++;
  return () => {
    for (const mat of added) {
      const e = weatherMaterials.get(mat);
      if (!e) continue;
      mat.color.copy(e.baseColor);
      mat.roughness = e.baseRoughness;
      mat.emissive.setRGB(0, 0, 0);
      if (mat.envMap !== e.baseEnvMap) {
        mat.envMap = e.baseEnvMap;
        mat.needsUpdate = true;
      }
      mat.envMapIntensity = e.baseEnvIntensity;
      weatherMaterials.delete(mat);
    }
    weatherMaterialsVersion++;
  };
}

/** Per-kind response: darkening and roughness drop at full wetness, snow whitening strength */
const WET_RESPONSE: Record<WeatherMaterialKind, { darken: number; rough: number; snow: number; reflect: number }> = {
  ground: { darken: 0.52, rough: 0.62, snow: 1, reflect: 0.35 },
  grass: { darken: 0.22, rough: 0.15, snow: 1.1, reflect: 0 },
  roof: { darken: 0.25, rough: 0.45, snow: 0.9, reflect: 0.3 },
};

/** Share of the roughness drop in Ray Tracing mode: there smooth ground would mirror its surroundings, and that is for the puddles only */
const TRACED_ROUGH = 0.3;

const SNOW_TINT = new THREE.Color(0.62, 0.65, 0.7);

function useWeatherMaterialUpdater() {
  const last = useRef({ wet: -1, snow: -1, light: -1, version: -1, traced: -1, env: null as THREE.Texture | null });
  useFrame(() => {
    const wet = ENV.wetness;
    const snow = ENV.snow;
    const light = ENV.palette.hemiIntensity;
    // Arrives a few frames after start and is replaced when the sky quality changes
    const env = IBL_HOLDER.environment;
    const traced = RT_PARAMS[0];
    const l = last.current;
    if (
      l.version === weatherMaterialsVersion &&
      l.env === env &&
      l.traced === traced &&
      Math.abs(wet - l.wet) < 0.004 &&
      Math.abs(snow - l.snow) < 0.004 &&
      Math.abs(light - l.light) < 0.01
    ) {
      return;
    }
    l.wet = wet;
    l.snow = snow;
    l.light = light;
    l.version = weatherMaterialsVersion;
    l.env = env;
    l.traced = traced;

    // Reflections on wet ground: the sky IBL, only while it is wet enough to matter
    weatherMaterials.forEach((e, mat) => {
      const r = WET_RESPONSE[e.kind];
      // Snow covers the wet look
      const wetVisible = wet * (1 - snow * 0.8);
      mat.color.copy(e.baseColor).multiplyScalar(1 - r.darken * wetVisible);
      mat.roughness = e.baseRoughness * (1 - r.rough * (traced ? TRACED_ROUGH : 1) * wetVisible) + snow * 0.05;
      // Whitening through emissive, scaled by the ambient light level so snow does not glow at night
      mat.emissive.copy(SNOW_TINT).multiplyScalar(snow * r.snow * Math.min(1, light * 0.75 + 0.04));
      const wantEnv = r.reflect > 0 && wetVisible > 0.25 && env ? env : e.baseEnvMap;
      if (mat.envMap !== wantEnv) {
        mat.envMap = wantEnv;
        mat.needsUpdate = true;
      }
      mat.envMapIntensity = wantEnv === env && env ? r.reflect * wetVisible : e.baseEnvIntensity;
    });
  });
}

// ---------------------------------------------------------------------------
// Precipitation
// ---------------------------------------------------------------------------

/** Roofed footprints (xMin, zMin, xMax, zMax) + roof heights: no rain / snow inside them */
const MAX_ROOFS = 16;
function roofBoxes(): { boxes: THREE.Vector4[]; heights: number[] } {
  const boxes: THREE.Vector4[] = [];
  const heights: number[] = [];
  // Our long building (hall + the rest of the 91 m block), floor at 0, roof below ~6 m
  boxes.push(new THREE.Vector4(-0.3, RAMP_Z_MIN, 24.6, RAMP_Z_MAX));
  heights.push(6.5);
  for (const b of SITE_BUILDINGS) {
    if (boxes.length >= MAX_ROOFS) break;
    boxes.push(new THREE.Vector4(b.xMin, b.zMin, b.xMax, b.zMax));
    heights.push(-HALL_ELEVATION + b.wallHeight + b.ridgeHeight + 0.3);
  }
  while (boxes.length < MAX_ROOFS) {
    boxes.push(new THREE.Vector4(0, 0, 0, 0));
    heights.push(-100);
  }
  return { boxes, heights };
}

/** Rented halls near the camera that keep the weather out at once: enough for the four side by side in Smardzów */
const MAX_HALLS = 4;
const hallDist = new Array<number>(MAX_HALLS);

/** Fills the uniforms with the nearest rented halls (none in creative): middle, cos and sin; half size and roof */
function placeHallRoofs(camX: number, camZ: number, halls: THREE.Vector4[], sizes: THREE.Vector4[]): void {
  hallDist.fill(Infinity);
  for (let i = 0; i < MAX_HALLS; i++) sizes[i].set(0, 0, -100, 0);
  for (const s of STRUCTURES) {
    const p = s.property;
    if (!p) continue;
    // Further than the box of falling drops reaches
    const d = Math.hypot(s.x - camX, s.z - camZ) - s.reach;
    if (d > 25) continue;
    let far = 0;
    for (let i = 1; i < MAX_HALLS; i++) if (hallDist[i] > hallDist[far]) far = i;
    if (d >= hallDist[far]) continue;
    hallDist[far] = d;
    halls[far].set(s.x - renderOrigin.x, s.z - renderOrigin.z, s.cos, s.sin);
    sizes[far].set(p.length / 2, p.width / 2, getGroundY(s.x, s.z) + p.height + 0.3, 0);
  }
}

const PRECIP_VERTEX = /* glsl */ `
#define MAX_ROOFS ${MAX_ROOFS}
#define MAX_HALLS ${MAX_HALLS}
attribute vec3 aOffset;
attribute float aRand;
uniform float uTime;
uniform float uDensity;
uniform vec3 uCam;
uniform vec3 uBox;
uniform float uSpeed;
uniform vec2 uWind;
uniform float uSnow;
uniform vec2 uSize;
uniform float uGroundY;
uniform vec4 uRoofs[MAX_ROOFS];
uniform float uRoofH[MAX_ROOFS];
uniform vec4 uHouse;
uniform vec4 uHouseSize;
uniform vec4 uHalls[MAX_HALLS];
uniform vec4 uHallSizes[MAX_HALLS];
varying float vAlpha;
varying vec2 vUv;

#include <fog_pars_vertex>

void collapse() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vAlpha = 0.0;
}

void main() {
  vUv = uv;
  if (aRand > uDensity) { collapse(); return; }
  float speed = uSpeed * (0.8 + 0.4 * fract(aRand * 7.31));
  vec3 p = aOffset * uBox;
  p.y -= uTime * speed;
  p.xz += uWind * uTime * (0.8 + 0.4 * aRand);
  if (uSnow > 0.5) {
    p.x += sin(uTime * 0.9 + aRand * 43.0) * 0.6;
    p.z += cos(uTime * 0.7 + aRand * 29.0) * 0.6;
  }
  // Wrap into the box centred on the camera
  vec3 base = uCam - uBox * 0.5;
  p = base + mod(p - base, uBox);

  if (p.y < uGroundY) { collapse(); return; }
  for (int i = 0; i < MAX_ROOFS; i++) {
    vec4 r = uRoofs[i];
    if (p.x > r.x && p.x < r.z && p.z > r.y && p.z < r.w && p.y < uRoofH[i]) { collapse(); return; }
  }

  // The police station nearby may stand at any angle: middle, cos and sin, half its size and its roof
  vec2 h = p.xz - uHouse.xy;
  if (abs(h.x * uHouse.z - h.y * uHouse.w) < uHouseSize.x && abs(h.x * uHouse.w + h.y * uHouse.z) < uHouseSize.y && p.y < uHouseSize.z) { collapse(); return; }
  for (int i = 0; i < MAX_HALLS; i++) {
    vec2 q = p.xz - uHalls[i].xy;
    if (abs(q.x * uHalls[i].z - q.y * uHalls[i].w) < uHallSizes[i].x && abs(q.x * uHalls[i].w + q.y * uHalls[i].z) < uHallSizes[i].y && p.y < uHallSizes[i].z) { collapse(); return; }
  }

  vec3 toCam = normalize(uCam - p);
  vec3 world;
  if (uSnow > 0.5) {
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    world = p + (camRight * position.x + camUp * position.y) * uSize.x * (0.7 + 0.6 * aRand);
  } else {
    vec3 dir = normalize(vec3(uWind.x, -speed, uWind.y));
    vec3 right = normalize(cross(dir, toCam));
    world = p + right * position.x * uSize.x + dir * position.y * uSize.y;
  }
  vec4 mvPosition = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  float dist = length(uCam - p);
  float halfBox = min(uBox.x, uBox.z) * 0.5;
  vAlpha = smoothstep(0.4, 1.6, dist) * (1.0 - smoothstep(halfBox * 0.6, halfBox, dist));
  #include <fog_vertex>
}
`;

const PRECIP_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uSnow;
varying float vAlpha;
varying vec2 vUv;
#include <fog_pars_fragment>
void main() {
  float a;
  if (uSnow > 0.5) {
    float d = length(vUv - 0.5) * 2.0;
    a = smoothstep(1.0, 0.2, d);
  } else {
    // Thin streak, brighter in the middle
    a = (1.0 - abs(vUv.x - 0.5) * 2.0) * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
  }
  a *= vAlpha * uOpacity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

interface PrecipConfig {
  count: number;
  box: [number, number, number];
  speed: number;
  size: [number, number];
  snow: boolean;
  opacity: number;
}

const RAIN: PrecipConfig = { count: 7000, box: [34, 18, 34], speed: 13, size: [0.014, 0.6], snow: false, opacity: 0.42 };
const SNOW: PrecipConfig = { count: 4000, box: [30, 14, 30], speed: 1.1, size: [0.06, 0.06], snow: true, opacity: 0.9 };

const Precipitation: React.FC<{ config: PrecipConfig; enabledRef: React.MutableRefObject<boolean> }> = ({
  config,
  enabledRef,
}) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const { geometry, material } = useMemo(() => {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    const offsets = new Float32Array(config.count * 3);
    const rands = new Float32Array(config.count);
    for (let i = 0; i < config.count; i++) {
      offsets[i * 3] = Math.random();
      offsets[i * 3 + 1] = Math.random();
      offsets[i * 3 + 2] = Math.random();
      rands[i] = Math.random();
    }
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rands, 1));
    geo.instanceCount = config.count;
    const { boxes, heights } = roofBoxes();
    const mat = new THREE.ShaderMaterial({
      vertexShader: PRECIP_VERTEX,
      fragmentShader: PRECIP_FRAGMENT,
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uDensity: { value: 0 },
          uCam: { value: new THREE.Vector3() },
          uBox: { value: new THREE.Vector3(...config.box) },
          uSpeed: { value: config.speed },
          uWind: { value: new THREE.Vector2(config.snow ? 0.4 : 1.2, config.snow ? 0.2 : 0.5) },
          uSnow: { value: config.snow ? 1 : 0 },
          uSize: { value: new THREE.Vector2(...config.size) },
          uGroundY: { value: -HALL_ELEVATION },
          uRoofs: { value: boxes },
          uRoofH: { value: heights },
          uHouse: { value: new THREE.Vector4() },
          uHouseSize: { value: new THREE.Vector4() },
          uHalls: { value: Array.from({ length: MAX_HALLS }, () => new THREE.Vector4()) },
          uHallSizes: { value: Array.from({ length: MAX_HALLS }, () => new THREE.Vector4(0, 0, -100, 0)) },
          uColor: { value: new THREE.Color() },
          uOpacity: { value: config.opacity },
        },
      ]),
    });
    return { geometry: geo, material: mat };
  }, [config]);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  useFrame(({ camera, clock }) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const want = config.snow ? 'snow' : 'rain';
    const density = ENV.precipKind === want ? ENV.precip : 0;
    const amount = effectsAmount();
    mesh.visible = enabledRef.current && !isPlanDay() && density > 0.01 && amount > 0;
    // Nothing falls in a car park below the ground
    if (mesh.visible && cellarAt(camera.position.x, camera.position.z, camera.position.y + HALL_ELEVATION) < 0) mesh.visible = false;
    if (!mesh.visible) return;
    geometry.instanceCount = Math.ceil(config.count * amount);
    const u = material.uniforms;
    u.uTime.value = clock.elapsedTime;
    u.uDensity.value = density;
    u.uCam.value.set(camera.position.x - renderOrigin.x, camera.position.y, camera.position.z - renderOrigin.z);
    u.uGroundY.value = isInHills(camera.position.x, camera.position.z) ? (playerLevel.y || 0) - 30 : -HALL_ELEVATION;
    const s = policeStationNear(camera.position.x, camera.position.z);
    if (s) {
      const m = policeHouse(s);
      u.uHouse.value.set(m.x - renderOrigin.x, m.z - renderOrigin.z, Math.cos(s.rotY), Math.sin(s.rotY));
      u.uHouseSize.value.set(m.width / 2, m.length / 2, s.y - HALL_ELEVATION + HOUSE.height + 0.3, 0);
    } else if (isNearHalina(camera.position.x, camera.position.z)) {
      u.uHouse.value.set(HALINA_CENTRE.x - renderOrigin.x, HALINA_CENTRE.z - renderOrigin.z, Math.cos(HALINA_PLACE.rotY), Math.sin(HALINA_PLACE.rotY));
      u.uHouseSize.value.set(HALINA.LENGTH / 2, HALINA.WIDTH / 2, HALINA_PLACE.y - HALL_ELEVATION + HALINA.HEIGHT + 0.3, 0);
    } else u.uHouseSize.value.set(0, 0, -100, 0);
    placeHallRoofs(camera.position.x, camera.position.z, u.uHalls.value, u.uHallSizes.value);
    // Tint with the ambient light level (and lightning)
    const lvl = Math.min(1, ENV.palette.hemiIntensity * 1.1 + 0.08 + ENV.flash * 0.8);
    if (config.snow) u.uColor.value.setRGB(0.95 * lvl, 0.96 * lvl, 1.0 * lvl);
    else u.uColor.value.setRGB(0.72 * lvl, 0.78 * lvl, 0.86 * lvl);
  });

  return <mesh ref={meshRef} geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />;
};

export const WeatherEffects: React.FC<{ cameraMode: CameraMode }> = React.memo(({ cameraMode }) => {
  useWeatherMaterialUpdater();
  const enabledRef = useRef(true);
  enabledRef.current = cameraMode !== '2d';
  return (
    <>
      <Precipitation config={RAIN} enabledRef={enabledRef} />
      <Precipitation config={SNOW} enabledRef={enabledRef} />
    </>
  );
});
