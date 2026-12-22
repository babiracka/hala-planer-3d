import { useEffect, useState } from 'react';
import type * as THREE from 'three';

/**
 * Counts WebGL context restorations (a phone coming back from the background can lose the context).
 * three re-uploads textures and geometry by itself, but whatever was rendered once into a target comes
 * back empty: put the returned number in the dependencies of such bakes.
 */
export function useContextEpoch(gl: THREE.WebGLRenderer): number {
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    const canvas = gl.domElement;
    // Registered after three's own listener, so the renderer is usable again when this runs
    const onRestored = () => setEpoch((n) => n + 1);
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => canvas.removeEventListener('webglcontextrestored', onRestored);
  }, [gl]);
  return epoch;
}
