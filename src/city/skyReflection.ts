import type * as THREE from 'three';
import { SKY_H, SKY_W } from '../utils/atmosphere';
import { SKY_UNIFORMS } from '../utils/skyUniforms';

/**
 * The sky as water and window panes mirror it: the same tables as the dome, without clouds and stars. Cheap enough
 * for every window of the city, where a reflection map would cost all of its walls.
 */
export const SKY_GLSL = /* glsl */ `
uniform sampler2D uSkyBase;
uniform vec3 uSunDir;
uniform vec3 uKeyDir;
uniform vec3 uCloudKey;
uniform vec3 uNightSky;
uniform vec3 uOvercast;
uniform float uOvercastMix;
uniform vec3 uFogColor;
uniform float uHazeHeight;
uniform float uTime;
vec3 citySky(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0);
  float az = acos(clamp(dot(normalize(d.xz + vec2(1e-5, 0.0)), normalize(uSunDir.xz + vec2(1e-5, 0.0))), -1.0, 1.0)) / PI;
  vec2 at = vec2((az * ${(SKY_W - 1).toFixed(1)} + 0.5) / ${SKY_W.toFixed(1)}, (sqrt(asin(h) / (0.5 * PI)) * ${(SKY_H - 1).toFixed(1)} + 0.5) / ${SKY_H.toFixed(1)});
  vec3 c = mix(textureLod(uSkyBase, at, 0.0).rgb + uNightSky, uOvercast * (0.72 + 0.5 * h), uOvercastMix);
  return mix(c, uFogColor, exp(-h / max(uHazeHeight, 0.001)));
}`;

const NAMES = ['uSkyBase', 'uSunDir', 'uKeyDir', 'uCloudKey', 'uNightSky', 'uOvercast', 'uOvercastMix', 'uFogColor', 'uHazeHeight', 'uTime'] as const;

export function addSkyUniforms(shader: THREE.WebGLProgramParametersWithUniforms): void {
  for (const n of NAMES) shader.uniforms[n] = SKY_UNIFORMS[n];
}
