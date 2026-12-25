import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import '../utils/skyMaterialPatch';
import { ENV } from '../utils/envState';
import { IBL_HOLDER } from '../utils/lighting';
import { SKY_UNIFORMS } from '../utils/skyUniforms';
import { SKY_TIERS, SkyTier, hasFloatTargets } from '../utils/skyQuality';
import { useContextEpoch } from '../utils/useContextEpoch';
import { SKY_FRAGMENT, SKY_VERTEX } from '../utils/skyShaders';
import { luminance } from '../utils/atmosphere';

interface SceneEnvironmentProps {
  rayTracing: boolean;
  tier: SkyTier;
}

const RT_ENV_INTENSITY = 0.3;

/** Reflections of the previous capture rig, still bound until the next one delivers */
let retired: THREE.WebGLRenderTarget | null = null;

/**
 * Promotes the sky IBL to the whole scene only in Ray Tracing mode.
 * In the default mode scene.environment stays null and only materials that pin
 * IBL_HOLDER.environment themselves (car paint, glass, trim) pay for reflections.
 */
const GlobalIblBinder: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const scene = useThree((s) => s.scene);
  useFrame(() => {
    const target = enabled ? IBL_HOLDER.environment : null;
    if (scene.environment !== target) {
      scene.environment = target;
      scene.environmentIntensity = RT_ENV_INTENSITY;
    }
  });
  return null;
};

/** Everything that changes the reflections noticeably */
interface CaptureKey {
  light: number;
  x: number;
  y: number;
  z: number;
  coverage: number;
  overcast: number;
}

/**
 * Image-based light captured from the live sky (no sun disc: the key light provides that highlight).
 *
 * One cube face per frame, then one frame for the PMREM blur chain, and only after the sun, the weather
 * or the clouds changed noticeably. Each capture is blended half-and-half over the previous one, so
 * reflections glide instead of stepping. The PMREM texture object never changes: materials bind it once.
 * Inside the hall the shader patch (skyMaterialPatch.ts) swaps in a neutral studio.
 */
const SkyReflection: React.FC<{ size: number; interval: number }> = ({ size, interval }) => {
  const gl = useThree((s) => s.gl);
  const rig = useMemo(() => {
    const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false, depthBuffer: false });
    const camera = new THREE.CubeCamera(0.1, 200, cube);
    camera.coordinateSystem = gl.coordinateSystem;
    camera.updateCoordinateSystem();
    camera.updateMatrixWorld(true);
    const uniforms = { ...SKY_UNIFORMS, uBlend: { value: 1 } };
    const material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      defines: { CAPTURE: '' },
      uniforms,
      side: THREE.BackSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const geometry = new THREE.SphereGeometry(100, 24, 12);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    return { cube, camera, uniforms, material, geometry, scene, pmrem: new THREE.PMREMGenerator(gl) };
  }, [gl, size]);

  const state = useRef({ step: -1, wait: 0, settle: 0, since: 0, target: null as THREE.WebGLRenderTarget | null, key: null as CaptureKey | null });

  useEffect(() => {
    const s = state.current;
    s.step = -1;
    s.key = null;
    return () => {
      // A quality change keeps the old reflections until the new rig's first capture replaces them:
      // without an env map every car material would recompile twice
      if (retired && retired !== s.target) retired.dispose();
      retired = s.target ?? retired;
      s.target = null;
      rig.cube.dispose();
      rig.material.dispose();
      rig.geometry.dispose();
      rig.pmrem.dispose();
    };
  }, [rig]);

  useFrame((_, dt) => {
    const s = state.current;
    s.wait -= dt;
    s.since += dt;

    if (s.step < 0) {
      if (s.wait > 0) return;
      const p = ENV.palette;
      const k = s.key;
      const d = ENV.keyDir;
      const light = luminance(p.fillUp) + luminance(p.cloudKey) * 0.1;
      const changed =
        !k ||
        Math.abs(light - k.light) > 0.04 * Math.max(k.light, 0.04) ||
        d[0] * k.x + d[1] * k.y + d[2] * k.z < 0.9995 || // ~1.8 deg
        Math.abs(ENV.air.coverage - k.coverage) > 0.03 ||
        Math.abs(ENV.air.cloudCover - k.overcast) > 0.03 ||
        s.since > 20; // drifting clouds
      if (changed) s.settle = 4; // a few half-blends to converge on the new sky
      if (s.settle <= 0) return;
      s.settle -= 1;
      s.since = 0;
      s.key = { light, x: d[0], y: d[1], z: d[2], coverage: ENV.air.coverage, overcast: ENV.air.cloudCover };
      rig.uniforms.uBlend.value = s.target ? 0.5 : 1;
      s.step = 0;
    }

    const prevTarget = gl.getRenderTarget();
    const prevAutoClear = gl.autoClear;
    if (s.step < 6) {
      // Same scene, one face: cheap enough to go unnoticed
      gl.autoClear = false;
      gl.setRenderTarget(rig.cube, s.step);
      gl.render(rig.scene, rig.camera.children[s.step] as THREE.PerspectiveCamera);
      s.step += 1;
    } else {
      s.target = rig.pmrem.fromCubemap(rig.cube.texture, s.target);
      IBL_HOLDER.environment = s.target.texture;
      if (retired) {
        retired.dispose();
        retired = null;
      }
      s.step = -1;
      s.wait = interval;
    }
    gl.setRenderTarget(prevTarget);
    gl.autoClear = prevAutoClear;
  });

  return null;
};

export const SceneEnvironment: React.FC<SceneEnvironmentProps> = React.memo(({ rayTracing, tier }) => {
  const gl = useThree((s) => s.gl);
  // The cube and the PMREM are HalfFloat targets: without a float/half-float colour-buffer extension
  // they fail with framebuffer errors, so keep direct light only.
  const canBake = useMemo(() => hasFloatTargets(gl), [gl]);
  const contextEpoch = useContextEpoch(gl);
  // The size is compiled into every material with reflections: it stays when the sky changes its tier, or
  // all the cars' shaders would be built anew in the middle of the game
  const [iblSize] = useState(SKY_TIERS[tier].iblSize);
  if (!canBake) return null;
  const { iblInterval } = SKY_TIERS[tier];
  return (
    <>
      <SkyReflection key={contextEpoch} size={iblSize} interval={iblInterval} />
      <GlobalIblBinder enabled={rayTracing} />
    </>
  );
});
