import { applyFog } from '../city/mountainView';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { RT_PARAMS } from '../utils/skyMaterialPatch';
import { cellarAt } from '../city/landmarks/cellarParks';
import { CameraMode } from '../types';
import { ENV, tickEnvironment } from '../utils/envState';
import { volumeFogAmount } from '../utils/volumeFog';
import { CAMERA_FAR, CAMERA_FAR_SHORT, fogEnd, useGraphics } from '../utils/graphicsSettings';
import { HALL_ELEVATION } from '../utils/geometry';
import { markReflectorDirty } from '../utils/renderControl';
import { sampleSky, type Rgb } from '../utils/atmosphere';
import { NIGHT_HORIZON_GAIN, neutralToneMap } from '../utils/dayCycle';
import { SKY_UNIFORMS } from '../utils/skyUniforms';
import { currentSky, pickSkyTier, type SkyTier } from '../utils/skyQuality';
import { SkyDome } from './SkyDome';
import { SceneEnvironment } from './SceneEnvironment';

/**
 * Time-of-day + weather driven scene lighting (everything except the key light, which stays in
 * Scene's SunLight, and the hall lamps):
 * - ticks the environment store once per frame,
 * - fog and background in the colour of the horizon the camera looks at,
 * - ambient light as a light probe (2nd order spherical harmonics) projected from the current sky and
 *   the light bouncing off the ground,
 * - the sky dome with clouds, sun, Moon and stars (SkyDome) and reflections captured from it
 *   (SceneEnvironment),
 * - marks the cached floor reflection dirty when the light changes noticeably.
 */

/** Directions spread evenly over the sphere (Fibonacci) with their SH basis values */
const SH_SAMPLES = 48;
const shDirs: Array<{ el: number; az: number; y: number; basis: number[] }> = [];
{
  const v = new THREE.Vector3();
  for (let i = 0; i < SH_SAMPLES; i++) {
    const y = 1 - (2 * (i + 0.5)) / SH_SAMPLES;
    const r = Math.sqrt(1 - y * y);
    const a = i * Math.PI * (3 - Math.sqrt(5));
    v.set(r * Math.cos(a), y, r * Math.sin(a));
    const basis = new Array<number>(9).fill(0);
    THREE.SphericalHarmonics3.getBasisAt(v, basis as unknown as number[]);
    shDirs.push({ el: Math.asin(y), az: Math.atan2(v.z, v.x), y, basis });
  }
}

const _rgb: Rgb = [0, 0, 0];

/**
 * Projects the sky + ground bounce into the probe. The shape and the hue contrast (warm side towards
 * a low sun) come from the scattering table, the overall level from the palette.
 */
function projectProbe(sh: THREE.SphericalHarmonics3): void {
  const p = ENV.palette;
  const sunAz = Math.atan2(ENV.sunDir[2], ENV.sunDir[0]);
  const c = sh.coefficients;
  for (const v of c) v.set(0, 0, 0);
  // Mean radiance that gives the wanted irradiance on an upward surface
  const irr = ENV.sky.table.irradiance;
  const directional = 0.6 * (1 - ENV.air.cloudCover) * Math.min(1, ENV.palette.daylight * 3);
  const w = (4 * Math.PI) / SH_SAMPLES;
  for (const s of shDirs) {
    for (let k = 0; k < 3; k++) _rgb[k] = 0;
    const r: Rgb = [0, 0, 0];
    if (s.y > 0) {
      sampleSky(ENV.sky.table, s.el, s.az - sunAz, _rgb);
      for (let k = 0; k < 3; k++) {
        const relative = Math.min(2.5, (_rgb[k] * Math.PI) / Math.max(1e-6, irr[k]));
        r[k] = (p.fillUp[k] / Math.PI) * (1 + (relative - 1) * directional);
      }
    } else {
      for (let k = 0; k < 3; k++) r[k] = p.fillDown[k] / Math.PI;
    }
    for (let j = 0; j < 9; j++) {
      const b = s.basis[j] * w;
      c[j].x += r[0] * b;
      c[j].y += r[1] * b;
      c[j].z += r[2] * b;
    }
  }
}

const _dir = new THREE.Vector3();
/** Horizon colour in the camera's direction, mixed with the all-round mean and the weather haze */
function horizonAhead(camera: THREE.Camera, out: Rgb): Rgb {
  const p = ENV.palette;
  camera.getWorldDirection(_dir);
  const az = Math.atan2(_dir.z, _dir.x) - Math.atan2(ENV.sunDir[2], ENV.sunDir[0]);
  sampleSky(ENV.sky.table, 0.03, az, out);
  const clear = 0.7 * (1 - p.fogGrey);
  for (let k = 0; k < 3; k++) {
    out[k] = p.fogColor[k] + (out[k] + p.nightSky[k] * NIGHT_HORIZON_GAIN - p.fogColor[k]) * clear;
  }
  return out;
}

interface EnvironmentLightsProps {
  rayTracing: boolean;
  cameraMode: CameraMode;
}

export const EnvironmentLights: React.FC<EnvironmentLightsProps> = React.memo(({ rayTracing, cameraMode }) => {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const probe = useMemo(() => new THREE.LightProbe(), []);
  const baseL0 = useMemo(() => new THREE.Vector3(), []);
  const [tier, setTier] = useState<SkyTier>(() => pickSkyTier(gl));
  const onTier = useCallback((t: SkyTier) => setTier(t), []);
  currentSky.tier = tier;
  const fog = useMemo(() => new THREE.Fog('#cfe0f0', 150, 480), []);
  const background = useMemo(() => new THREE.Color('#c8dcf0'), []);
  const show2D = cameraMode === '2d';
  const shortView = useGraphics().view === 'short' && cameraMode === 'walkthrough';
  // What the fog hides is not drawn at all
  useEffect(() => {
    const persp = camera as THREE.PerspectiveCamera;
    persp.far = shortView ? CAMERA_FAR_SHORT : CAMERA_FAR;
    persp.updateProjectionMatrix();
  }, [camera, shortView]);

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

  // DEV: repeatable camera poses for screenshots: __envCam([x,y,z], [tx,ty,tz])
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
  const marked = useRef({ t: 0, hemi: -1, key: -1, fog: -1 });

  useFrame(({ camera: cam }, dt) => {
    tickEnvironment(dt, cam.position.x, cam.position.z);
    const p = ENV.palette;
    const flash = ENV.flash;

    if (lastVersion.current !== ENV.paletteVersion) {
      lastVersion.current = ENV.paletteVersion;
      projectProbe(probe.sh);
      baseL0.copy(probe.sh.coefficients[0]);
    }
    const fogFar = fogEnd(p.fogFar, shortView);
    // The banks of volumeFog.ts stand in for the near part of the plain fog
    const fogNear = THREE.MathUtils.lerp(p.fogNear * (fogFar / p.fogFar), fogFar * 0.4, show2D ? 0 : volumeFogAmount());
    applyFog(fog, Math.max(fogNear, p.fogNear * (fogFar / p.fogFar)), fogFar, cam.position.x, cam.position.z, dt, shortView);
    const traced = rayTracing && !show2D;
    RT_PARAMS[0] = traced ? 1 : 0;
    RT_PARAMS[1] = traced && !(cellarAt(cam.position.x, cam.position.z, cam.position.y + HALL_ELEVATION) < 0) ? ENV.wetness * (1 - ENV.snow) : 0;
    // RT adds the sky reflections on top of standard materials, so these need less flat fill. The city has none
    RT_PARAMS[2] = rayTracing ? 0.48 : 1;
    // Lightning: an even, bluish burst on top of the sky light
    probe.sh.coefficients[0].copy(baseL0);
    if (flash > 0) probe.sh.coefficients[0].add(_dir.set(0.8, 0.9, 1.15).multiplyScalar(flash * 1.5));

    const h = horizonAhead(cam, _rgb);
    if (flash > 0) {
      h[0] += flash * 0.09;
      h[1] += flash * 0.1;
      h[2] += flash * 0.13;
    }
    SKY_UNIFORMS.uFogColor.value.set(h[0], h[1], h[2]);
    // three.js mixes fog in AFTER tone mapping when drawing to the screen, as the flat views of the planner do. Everywhere
    // else the whole picture is tone mapped at the end. Match the dome in both cases.
    const f = show2D || (cam as THREE.OrthographicCamera).isOrthographicCamera ? neutralToneMap(h) : h;
    fog.color.setRGB(f[0], f[1], f[2]);
    background.setRGB(h[0], h[1], h[2]);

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
      <SkyDome cameraMode={cameraMode} rayTracing={rayTracing} onTier={onTier} />
      <primitive object={probe} />
      <SceneEnvironment rayTracing={rayTracing} tier={tier} />
    </>
  );
});
