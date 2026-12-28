import * as THREE from 'three';
import { SKY_H, SKY_W } from './atmosphere';

function tableTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint16Array(SKY_W * SKY_H * 4), SKY_W, SKY_H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

const color = () => ({ value: new THREE.Vector3() });

/**
 * Uniforms shared by reference between the dome, the stars and the reflection-cube capture:
 * written once per frame by SkyDome.
 */
export const SKY_UNIFORMS = {
  uSkyBase: { value: tableTexture() },
  uSkyMie: { value: tableTexture() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uKeyDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunDisc: color(),
  uNightSky: color(),
  uOvercast: color(),
  uOvercastMix: { value: 0 },
  uCloudKey: color(),
  uCloudAmbient: color(),
  uFogColor: color(),
  uGroundColor: color(),
  uHazeHeight: { value: 0.03 },
  uNight: { value: 0 },
  uCloudA: { value: null as THREE.Texture | null },
  uCloudB: { value: null as THREE.Texture | null },
  uCloudShift: { value: new THREE.Vector4() },
  uCloudMix: { value: 1 },
  uCloudMid: { value: 1.8 },
  uCloudOn: { value: 0 },
  uMilky: { value: null as THREE.Texture | null },
  uToGalactic: { value: new THREE.Matrix3() },
  uStarBasis: { value: new THREE.Matrix3() },
  uStars: { value: 0 },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uMoonUp: { value: new THREE.Vector3(0, 1, 0) },
  uMoonDisc: { value: 0 },
  uMoonGlow: { value: 0 },
  uFlash: { value: 0 },
  uFlashDir: { value: new THREE.Vector3(1, 0.3, 0).normalize() },
  uTime: { value: 0 },
  uPixelRatio: { value: 1 },
  /** Camera position in the world (x, z in m) for the horizon parallax */
  uCamXZ: { value: new THREE.Vector2() },
  /** 1 = the main dome draws the three parallax layers; 0 = off (2D view, captures) */
  uParallax: { value: 0 },
};
