import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { CameraMode } from '../types';
import { ENV, rtSkyVisible, tickEnvironment } from '../utils/envState';
import { IBL_HOLDER } from '../utils/lighting';
import { markReflectorDirty } from '../utils/renderControl';
import { WEATHER_PRESETS } from '../utils/weather';
import type { Rgb } from '../utils/dayCycle';

/**
 * Time-of-day + weather driven scene lighting (everything except the key light, which stays in
 * Scene's SunLight, and the hall lamps):
 * - ticks the environment store once per frame,
 * - background colour, fog, hemisphere & ambient fill set through refs (uniform writes only),
 * - a gradient sky dome with sun glow, moon, procedural stars and clouds (one draw call),
 * - scales car IBL reflections down at night (the IBL is baked once, see SceneEnvironment),
 * - marks the cached floor reflection dirty when the light changes noticeably.
 */

const RT_ENV_INTENSITY = 0.3;

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // Pin to the far plane: everything else draws over the dome
  gl_Position = p.xyww;
}
`;

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uMoonDir;
uniform vec3 uCloudColor;
uniform float uSunVis;
uniform float uMoonVis;
uniform float uStars;
uniform float uCloud;
uniform float uTime;
uniform float uFlash;
varying vec3 vDir;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.5));
  // Below the horizon: fade into the fog / ground colour
  col = mix(col, uGround, smoothstep(0.0, -0.06, h));

  // Sun halo + disc
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 6.0) * 0.18 + pow(sd, 48.0) * 0.35) * uSunVis;
  col += uSunColor * smoothstep(0.99935, 0.9997, sd) * 3.0 * uSunVis * (1.0 - uCloud * 0.95);

  // Stars: one random point per cell of a direction grid, faded near the horizon
  if (uStars > 0.002 && h > 0.0) {
    vec3 p = d * 170.0;
    vec3 cell = floor(p);
    float r = hash13(cell);
    if (r > 0.982) {
      vec3 f = fract(p) - 0.5;
      float s = smoothstep(0.16, 0.0, length(f));
      col += vec3(0.9, 0.93, 1.0) * s * uStars * (r - 0.982) * 55.0 * smoothstep(0.02, 0.2, h);
    }
  }

  // Moon disc + soft halo
  float md = dot(d, uMoonDir);
  col += vec3(0.86, 0.9, 1.0) * smoothstep(0.99955, 0.99975, md) * 1.6 * uMoonVis * (1.0 - uCloud * 0.9);
  col += vec3(0.25, 0.3, 0.45) * pow(max(md, 0.0), 220.0) * 0.6 * uMoonVis;

  // Clouds projected on a flat layer
  if (uCloud > 0.01 && h > 0.0) {
    vec2 uv = d.xz / (h + 0.15) * 1.3 + vec2(uTime * 0.006, uTime * 0.002);
    float n = fbm(uv);
    float cov = smoothstep(1.05 - uCloud, 1.35 - uCloud * 0.85, n);
    float shade = 0.82 + 0.18 * smoothstep(0.3, 0.8, n);
    col = mix(col, uCloudColor * shade, cov * smoothstep(0.0, 0.12, h) * 0.92);
  }

  col += uFlash * vec3(0.55, 0.6, 0.75);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

const tmpColor = new THREE.Color();
function setLinear(target: THREE.Color, rgb: Rgb, mul = 1): THREE.Color {
  // Palette colours are sRGB; three's working space is linear
  return target.setRGB(rgb[0] * mul, rgb[1] * mul, rgb[2] * mul, THREE.SRGBColorSpace);
}

const SkyDome: React.FC<{ visibleRef: React.MutableRefObject<boolean> }> = ({ visibleRef }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uZenith: { value: new THREE.Color() },
          uHorizon: { value: new THREE.Color() },
          uGround: { value: new THREE.Color() },
          uSunDir: { value: new THREE.Vector3(0, 1, 0) },
          uSunColor: { value: new THREE.Color() },
          uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
          uCloudColor: { value: new THREE.Color() },
          uSunVis: { value: 1 },
          uMoonVis: { value: 0 },
          uStars: { value: 0 },
          uCloud: { value: 0 },
          uTime: { value: 0 },
          uFlash: { value: 0 },
        },
      }),
    []
  );
  useEffect(() => () => material.dispose(), [material]);

  const lastVersion = useRef(-1);
  useFrame(({ camera, clock }) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.visible = visibleRef.current;
    if (!mesh.visible) return;
    mesh.position.copy(camera.position);
    const u = material.uniforms;
    u.uTime.value = clock.elapsedTime;
    u.uFlash.value = ENV.flash * 0.6;
    if (lastVersion.current === ENV.paletteVersion) return;
    lastVersion.current = ENV.paletteVersion;
    const p = ENV.palette;
    const preset = WEATHER_PRESETS[ENV.weather];
    setLinear(u.uZenith.value, p.skyZenith);
    setLinear(u.uHorizon.value, p.skyHorizon);
    setLinear(u.uGround.value, p.fogColor);
    setLinear(u.uSunColor.value, p.sunGlow);
    u.uSunDir.value.set(...ENV.sunDir);
    u.uMoonDir.value.set(...ENV.moonDir);
    u.uSunVis.value = THREE.MathUtils.smoothstep(ENV.sunAltDeg, -3, 1);
    u.uMoonVis.value = THREE.MathUtils.smoothstep(ENV.moonDir[1], -0.02, 0.06) * (1 - p.daylight * 0.85);
    u.uStars.value = p.stars;
    u.uCloud.value = preset.cloudCover;
    // Clouds: lit grey by day (tinted at sunset), dark slate at night
    const lit = 0.25 + 0.75 * p.daylight;
    const cc: Rgb = [
      THREE.MathUtils.lerp(0.13, 0.92, lit) * (1 - preset.cloudCover * 0.25),
      THREE.MathUtils.lerp(0.14, 0.93, lit) * (1 - preset.cloudCover * 0.25),
      THREE.MathUtils.lerp(0.18, 0.95, lit) * (1 - preset.cloudCover * 0.22),
    ];
    // Warm the cloud undersides when the sun is low
    const warm = THREE.MathUtils.smoothstep(ENV.sunAltDeg, -4, 2) * (1 - THREE.MathUtils.smoothstep(ENV.sunAltDeg, 6, 18));
    cc[0] += warm * 0.25;
    cc[1] += warm * 0.08;
    setLinear(u.uCloudColor.value, cc);
  });

  return (
    <mesh ref={meshRef} material={material} frustumCulled={false} renderOrder={-1000}>
      <sphereGeometry args={[100, 32, 16]} />
    </mesh>
  );
};

/**
 * Scales envMapIntensity of materials that pin the baked studio IBL (car paint, glass, trim) by
 * the palette's IBL factor, so cars do not glow at night. Scene traversal every ~2 s only.
 */
function useIblScaler(rayTracing: boolean) {
  const scene = useThree((s) => s.scene);
  const accum = useRef(10);
  const lastFactor = useRef(1);
  useFrame((_, dt) => {
    accum.current += dt;
    if (accum.current < 2) return;
    accum.current = 0;
    const factor = Math.round(ENV.palette.iblFactor * 50) / 50;
    const env = IBL_HOLDER.environment;
    if (rayTracing && scene.environment) scene.environmentIntensity = RT_ENV_INTENSITY * factor;
    if (!env) return;
    const changed = factor !== lastFactor.current;
    lastFactor.current = factor;
    // New cars may have appeared: always walk, but only write when something differs
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        if (!std || std.envMap !== env) continue;
        const ud = std.userData as { iblBase?: number; iblApplied?: number };
        if (ud.iblBase === undefined || (ud.iblApplied !== undefined && std.envMapIntensity !== ud.iblApplied)) {
          // First sight, or the owner rewrote the intensity: take it as the new base
          ud.iblBase = std.envMapIntensity;
        }
        const next = ud.iblBase * factor;
        if (changed || std.envMapIntensity !== next) {
          std.envMapIntensity = next;
          ud.iblApplied = next;
        }
      }
    });
  });
}

interface EnvironmentLightsProps {
  rayTracing: boolean;
  cameraMode: CameraMode;
}

export const EnvironmentLights: React.FC<EnvironmentLightsProps> = React.memo(({ rayTracing, cameraMode }) => {
  const scene = useThree((s) => s.scene);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const ambientRef = useRef<THREE.AmbientLight>(null);
  const fog = useMemo(() => new THREE.Fog('#cfe0f0', 150, 480), []);
  const background = useMemo(() => new THREE.Color('#c8dcf0'), []);
  const skyVisibleRef = useRef(true);
  const show2D = cameraMode === '2d';

  useEffect(() => {
    scene.background = background;
    return () => {
      if (scene.background === background) scene.background = null;
    };
  }, [scene, background]);

  useEffect(() => {
    scene.fog = show2D ? null : fog;
    return () => {
      if (scene.fog === fog) scene.fog = null;
    };
  }, [scene, fog, show2D]);

  useIblScaler(rayTracing);

  // DEV: repeatable camera poses for screenshots: __envCam([x,y,z], [tx,ty,tz])
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as unknown as Record<string, unknown>;
    w.__envCam = (pos: [number, number, number], target: [number, number, number]) => {
      camera.position.set(...pos);
      if (controls) {
        controls.target.set(...target);
        controls.update();
      } else {
        camera.lookAt(...target);
      }
    };
    return () => {
      delete w.__envCam;
    };
  }, [camera, controls]);

  const lastVersion = useRef(-1);
  const lastFlash = useRef(0);
  const marked = useRef({ t: 0, hemi: -1, key: -1, fog: -1 });

  useFrame((_, dt) => {
    tickEnvironment(dt);
    skyVisibleRef.current = !show2D && !rtSkyVisible(rayTracing);

    const hemi = hemiRef.current;
    const ambient = ambientRef.current;
    const p = ENV.palette;
    const flash = ENV.flash;
    const fillMul = rayTracing ? 0.43 : 1;

    if (lastVersion.current !== ENV.paletteVersion || flash !== lastFlash.current) {
      lastVersion.current = ENV.paletteVersion;
      lastFlash.current = flash;
      if (hemi) {
        setLinear(hemi.color, p.hemiSky);
        setLinear(hemi.groundColor, p.hemiGround);
        hemi.intensity = p.hemiIntensity * fillMul + flash * 2.2;
      }
      if (ambient) {
        setLinear(ambient.color, p.ambientColor);
        ambient.intensity = p.ambientIntensity * (rayTracing ? 0.5 : 1) + flash * 0.6;
      }
      setLinear(fog.color, p.fogColor);
      fog.near = p.fogNear;
      fog.far = p.fogFar;
      // 2D plan view: flat sky colour (no dome); otherwise the horizon tone behind the dome
      setLinear(background, show2D ? p.skyHorizon : p.fogColor);
      if (flash > 0) background.lerp(tmpColor.setRGB(0.6, 0.65, 0.8), flash * 0.4);
    }

    // Cached floor reflection: refresh after noticeable light changes (max once per second)
    const m = marked.current;
    m.t += dt;
    if (m.t >= 1) {
      const key = ENV.palette.keyIntensity;
      if (
        Math.abs(p.hemiIntensity - m.hemi) > 0.02 ||
        Math.abs(key - m.key) > 0.04 ||
        Math.abs(p.fogFar - m.fog) > 5
      ) {
        m.hemi = p.hemiIntensity;
        m.key = key;
        m.fog = p.fogFar;
        m.t = 0;
        markReflectorDirty();
      }
    }
  });

  return (
    <>
      <SkyDome visibleRef={skyVisibleRef} />
      <hemisphereLight ref={hemiRef} args={['#eef5ff', '#7d8794', 0.75]} />
      <ambientLight ref={ambientRef} intensity={0.16} color="#f5f8fc" />
    </>
  );
});
