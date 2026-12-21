import React, { useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { IBL_HOLDER } from '../utils/lighting';

interface SceneEnvironmentProps {
  rayTracing: boolean;
}

const RT_ENV_INTENSITY = 0.3;

/**
 * Promotes the baked IBL to the whole scene only in Ray Tracing mode.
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

/**
 * Lightformer IBL dome baked ONCE into a small PMREM cube map (frames={1}) inside an
 * off-screen holder scene. Car paint, glass and metal trim get soft studio reflections
 * for a few texture lookups on their own fragments only.
 */
export const SceneEnvironment: React.FC<SceneEnvironmentProps> = React.memo(({ rayTracing }) => {
  const gl = useThree((s) => s.gl);
  // EnvironmentPortal and PMREM render into HalfFloat targets: without a float/half-float
  // colour-buffer extension that fails with framebuffer errors, so keep direct light only.
  const canBake = useMemo(
    () => gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float'),
    [gl]
  );
  if (!canBake) return null;

  return (
    <>
      <Environment resolution={128} frames={1} scene={IBL_HOLDER}>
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
        {/* Warm key side vs cool opposite side */}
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
      <GlobalIblBinder enabled={rayTracing} />
    </>
  );
});
