import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { Sky } from '@react-three/drei';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CameraMode } from '../types';
import { SUN_DIR } from '../utils/lighting';
import { ENV, rtSkyVisible } from '../utils/envState';

interface RayTracingEffectsProps {
  enabled: boolean;
  cameraMode: CameraMode;
}

/**
 * Ultra-optimized post-processing pipeline for Ray Tracing mode:
 * - Resolves WebGL2 MSAA depth directly into the composer's DepthTexture so GTAOPass
 *   reconstructs view-space normals from depth WITHOUT a second full-scene geometry pass!
 * - True half-res GTAO (6 horizon samples + 6 Poisson denoiser taps)
 * - True half-res UnrealBloomPass (75% less bloom fillrate vs full-res)
 * - Renderer tone mapping (PBR Neutral) applied via OutputPass
 */
const PostProcessingPipeline: React.FC = () => {
  const { gl, scene, camera, size } = useThree();

  const { composer, gtaoPass, bloomPass, renderTarget, depthTex1, depthTex2 } = useMemo(() => {
    const pixelRatio = Math.min(gl.getPixelRatio(), 1.35);
    const width = Math.max(1, Math.floor(size.width * pixelRatio));
    const height = Math.max(1, Math.floor(size.height * pixelRatio));
    const aoW = Math.max(1, Math.floor(width * 0.5));
    const aoH = Math.max(1, Math.floor(height * 0.5));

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
      samples: gl.capabilities.isWebGL2 ? 2 : 0,
    });

    const comp = new EffectComposer(gl, rt);
    // Give ping-pong renderTarget2 its own independent depthTexture so FBO attachments never collide
    comp.renderTarget2.depthTexture = dt2;
    comp.setPixelRatio(pixelRatio);
    comp.setSize(size.width, size.height);

    const renderPass = new RenderPass(scene, camera);
    comp.addPass(renderPass);

    // Zero-extra-geometry-pass GTAO: feeds resolved main-pass DepthTexture directly to GTAO
    const gtao = new GTAOPass(scene, camera, aoW, aoH);
    const shrinkNormalRT = (pass: GTAOPass) => {
      (pass as unknown as { normalRenderTarget?: THREE.WebGLRenderTarget }).normalRenderTarget?.setSize(1, 1);
    };
    gtao.setGBuffer(dt1, undefined);
    shrinkNormalRT(gtao); // Unused when _renderGBuffer = false
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.45;
    gtao.updateGtaoMaterial({
      radius: 0.46,
      distanceExponent: 1.85,
      thickness: 0.88,
      scale: 1.0,
      samples: 6,
      distanceFallOff: 1.0,
    });
    gtao.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 5,
      radiusExponent: 2,
      rings: 1,
      samples: 6,
    });
    comp.addPass(gtao);

    // Subtle half-res HDR bloom strictly on bright emissive LED tubes & lamps
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(aoW, aoH),
      0.12,
      0.4,
      1.35
    );
    comp.addPass(bloom);

    const output = new OutputPass();
    comp.addPass(output);

    // Re-enforce half-res after EffectComposer.addPass (which overrides pass sizes to full-res!)
    gtao.setSize(aoW, aoH);
    shrinkNormalRT(gtao);
    bloom.setSize(aoW, aoH);

    return {
      composer: comp,
      gtaoPass: gtao,
      bloomPass: bloom,
      renderTarget: rt,
      depthTex1: dt1,
      depthTex2: dt2,
    };
  }, [gl, scene, camera]);

  // Keep composer & half-res passes synced on viewport resize
  useEffect(() => {
    const pixelRatio = Math.min(gl.getPixelRatio(), 1.35);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(size.width, size.height);
    const aoW = Math.max(1, Math.floor(size.width * pixelRatio * 0.5));
    const aoH = Math.max(1, Math.floor(size.height * pixelRatio * 0.5));
    gtaoPass.setSize(aoW, aoH);
    (gtaoPass as unknown as { normalRenderTarget?: THREE.WebGLRenderTarget }).normalRenderTarget?.setSize(1, 1);
    bloomPass.setSize(aoW, aoH);
  }, [composer, gtaoPass, bloomPass, gl, size.width, size.height]);

  // Dispose all GPU render targets, depth textures & shaders cleanly when Ray Tracing toggles off
  useEffect(() => {
    return () => {
      gtaoPass.dispose();
      bloomPass.dispose();
      composer.dispose();
      renderTarget.dispose();
      depthTex1.dispose();
      depthTex2.dispose();
    };
  }, [composer, gtaoPass, bloomPass, renderTarget, depthTex1, depthTex2]);

  // Priority 1 runs AFTER SmartReflectorFloor (priority 0) updates its cached mirror pass
  useFrame(() => {
    const persp = camera as THREE.PerspectiveCamera;
    if (gtaoPass.gtaoMaterial?.uniforms) {
      gtaoPass.gtaoMaterial.uniforms.cameraNear.value = persp.near;
      gtaoPass.gtaoMaterial.uniforms.cameraFar.value = persp.far;
    }
    // Bind whichever ping-pong buffer RenderPass is about to render into
    const activeDepth = composer.readBuffer.depthTexture;
    if (activeDepth) {
      gtaoPass.gtaoMaterial.uniforms.tDepth.value = activeDepth;
      gtaoPass.pdMaterial.uniforms.tDepth.value = activeDepth;
    }
    composer.render();
  }, 1);

  return null;
};

/**
 * drei's physical Sky following the day cycle's sun. Hidden at night / under overcast, where the
 * gradient dome from EnvironmentLights takes over.
 */
const DayCycleSky: React.FC = () => {
  const ref = useRef<React.ElementRef<typeof Sky>>(null);
  useFrame(() => {
    const sky = ref.current;
    if (!sky) return;
    sky.visible = rtSkyVisible(true);
    const uniforms = (sky.material as THREE.ShaderMaterial).uniforms;
    uniforms?.sunPosition?.value.set(ENV.sunDir[0], ENV.sunDir[1], ENV.sunDir[2]);
  });
  return (
    <Sky
      ref={ref}
      distance={450000}
      sunPosition={SUN_DIR}
      turbidity={3.2}
      rayleigh={0.8}
      mieCoefficient={0.004}
      mieDirectionalG={0.82}
    />
  );
};

/**
 * Complete Real-Time Ray-Tracing Visual Suite:
 * (IBL environment lives in SceneEnvironment and is shared with the default mode)
 * 1. Physically-based Rayleigh/Mie atmospheric Sky outside over Smardzów
 * 2. Zero-extra-geometry-pass depth-only GTAO + half-res HDR Bloom + tone-mapped Output
 */
export const RayTracingEffects: React.FC<RayTracingEffectsProps> = React.memo(({
  enabled,
  cameraMode,
}) => {
  if (!enabled) return null;

  const usePostFx = cameraMode !== '2d';

  return (
    <>
      {cameraMode !== '2d' && <DayCycleSky />}

      {usePostFx && <PostProcessingPipeline />}
    </>
  );
});
