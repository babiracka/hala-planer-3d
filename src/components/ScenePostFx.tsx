import React, { useCallback, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { HALL } from '../types';
import { ACTIVE_ANTIALIAS, MSAA_SAMPLES, PHONE, useGraphics } from '../utils/graphicsSettings';
import { GRADING } from '../utils/palette';
import { TRACED_PICTURE } from '../utils/ssrPass';
import { createVignettePass } from '../utils/vignettePass';
import { VolumeFogPass } from '../utils/volumeFog';
import { isSceneWarm } from './SceneWarmup';

/**
 * Post-processing of the plain 3D mode: HDR bloom on the lamps, tone mapping and the vignette, the
 * same look as Ray Tracing without its traced passes. Photos go through it as well (TRACED_PICTURE).
 */
const PlainPostProcessing: React.FC = () => {
  const { gl, scene, camera, size } = useThree();
  const dpr = useThree((s) => s.viewport.dpr);

  const { fog, effects } = useGraphics();
  // Ten passes of its own: a phone set to few effects goes without
  const glow = !PHONE || effects === 'full';

  const { composer, fogPass, bloomPass, vignettePass, renderTarget } = useMemo(() => {
    const pixelRatio = gl.getPixelRatio();
    const width = Math.max(1, Math.floor(size.width * pixelRatio));
    const height = Math.max(1, Math.floor(size.height * pixelRatio));
    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: ACTIVE_ANTIALIAS === 'on' ? MSAA_SAMPLES : 0,
    });
    const comp = new EffectComposer(gl, rt);
    // Read by the fog. Each buffer needs one of its own: a cloned texture shares its memory on the GPU, and without
    // antialiasing the fog would read the depth it is attached to (black picture)
    if (fog !== 'off') for (const t of [comp.renderTarget1, comp.renderTarget2]) t.depthTexture = new THREE.DepthTexture(width, height, THREE.UnsignedIntType);
    comp.setPixelRatio(1);
    comp.setSize(width, height);
    comp.addPass(new RenderPass(scene, camera));
    const volume = fog === 'off' ? null : new VolumeFogPass(camera as THREE.PerspectiveCamera, fog);
    if (volume) comp.addPass(volume);

    const bloom = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      GRADING.bloom.strength,
      GRADING.bloom.radius,
      GRADING.bloom.threshold
    );
    bloom.enabled = glow;
    comp.addPass(bloom);
    comp.addPass(new OutputPass());
    const vignette = createVignettePass();
    comp.addPass(vignette);
    return { composer: comp, fogPass: volume, bloomPass: bloom, vignettePass: vignette, renderTarget: rt };
  }, [gl, scene, camera, fog, glow]);

  const resize = useCallback((pixelRatio: number) => {
    const width = Math.max(1, Math.floor(size.width * pixelRatio));
    const height = Math.max(1, Math.floor(size.height * pixelRatio));
    composer.setSize(width, height);
    // The glow is soft: its own buffers run at half the resolution, a quarter of the pixels
    bloomPass.setSize(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
  }, [composer, bloomPass, size.width, size.height]);

  // `dpr`: Scene.tsx sets it a moment after the mode was switched on
  useEffect(() => resize(gl.getPixelRatio()), [resize, gl, dpr]);

  useEffect(() => () => {
    fogPass?.dispose();
    bloomPass.dispose();
    vignettePass.dispose();
    composer.dispose();
    renderTarget.dispose();
  }, [composer, fogPass, bloomPass, vignettePass, renderTarget]);

  const draw = useCallback(() => {
    const { x, z } = camera.position;
    // Under the lamps of the hall the white ceiling is bright too: only the tubes themselves glow
    const inHall = x > 0 && x < HALL.LENGTH && z > 0 && z < HALL.WIDTH;
    bloomPass.threshold = inHall ? GRADING.bloom.hallThreshold : GRADING.bloom.threshold;
    fogPass?.update(composer.readBuffer.depthTexture);
    composer.render();
  }, [camera, composer, fogPass, bloomPass]);

  // Photos are taken at a resolution of their own
  useEffect(() => {
    TRACED_PICTURE.draw = (pixelRatio) => {
      resize(pixelRatio);
      draw();
    };
    return () => { TRACED_PICTURE.draw = null; };
  }, [resize, draw]);

  // Priority 1: takes the frame over from R3F's own render, like the Ray Tracing pipeline.
  // During the warmup nothing is drawn at all: shaders compile in parallel first (SceneWarmup.tsx)
  useFrame(() => {
    if (isSceneWarm()) draw();
  }, 1);

  return null;
};

/** Mounted in every 3D view that is not drawn by the Ray Tracing pipeline or the 2D planner */
export const ScenePostFx: React.FC<{ enabled: boolean }> = React.memo(({ enabled }) => (
  enabled ? <PlainPostProcessing /> : null
));
