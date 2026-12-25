import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { HALL } from '../types';
import { renderOrigin } from './renderOrigin';

/**
 * Ray Tracing mode: everything around the player in a cube, drawn anew every frame or a face at a time. Car paint, window panes and wet
 * ground mirror from it what is not on the screen; ssrPass.ts adds the exact picture of what is.
 *
 * Materials read the cube while its next faces are drawn, so each face is drawn flat first and copied.
 */
/** x, y, z: middle of the cube as drawn (relative to `renderOrigin`), w: how far the surroundings are, 0 = off */
export const RT_AROUND = new Float32Array(4);

export const RT_AROUND_CUBE = new THREE.WebGLCubeRenderTarget(4, {
  type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
});
// One texture for all materials, as the cloud shadows (skyMaterialPatch.ts)
RT_AROUND_CUBE.texture.isRenderTargetTexture = false;
RT_AROUND_CUBE.texture.version = 0;
RT_AROUND_CUBE.texture.clone = () => RT_AROUND_CUBE.texture;

export const RT_AROUND_GLSL = /* glsl */ `
#ifndef RT_AROUND_FN
#define RT_AROUND_FN
uniform samplerCube rtAroundMap;
uniform vec4 rtAround;
// What a ray from a place sees: as if all of it stood on a sphere around the middle
vec3 rtAroundAt( vec3 place, vec3 dir, float lod ) {
	vec3 o = place - rtAround.xyz;
	o *= min( 1.0, 0.8 * rtAround.w / max( length( o ), 0.001 ) );
	float b = dot( o, dir );
	vec3 d = o + dir * ( sqrt( b * b - dot( o, o ) + rtAround.w * rtAround.w ) - b );
	// The ground right below is cut out together with the cockpit
	d.y = max( d.y, - 0.36 * length( d.xz ) );
	return min( textureLod( rtAroundMap, d, lod ).rgb, vec3( 20.0 ) );
}
#endif
`;

/** Way to look, way up; the order and the odd angle of view are three.js' (CubeCamera) */
const FACES: ReadonlyArray<[number, number, number, number, number, number]> = [
  [1, 0, 0, 0, 1, 0], [-1, 0, 0, 0, 1, 0], [0, 1, 0, 0, 0, -1], [0, -1, 0, 0, 0, 1], [0, 0, 1, 0, 1, 0], [0, 0, -1, 0, 1, 0],
];

/** All but the one looking down */
const DRAWN = [0, 1, 2, 4, 5];

export class RtAround {
  private next = 0;
  private filled = false;
  private readonly flat = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private readonly camera = new THREE.PerspectiveCamera(-90, 1, 0.3, 900);
  private readonly copy = new FullScreenQuad(new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'varying vec2 vUv;\nuniform sampler2D tFlat;\nvoid main() { gl_FragColor = vec4(min(texture2D(tFlat, vUv).rgb, vec3(40.0)), 1.0); }',
    uniforms: { tFlat: { value: this.flat.texture } },
    depthTest: false, depthWrite: false, toneMapped: false,
  }));

  constructor(private readonly size: number, private readonly facesPerFrame: number) { this.flat.setSize(size, size); }

  /** `car`: the one the player sits in, left out of its own reflections. `target`: what the planning views look at */
  render(gl: THREE.WebGLRenderer, scene: THREE.Scene, view: THREE.Camera, car: THREE.Object3D | null, target: THREE.Vector3 | null): void {
    const { x, y, z } = car ? { x: car.position.x, y: car.position.y + 1.1, z: car.position.z } : target ? { x: target.x, y: Math.max(target.y, 1.5), z: target.z } : view.position;
    const cam = this.camera;
    // Here and not in the constructor: the one before may be disposed only after this one was made
    if (RT_AROUND_CUBE.width !== this.size) { RT_AROUND_CUBE.setSize(this.size, this.size); this.filled = false; }
    const shown = car?.visible;
    if (car) car.visible = false;
    const before = { target: gl.getRenderTarget(), shadow: gl.shadowMap.needsUpdate, auto: gl.shadowMap.autoUpdate };
    // Shadows belong to the main picture
    gl.shadowMap.needsUpdate = false;
    gl.shadowMap.autoUpdate = false;
    for (let i = this.filled ? this.facesPerFrame : DRAWN.length; i > 0; i--) {
      const face = DRAWN[this.next];
      this.next = (this.next + 1) % DRAWN.length;
      const [dx, dy, dz, ux, uy, uz] = FACES[face];
      cam.position.set(x, y, z);
      cam.up.set(ux, uy, uz);
      cam.lookAt(x + dx, y + dy, z + dz);
      // Beyond the cockpit, which is not a part of the car
      cam.near = !car ? 0.3 : dy ? 0.9 : 1.6;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      gl.setRenderTarget(this.flat);
      gl.clear();
      gl.render(scene, cam);
      gl.setRenderTarget(RT_AROUND_CUBE, face);
      this.copy.render(gl);
    }
    this.filled = true;
    if (car) car.visible = shown!;
    gl.shadowMap.needsUpdate = before.shadow;
    gl.shadowMap.autoUpdate = before.auto;
    gl.setRenderTarget(before.target);
    const inHall = x > 0 && x < HALL.LENGTH && z > 0 && z < HALL.WIDTH && y < HALL.HEIGHT + 0.5 && y > -0.5;
    RT_AROUND.set([x - renderOrigin.x, y, z - renderOrigin.z, inHall ? 8 : 24]);
  }

  dispose(): void {
    RT_AROUND[3] = 0;
    this.flat.dispose();
    (this.copy.material as THREE.Material).dispose();
    this.copy.dispose();
    // Stays bound to the materials, but takes no memory
    RT_AROUND_CUBE.setSize(4, 4);
  }
}
