import * as THREE from 'three';
import { farMesh, type FarTerrain } from './farTerrain';

/**
 * Draws the mountains in the distance behind everything else, whatever the camera's `far`: all of it is squeezed
 * into the last sliver of the depth range. Costs one draw call.
 *
 * Haze is exponential; the tiles of the region match it with a linear fog of near 0 and far = `hazeLength`
 * (the same up to a few hundred metres).
 */
export interface FarTerrainMesh {
  mesh: THREE.Mesh;
  /** Nothing is drawn nearer than that (m): there the tiles take over */
  setHole: (radius: number) => void;
  /** Distance at which 63 % of the colour is haze (m) */
  setHaze: (length: number) => void;
  dispose: () => void;
}

/** Real things up to ~600 m stay in front of this (camera near 0.1) */
const DEPTH_FROM = 0.9999;

export function createFarTerrain(t: FarTerrain, hole = 600, haze = 9000): FarTerrainMesh {
  const m = farMesh(t);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(m.color, 4, true));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  const reach = Math.hypot(t.nx, t.nz) * t.step;
  const uniforms = { uHole: { value: hole }, uHaze: { value: haze } };
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', /* glsl */ `#include <fog_vertex>
      gl_Position.z = gl_Position.w * (${DEPTH_FROM} + ${(0.99999 - DEPTH_FROM).toFixed(6)} * min(1.0, length(mvPosition.xyz) / ${reach.toFixed(1)}));`);
    shader.fragmentShader = `uniform float uHole;\nuniform float uHaze;\n${shader.fragmentShader}`
      .replace('#include <fog_fragment>', /* glsl */ `#ifdef USE_FOG
        if (vFogDepth < uHole) discard;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - exp(-vFogDepth / uHaze));
      #endif`);
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.set(...m.origin);
  mesh.frustumCulled = false; // it is all around
  mesh.renderOrder = -30; // before the ground of the tiles
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return {
    mesh,
    setHole: (r) => { uniforms.uHole.value = r; },
    setHaze: (l) => { uniforms.uHaze.value = l; },
    dispose: () => { g.dispose(); mat.dispose(); },
  };
}
