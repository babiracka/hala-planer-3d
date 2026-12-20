import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, Sky } from '@react-three/drei';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CameraMode } from '../types';

interface RayTracingEffectsProps {
  enabled: boolean;
  cameraMode: CameraMode;
}

/**
 * Full-screen post-processing pipeline for Ray Tracing mode:
 * - HDR Multisampled RenderTarget
 * - GTAOPass (Ground Truth Ambient Occlusion — real-time screen-space ray-marched horizon AO + Poisson denoiser)
 * - UnrealBloomPass (physically-based HDR halation on ceiling LED luminaires & chrome speculars)
 * - OutputPass (ACES Filmic tone mapping + sRGB encoding)
 */
const PostProcessingPipeline: React.FC = () => {
  const { gl, scene, camera, size } = useThree();

  const { composer, gtaoPass, bloomPass, renderTarget } = useMemo(() => {
    const pixelRatio = Math.min(gl.getPixelRatio(), 1.5);
    const width = Math.max(1, Math.floor(size.width * pixelRatio));
    const height = Math.max(1, Math.floor(size.height * pixelRatio));
    // Half-res GTAO cuts screen-space ray-marching fillrate by 75% with identically smooth AO
    const aoW = Math.max(1, Math.floor(width * 0.5));
    const aoH = Math.max(1, Math.floor(height * 0.5));

    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: gl.capabilities.isWebGL2 ? (pixelRatio > 1.15 ? 2 : 4) : 0,
    });

    const comp = new EffectComposer(gl, rt);
    comp.setPixelRatio(pixelRatio);
    comp.setSize(size.width, size.height);

    const renderPass = new RenderPass(scene, camera);
    comp.addPass(renderPass);

    // Real-time half-res screen-space ray-marched Ground Truth Ambient Occlusion
    const gtao = new GTAOPass(scene, camera, aoW, aoH);
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.72;
    gtao.updateGtaoMaterial({
      radius: 0.46,
      distanceExponent: 1.85,
      thickness: 0.88,
      scale: 1.0,
      samples: 8,
      distanceFallOff: 1.0,
    });
    gtao.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 5,
      radiusExponent: 2,
      rings: 1,
      samples: 8,
    });
    comp.addPass(gtao);

    // Subtle cinema HDR bloom on emissive LED tubes & intense metallic specular highlights
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(aoW, aoH),
      0.22, // strength
      0.48, // radius
      1.12  // threshold (only HDR emissives & bright glints bloom)
    );
    comp.addPass(bloom);

    const output = new OutputPass();
    comp.addPass(output);

    return { composer: comp, gtaoPass: gtao, bloomPass: bloom, renderTarget: rt };
  }, [gl, scene, camera]);

  // Keep composer & passes synced on viewport resize
  useEffect(() => {
    const pixelRatio = Math.min(gl.getPixelRatio(), 1.5);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(size.width, size.height);
    const aoW = Math.max(1, Math.floor(size.width * pixelRatio * 0.5));
    const aoH = Math.max(1, Math.floor(size.height * pixelRatio * 0.5));
    gtaoPass.setSize(aoW, aoH);
    bloomPass.resolution.set(aoW, aoH);
  }, [composer, gtaoPass, bloomPass, gl, size.width, size.height]);

  // Dispose GPU render targets & shaders cleanly when Ray Tracing is toggled off
  useEffect(() => {
    return () => {
      gtaoPass.dispose();
      bloomPass.dispose();
      composer.dispose();
      renderTarget.dispose();
    };
  }, [composer, gtaoPass, bloomPass, renderTarget]);

  // Priority 1 takes over rendering AFTER MeshReflectorMaterial (priority 0) updates its reflection pass
  useFrame(() => {
    const persp = camera as THREE.PerspectiveCamera;
    if (gtaoPass.gtaoMaterial?.uniforms) {
      gtaoPass.gtaoMaterial.uniforms.cameraNear.value = persp.near;
      gtaoPass.gtaoMaterial.uniforms.cameraFar.value = persp.far;
    }
    if (gtaoPass.depthRenderMaterial?.uniforms) {
      gtaoPass.depthRenderMaterial.uniforms.cameraNear.value = persp.near;
      gtaoPass.depthRenderMaterial.uniforms.cameraFar.value = persp.far;
    }
    composer.render();
  }, 1);

  return null;
};

/**
 * Complete Real-Time Ray-Tracing Visual Suite:
 * 1. Procedural 360° HDR IBL Environment with overhead LED Lightformers matching our garage lighting
 * 2. Physically-based Rayleigh/Mie atmospheric Sky outside over Smardzów
 * 3. Screen-space ray-marched GTAO + Unreal HDR Bloom + ACES OutputPass (in 3D & Walkthrough modes)
 */
export const RayTracingEffects: React.FC<RayTracingEffectsProps> = ({
  enabled,
  cameraMode,
}) => {
  if (!enabled) return null;

  const usePostFx = cameraMode !== '2d';

  return (
    <>
      {/* Physically-based atmospheric sky dome over the Smardzów complex */}
      {cameraMode !== '2d' && (
        <Sky
          distance={450000}
          sunPosition={[34, 24, 22]}
          turbidity={3.2}
          rayleigh={0.8}
          mieCoefficient={0.004}
          mieDirectionalG={0.82}
        />
      )}

      {/* 360° HDR Image-Based Lighting (IBL) cubemap with studio/garage ceiling LED strips */}
      <Environment resolution={256} frames={1} environmentIntensity={0.88}>
        {/* Overhead daylight sky fill */}
        <Lightformer
          form="rect"
          intensity={1.6}
          color="#dbeafe"
          scale={[36, 36, 1]}
          position={[0, 14, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        />
        {/* Crisp garage ceiling LED luminaire light strips (creates authentic linear clearcoat reflections on car hoods!) */}
        {[-9, -3, 3, 9].map((lx, idx) => (
          <Lightformer
            key={`led-strip-${idx}`}
            form="rect"
            intensity={4.2}
            color="#f8fbff"
            scale={[1.4, 14, 1]}
            position={[lx, 6.2, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          />
        ))}
        {/* Corridor longitudinal LED strip reflection */}
        <Lightformer
          form="rect"
          intensity={3.6}
          color="#ffffff"
          scale={[20, 0.9, 1]}
          position={[0, 6.0, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        />
        {/* Warm sunlit side bounce from open gate / west sky */}
        <Lightformer
          form="circle"
          intensity={5.5}
          color="#fff4e0"
          scale={7}
          position={[-16, 8, 9]}
          target={[0, 0, 0]}
        />
        {/* Subtle neutral white wall & floor bounce */}
        <Lightformer
          form="rect"
          intensity={0.95}
          color="#e2e8f0"
          scale={[24, 6, 1]}
          position={[0, 2, -14]}
          target={[0, 2, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.95}
          color="#e2e8f0"
          scale={[24, 6, 1]}
          position={[0, 2, 14]}
          target={[0, 2, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.55}
          color="#64748b"
          scale={[32, 32, 1]}
          position={[0, -6, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        />
      </Environment>

      {/* Screen-space ray-marched GTAO + HDR Bloom + ACES Filmic Output */}
      {usePostFx && <PostProcessingPipeline />}
    </>
  );
};
