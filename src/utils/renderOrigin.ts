import * as THREE from 'three';
import { isInArea, POZNAN } from '../city/bounds';

/**
 * Drawing far from the hall. Graphics cards count in 32-bit floats: 155 km away these are centimetres apart, and the
 * car, the cockpit and the shadows would shake. So over there everything is drawn relative to a point nearby.
 *
 * Only drawing knows about it. Physics, the network, saves and `matrixWorld` between frames stay in world
 * coordinates. What writes world positions straight into buffers or uniforms has to subtract `renderOrigin`, and to
 * throw away what it has written before once `renderOriginVersion()` changes.
 */

/** x, z of the point; 0, 0 around the hall, in Wrocław, in the mountains and on the first half of the way to Tor Krzywa */
export const renderOrigin = { x: 0, z: 0 };
let version = 0;
export const renderOriginVersion = (): number => version;

/** Beyond the region's edge, so that nothing there gets the coordinates of the hall, whose light differs (skyMaterialPatch.ts) */
const NEAR_POZNAN = { x: POZNAN.X_MIN - 1500, z: POZNAN.Z_MIN - 1500 };

/**
 * On the road there the point moves along, a square of `CELL` at a time and not back at once: every move wipes the skid
 * marks. It stays `OFF` m or more outside the square, again because of the light of the hall.
 */
const FAR = -30000;
/** Beyond Góry Sowie and the road to Poznań there is only the A4 to Tor Krzywa */
const FAR_Z = 47000;
const [CELL, OFF, BACK] = [8000, 1500, 300];
const along = (v: number, now: number): number =>
  (now !== 0 && v - now > OFF - BACK && v - now < OFF + CELL + BACK ? now : Math.floor(v / CELL) * CELL - OFF);

/** Once per frame, before anything is written for drawing */
export function updateRenderOrigin(x: number, z: number): void {
  const at = isInArea(POZNAN, x, z) ? NEAR_POZNAN
    : x < FAR - (renderOrigin.x ? 0 : BACK) || z > FAR_Z + (renderOrigin.z ? 0 : BACK)
      ? { x: along(x, renderOrigin.x), z: along(z, renderOrigin.z) } : { x: 0, z: 0 };
  if (at.x === renderOrigin.x && at.z === renderOrigin.z) return;
  renderOrigin.x = at.x;
  renderOrigin.z = at.z;
  version++;
}

/** Makes every render of `main` relative to `renderOrigin`. Returns the way back */
export function installRenderOrigin(gl: THREE.WebGLRenderer, main: THREE.Scene): () => void {
  const render = gl.render;
  let nested = false;
  let drawn = version;
  gl.render = (scene: THREE.Object3D, camera: THREE.Camera) => {
    const { x, z } = renderOrigin;
    // The shadow map kept from earlier frames belongs to the origin it was drawn with
    if (scene === main && !nested && drawn !== version) {
      drawn = version;
      gl.shadowMap.needsUpdate = true;
    }
    // Mirrors render from within a render: their camera is made from one already moved
    if (scene !== main || nested || (x === 0 && z === 0)) return render.call(gl, scene, camera);
    nested = true;
    const [cx, cz] = [camera.position.x, camera.position.z];
    main.position.set(-x, 0, -z);
    camera.position.set(cx - x, camera.position.y, cz - z);
    try {
      render.call(gl, scene, camera);
    } finally {
      nested = false;
      main.position.set(0, 0, 0);
      camera.position.set(cx, camera.position.y, cz);
      main.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
    }
  };
  return () => { gl.render = render; };
}
