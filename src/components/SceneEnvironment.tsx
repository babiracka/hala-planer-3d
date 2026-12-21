import React from 'react';
import { Environment, Lightformer } from '@react-three/drei';

interface SceneEnvironmentProps {
  rayTracing: boolean;
}

/**
 * Always-on image-based lighting (IBL) for every render mode.
 *
 * The Lightformer dome is baked ONCE into a small PMREM cube map (frames={1}),
 * so at runtime it only adds a couple of texture lookups per standard-material
 * fragment: car paint, glass, metal racks and lift columns finally get real
 * reflections, and walls get soft directional fill instead of a flat ambient wash.
 *
 * One shared Environment for both modes: two Environments would fight over
 * scene.environment and could leave the scene without one after an unmount.
 */
export const SceneEnvironment: React.FC<SceneEnvironmentProps> = React.memo(({ rayTracing }) => (
  <Environment
    resolution={128}
    frames={1}
    environmentIntensity={rayTracing ? 0.3 : 0.35}
  >
    {/* Bright sky dome / ceiling panel */}
    <Lightformer
      form="rect"
      intensity={1.15}
      color="#e8f1fb"
      scale={[48, 48, 1]}
      position={[0, 14, 0]}
      rotation={[Math.PI / 2, 0, 0]}
    />
    {/* Long soft side panels: give car flanks a clean horizon highlight */}
    <Lightformer
      form="rect"
      intensity={0.7}
      color="#f8fafc"
      scale={[40, 12, 1]}
      position={[0, 3, -18]}
      target={[0, 2, 0]}
    />
    <Lightformer
      form="rect"
      intensity={0.7}
      color="#f8fafc"
      scale={[40, 12, 1]}
      position={[0, 3, 18]}
      target={[0, 2, 0]}
    />
    {/* Warm key side (sun-facing) vs cool opposite side */}
    <Lightformer
      form="rect"
      intensity={0.65}
      color="#fff7ed"
      scale={[30, 12, 1]}
      position={[-18, 4, 0]}
      target={[0, 2, 0]}
    />
    <Lightformer
      form="rect"
      intensity={0.55}
      color="#e2e8f0"
      scale={[30, 12, 1]}
      position={[18, 4, 0]}
      target={[0, 2, 0]}
    />
    {/* Dim ground bounce */}
    <Lightformer
      form="rect"
      intensity={0.4}
      color="#64748b"
      scale={[40, 40, 1]}
      position={[0, -6, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
    />
  </Environment>
));
