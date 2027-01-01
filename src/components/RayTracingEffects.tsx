import React, { useCallback, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CameraMode, HALL } from '../types';
import { TRACING, useGraphics } from '../utils/graphicsSettings';
import { GRADING } from '../utils/palette';
import { renderOrigin } from '../utils/renderOrigin';
import { RtAround } from '../utils/rtAround';
import { SsrPass, TRACED_PICTURE } from '../utils/ssrPass';
import { createVignettePass } from '../utils/vignettePass';
import { VolumeFogPass } from '../utils/volumeFog';

interface RayTracingEffectsProps {
  enabled: boolean;
  cameraMode: CameraMode;
  /** The car the player sits in, at the wheel or not */
  insideCarId: string | null;
  carGroupRefs: React.MutableRefObject<Record<string, THREE.Group | null>>;
}

/**
 * Post-processing of the Ray Tracing mode. How much it may cost is set with a slider (TRACING in graphicsSettings.ts); at the top looks come first.
 * - The surroundings of the player in a cube, for everything smooth (utils/rtAround.ts)
 * - Reflections, bounced light and sun shafts traced through the depth of the picture (utils/ssrPass.ts)
 * - Resolves WebGL2 MSAA depth directly into the composer's DepthTexture so GTAOPass
 *   reconstructs view-space normals from depth WITHOUT a second full-scene geometry pass!
 * - GTAO and bloom
 * - Renderer tone mapping (PBR Neutral) applied via OutputPass
 */
const PostProcessingPipeline: React.FC<Pick<RayTracingEffectsProps, 'cameraMode' | 'insideCarId' | 'carGroupRefs'>> = ({ cameraMode, insideCarId, carGroupRefs }) => {
  const { gl, scene, camera, size } = useThree();
  const controls = useThree((s) => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  const dpr = useThree((s) => s.viewport.dpr);
  const { resolution, tracing, fog } = useGraphics();
  // The slider makes a new pipeline (its `key` below)
  const level = TRACING[tracing];

  const { composer, fogPass, ssrPass, gtaoPass, bloomPass, vignettePass, renderTarget, depthTex1, depthTex2 } = useMemo(() => {
    const pixelRatio = gl.getPixelRatio();
    const width = Math.max(1, Math.floor(size.width * pixelRatio));
    const height = Math.max(1, Math.floor(size.height * pixelRatio));
    const aoW = Math.max(1, Math.floor(width * level.aoScale));
    const aoH = Math.max(1, Math.floor(height * level.aoScale));

    const makeDepthTex = () => {
      const dt = new THREE.DepthTexture(width, height);
      dt.format = THREE.DepthFormat;
      dt.type = THREE.UnsignedIntType;
      return dt;
    };

    const dt1 = makeDepthTex();
    const dt2 = makeDepthTex();

    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      depthTexture: dt1,
      resolveDepthBuffer: true,
      samples: level.samples,
    });

    const comp = new EffectComposer(gl, rt);
    // Give ping-pong renderTarget2 its own independent depthTexture so FBO attachments never collide
    comp.renderTarget2.depthTexture = dt2;
    comp.setPixelRatio(1);
    comp.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    comp.addPass(renderPass);

    // Reflections, before anything else touches the alpha that carries them
    const ssr = new SsrPass(camera as THREE.PerspectiveCamera, level);
    comp.addPass(ssr);

    // Zero-extra-geometry-pass GTAO: feeds resolved main-pass DepthTexture directly to GTAO
    const gtao = new GTAOPass(scene, camera, aoW, aoH);
    const shrinkNormalRT = (pass: GTAOPass) => {
      (pass as unknown as { normalRenderTarget?: THREE.WebGLRenderTarget }).normalRenderTarget?.setSize(1, 1);
    };
    gtao.setGBuffer(dt1, undefined);
    shrinkNormalRT(gtao); // Unused when _renderGBuffer = false
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.75;
    gtao.updateGtaoMaterial({
      radius: 0.46,
      distanceExponent: 1.85,
      thickness: 0.88,
      scale: 1.0,
      samples: level.aoSamples,
      distanceFallOff: 1.0,
    });
    gtao.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      radiusExponent: 2,
      rings: 2,
      samples: level.aoSamples,
    });
    comp.addPass(gtao);

    // After two passes the picture is back in the buffer whose depth it reads, and it writes to the other one
    const volume = fog === 'off' ? null : new VolumeFogPass(camera as THREE.PerspectiveCamera, fog);
    if (volume) comp.addPass(volume);

    // Subtle HDR bloom strictly on bright emissive LED tubes & lamps
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(aoW, aoH),
      GRADING.bloom.strength,
      GRADING.bloom.radius,
      GRADING.bloom.threshold
    );
    comp.addPass(bloom);

    const output = new OutputPass();
    comp.addPass(output);

    // Display-space vignette, the same one the plain 3D mode draws
    const vignette = createVignettePass();
    comp.addPass(vignette);

    // addPass has set the size again
    gtao.setSize(aoW, aoH);
    bloom.setSize(aoW, aoH);
    shrinkNormalRT(gtao);

    return {
      composer: comp,
      fogPass: volume,
      ssrPass: ssr,
      gtaoPass: gtao,
      bloomPass: bloom,
      vignettePass: vignette,
      renderTarget: rt,
      depthTex1: dt1,
      depthTex2: dt2,
    };
  }, [gl, scene, camera, level, fog]);

  const resize = useCallback((pixelRatio: number) => {
    // Whole pixels: with a fraction the depth no longer reaches its texture, and all that is traced goes missing
    const width = Math.max(1, Math.floor(size.width * pixelRatio));
    const height = Math.max(1, Math.floor(size.height * pixelRatio));
    composer.setSize(width, height);
    const aoW = Math.max(1, Math.floor(width * level.aoScale));
    const aoH = Math.max(1, Math.floor(height * level.aoScale));
    gtaoPass.setSize(aoW, aoH);
    bloomPass.setSize(aoW, aoH);
    (gtaoPass as unknown as { normalRenderTarget?: THREE.WebGLRenderTarget }).normalRenderTarget?.setSize(1, 1);
  }, [composer, gtaoPass, bloomPass, level, size.width, size.height]);

  // `dpr`: Scene.tsx sets it a moment after the mode was switched on
  useEffect(() => resize(gl.getPixelRatio()), [resize, gl, dpr, resolution]);

  const around = useMemo(() => (level.aroundSize ? new RtAround(level.aroundSize, level.aroundFaces) : null), [level]);
  useEffect(() => () => around?.dispose(), [around]);

  // Dispose all GPU render targets, depth textures & shaders cleanly when Ray Tracing toggles off
  useEffect(() => {
    return () => {
      fogPass?.dispose();
      ssrPass.dispose();
      gtaoPass.dispose();
      bloomPass.dispose();
      vignettePass.dispose();
      composer.dispose();
      renderTarget.dispose();
      depthTex1.dispose();
      depthTex2.dispose();
    };
  }, [composer, fogPass, ssrPass, gtaoPass, bloomPass, vignettePass, renderTarget, depthTex1, depthTex2]);

  const draw = useCallback(() => {
    const persp = camera as THREE.PerspectiveCamera;
    const { x, y, z } = persp.position;
    ssrPass.eye(x - renderOrigin.x, y, z - renderOrigin.z);
    gtaoPass.gtaoMaterial.uniforms.cameraNear.value = persp.near;
    gtaoPass.gtaoMaterial.uniforms.cameraFar.value = persp.far;
    // Corners of rooms are small, the gaps between houses and under cars are not
    const inHall = x > 0 && x < HALL.LENGTH && z > 0 && z < HALL.WIDTH;
    gtaoPass.gtaoMaterial.uniforms.radius.value = inHall ? 0.5 : 1.1;
    // Under the lamps of the hall the white ceiling is bright too: only the tubes themselves glow
    bloomPass.threshold = inHall ? GRADING.bloom.hallThreshold : GRADING.bloom.threshold;
    // Bind whichever ping-pong buffer RenderPass is about to render into
    const activeDepth = composer.readBuffer.depthTexture;
    if (activeDepth) {
      ssrPass.depth = activeDepth;
      gtaoPass.gtaoMaterial.uniforms.tDepth.value = activeDepth;
      gtaoPass.pdMaterial.uniforms.tDepth.value = activeDepth;
    }
    fogPass?.update(activeDepth);
    composer.render();
  }, [camera, composer, fogPass, ssrPass, gtaoPass, bloomPass]);

  // Photos are taken at a resolution of their own
  useEffect(() => {
    TRACED_PICTURE.draw = (pixelRatio) => {
      resize(pixelRatio);
      draw();
    };
    return () => { TRACED_PICTURE.draw = null; };
  }, [resize, draw]);

  // Priority 1 runs AFTER SmartReflectorFloor (priority 0) updates its cached mirror pass
  useFrame(() => {
    const car = insideCarId ? carGroupRefs.current[insideCarId] ?? null : null;
    around?.render(gl, scene, camera, car, cameraMode === '3d' ? controls?.target ?? null : null);
    draw();
  }, 1);

  return null;
};

/**
 * Complete Real-Time Ray-Tracing Visual Suite:
 * (the sky and the IBL live in SkyDome / SceneEnvironment and are shared with the default mode)
 * Traced reflections and light + depth-only GTAO + HDR bloom + tone-mapped output
 */
export const RayTracingEffects: React.FC<RayTracingEffectsProps> = React.memo(({
  enabled,
  cameraMode,
  insideCarId,
  carGroupRefs,
}) => {
  const { tracing } = useGraphics();
  if (!enabled) return null;

  const usePostFx = cameraMode !== '2d';

  return usePostFx ? <PostProcessingPipeline key={tracing} cameraMode={cameraMode} insideCarId={insideCarId} carGroupRefs={carGroupRefs} /> : null;
});
