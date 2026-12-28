import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GRADING } from './palette';

/**
 * Gentle vignette applied in display space, after tone mapping and the colour space conversion:
 * the corners darken a little and lean cool, the centre of the picture stays untouched.
 */
const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    strength: { value: GRADING.vignette.strength as number },
    start: { value: GRADING.vignette.start as number },
    end: { value: GRADING.vignette.end as number },
    tint: { value: new THREE.Vector3(...GRADING.vignette.tint) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    uniform float start;
    uniform float end;
    uniform vec3 tint;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D( tDiffuse, vUv );
      float d = length( ( vUv - 0.5 ) * 2.0 );
      float v = smoothstep( start, end, d );
      texel.rgb = mix( texel.rgb, texel.rgb * tint, v );
      texel.rgb *= 1.0 - strength * v;
      gl_FragColor = texel;
    }
  `,
};

export function createVignettePass(): ShaderPass {
  return new ShaderPass(VignetteShader);
}
