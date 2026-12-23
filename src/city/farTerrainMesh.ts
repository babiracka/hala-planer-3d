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
  /** Nothing is drawn nearer than that (m). Keep it below the radius in which tiles are always loaded, or sky shows */
  setHole: (radius: number) => void;
  /** Distance at which 63 % of the colour is haze (m) */
  setHaze: (length: number) => void;
  dispose: () => void;
}

/**
 * Real things up to ~570 m (camera near 0.1, far 800) stay in front of this; what is further off disappears behind
 * the mountains. With another `near` or `far` it has to be worked out again.
 */
const DEPTH_FROM = 0.9999;
/** How far the grid is lowered at the edge of the cut-out (m) */
const SINK = 45;

export function createFarTerrain(t: FarTerrain, hole = 450, haze = 9000): FarTerrainMesh {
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
    shader.vertexShader = `uniform float uHole;\nvarying float vAway;\n${shader.vertexShader}`.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
      // Dips under the tiles towards the cut-out, or its treetops would hang in the air there
      transformed.y -= ${SINK.toFixed(1)} * (1.0 - smoothstep(uHole * 1.2, uHole * 3.0, distance(cameraPosition, (modelMatrix * vec4(position, 1.0)).xyz)));`).replace('#include <fog_vertex>', /* glsl */ `#include <fog_vertex>
      vAway = length(mvPosition.xyz); // not the depth: that changes as the camera turns
      gl_Position.z = gl_Position.w * (${DEPTH_FROM} + ${(0.99999 - DEPTH_FROM).toFixed(6)} * min(1.0, vAway / ${reach.toFixed(1)}));`);
    shader.fragmentShader = `uniform float uHole;\nuniform float uHaze;\nvarying float vAway;\n${shader.fragmentShader}`
      .replace('#include <fog_fragment>', /* glsl */ `#ifdef USE_FOG
        if (vAway < uHole) discard;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - exp(-vAway / uHaze));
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
