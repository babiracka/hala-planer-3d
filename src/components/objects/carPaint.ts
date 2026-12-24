import * as THREE from 'three';
import { FIND_LOOK, PAINT_FINISH, type PaintLook } from '../../utils/paintFinish';

/**
 * Car paint on top of MeshStandardMaterial: acrylic is the plain material, the other finishes add a few
 * lines to its fragment shader (no extra passes, one or two reads of a shared 128x128 texture).
 * The pattern is projected in the car's own space, so it needs no UVs and stays put on the panel.
 * Everything goes through the material's colour, normal and reflectance: nothing glows in the dark.
 */

let pattern: THREE.DataTexture | null = null;

/** RG: random tilt of one flake per texel. BA: slope of a smooth bumpy surface (orange peel, blotches). */
function getPaintPattern(): THREE.DataTexture {
  if (pattern) return pattern;
  const N = 128;
  let seed = 4711;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let height = Float32Array.from({ length: N * N }, rnd);
  const at = (x: number, y: number) => height[((y + N) % N) * N + ((x + N) % N)];
  for (let pass = 0; pass < 3; pass++) {
    const next = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let sum = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += at(x + dx, y + dy);
        next[y * N + x] = sum / 9;
      }
    }
    height = next;
  }
  const data = new Uint8Array(N * N * 4);
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v * 0.5 + 0.5)) * 255);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const angle = rnd() * Math.PI * 2;
      const tilt = Math.sqrt(rnd());
      data[i] = byte(Math.cos(angle) * tilt);
      data[i + 1] = byte(Math.sin(angle) * tilt);
      data[i + 2] = byte((at(x + 1, y) - at(x - 1, y)) * 9);
      data[i + 3] = byte((at(x, y + 1) - at(x, y - 1)) * 9);
    }
  }
  pattern = new THREE.DataTexture(data, N, N);
  pattern.wrapS = pattern.wrapT = THREE.RepeatWrapping;
  pattern.magFilter = THREE.LinearFilter;
  pattern.minFilter = THREE.LinearMipmapLinearFilter;
  pattern.generateMipmaps = true;
  pattern.needsUpdate = true;
  return pattern;
}

const VERTEX_PARS = /* glsl */ `
varying vec3 vPaintPos;
varying vec3 vPaintNormal;
varying vec3 vPaintAxis;
`;

const VERTEX_MAIN = /* glsl */ `
vPaintPos = position;
vPaintNormal = normal;
vPaintAxis = normalMatrix * vec3( 0.48, 0.31, 0.82 );
`;

const FRAGMENT_PARS = /* glsl */ `
varying vec3 vPaintPos;
varying vec3 vPaintNormal;
varying vec3 vPaintAxis;
uniform sampler2D paintPattern;
vec3 paintSpecular = vec3( 0.0 );
// Flat projection along the axis the panel faces
vec2 paintPlane( vec3 p, vec3 a ) {
	return a.y > max( a.x, a.z ) ? p.xz : ( a.x > a.z ? p.zy : p.xy );
}
`;

const COMMON_MAIN = /* glsl */ `
vec3 pAxis = abs( vPaintNormal );
vec2 pUv = paintPlane( vPaintPos, pAxis );
// Gradients of the position, not of pUv: no seam where the projection axis changes
vec2 pDx = paintPlane( dFdx( vPaintPos ), pAxis );
vec2 pDy = paintPlane( dFdy( vPaintPos ), pAxis );
vec3 pT = normalize( cross( normal, vPaintAxis ) + 1e-4 );
vec3 pB = cross( normal, pT );
vec3 pView = normalize( vViewPosition );
float pFacing = saturate( dot( normal, pView ) );
`;

/** Flakes keep about the size of a pixel from 2.5 mm up to 10 mm, or they would average out at a distance */
const FLAKES = /* glsl */ `
float pOctave = clamp( log2( max( length( pDx ), length( pDy ) ) / 0.0025 ), 0.0, 2.0 );
float pScale = 3.125 / exp2( floor( pOctave ) );
vec2 pFlakeA = textureGrad( paintPattern, pUv * pScale, pDx * pScale, pDy * pScale ).rg;
vec2 pFlakeB = textureGrad( paintPattern, pUv * pScale * 0.5, pDx * pScale * 0.5, pDy * pScale * 0.5 ).rg;
vec2 pTilt = mix( pFlakeA, pFlakeB, fract( pOctave ) ) * 2.0 - 1.0;
vec3 pFlakeN = normalize( normal + pT * pTilt.x + pB * pTilt.y );
float pSpark = saturate( dot( pFlakeN, pView ) );
`;

/** Rust from the sills up, and the old paint gone chalky */
const RUST = /* glsl */ `
float rBig = textureGrad( paintPattern, pUv * 0.13, pDx * 0.13, pDy * 0.13 ).b * 2.0 - 1.0;
float rMid = textureGrad( paintPattern, pUv * 0.5, pDx * 0.5, pDy * 0.5 ).a * 2.0 - 1.0;
vec2 rFine = textureGrad( paintPattern, pUv * 2.6, pDx * 2.6, pDy * 2.6 ).ba * 2.0 - 1.0;
float rLow = 1.0 - smoothstep( 0.2, 0.75, vPaintPos.y );
float rRust = smoothstep( 0.08, 0.34, rBig * 0.8 + rMid * 0.5 + rFine.x * 0.25 + rLow * 0.5 - 0.06 );
vec3 rBrown = mix( vec3( 0.13, 0.04, 0.014 ), vec3( 0.32, 0.12, 0.035 ), saturate( 0.5 + rFine.y * 0.5 + rMid * 0.5 ) );
float rLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
diffuseColor.rgb = mix( mix( diffuseColor.rgb, vec3( rLum ), 0.35 ) * 0.8, rBrown, rRust );
normal = normalize( normal + ( pT * rFine.x + pB * rFine.y ) * 0.35 * rRust );
roughnessFactor = mix( 0.7, 0.98, rRust );
`;

const FINISH_MAIN: Record<PaintLook, string> = {
  [PAINT_FINISH.acrylic]: '',
  [PAINT_FINISH.metallic]: /* glsl */ `
${FLAKES}
pSpark = smoothstep( 0.72, 1.0, pSpark );
pSpark *= pSpark;
vec3 pTint = mix( diffuseColor.rgb, vec3( 0.75 ), 0.4 );
diffuseColor.rgb *= mix( 0.3, 1.1, pFacing * pFacing ) * mix( 0.85, 1.05, pSpark );
diffuseColor.rgb += pTint * pSpark * 0.09;
paintSpecular = pTint * ( 0.1 + 0.32 * pSpark );
normal = normalize( mix( normal, pFlakeN, 0.09 ) );
`,
  [PAINT_FINISH.pearl]: /* glsl */ `
${FLAKES}
pSpark = smoothstep( 0.9, 1.0, pSpark );
float pEdge = 1.0 - pFacing;
// Thin-film colours: green-gold when seen head-on, through pink to violet-blue at the edges
vec3 pFilm = 0.5 + 0.5 * cos( 6.2832 * ( 0.95 * pEdge + vec3( 0.18, 0.02, 0.55 ) ) );
float pAmount = smoothstep( 0.02, 0.6, pEdge );
diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * ( 0.5 + pFilm ), 0.42 * pAmount );
diffuseColor.rgb += pFilm * ( 0.03 * pAmount + 0.012 * pSpark );
paintSpecular = pFilm * ( 0.03 + 0.12 * pAmount + 0.06 * pSpark );
`,
  [PAINT_FINISH.roller]: /* glsl */ `
vec2 pPeel = textureGrad( paintPattern, pUv * 2.6, pDx * 2.6, pDy * 2.6 ).ba * 2.0 - 1.0;
vec2 pBlotch = textureGrad( paintPattern, pUv * 0.11, pDx * 0.11, pDy * 0.11 ).ba * 2.0 - 1.0;
// Long thin streaks along the stroke (v)
vec2 pLong = vec2( 0.5, 0.05 );
float pStreak = textureGrad( paintPattern, pUv * pLong, pDx * pLong, pDy * pLong ).b * 2.0 - 1.0;
// 17 cm wide passes of the roller with wobbly, overlapping edges
float pPass = ( pUv.x + 0.05 * pBlotch.x ) / 0.17;
float pLap = smoothstep( 0.36, 0.5, abs( fract( pPass ) - 0.5 ) );
float pLoad = fract( sin( floor( pPass ) * 12.99 ) * 43.76 );
float pThin = saturate( 0.28 * pLoad + 0.5 * pStreak + 0.75 * pBlotch.y + 0.35 * pPeel.y + 0.05 - 0.5 * pLap );
pThin = smoothstep( 0.12, 0.8, pThin );
float pLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
// Primer showing through: light under dark paint, dark under light paint
vec3 pPrimer = mix( vec3( 0.34, 0.33, 0.31 ), vec3( 0.2, 0.19, 0.18 ), smoothstep( 0.1, 0.4, pLum ) );
diffuseColor.rgb *= 1.0 - 0.28 * pLap;
diffuseColor.rgb = mix( diffuseColor.rgb, pPrimer, 0.75 * pThin );
diffuseColor.rgb *= 1.0 + 0.3 * pPeel.x;
normal = normalize( normal + ( pT * pPeel.x + pB * pPeel.y ) * 0.32 );
roughnessFactor = mix( 0.72, 0.95, pThin );
`,
  [FIND_LOOK.rusty]: RUST,
  [FIND_LOOK.dusty]: /* glsl */ `
${RUST}
float rDust = saturate( 0.56 + 0.4 * saturate( vPaintNormal.y ) + 0.3 * rMid + 0.12 * rFine.x );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.31, 0.26, 0.19 ), rDust );
roughnessFactor = 1.0;
`,
  [FIND_LOOK.primer]: /* glsl */ `
float rBig = textureGrad( paintPattern, pUv * 0.13, pDx * 0.13, pDy * 0.13 ).b * 2.0 - 1.0;
float rFine = textureGrad( paintPattern, pUv * 1.4, pDx * 1.4, pDy * 1.4 ).a * 2.0 - 1.0;
// Grey primer, filler where the rust used to be
diffuseColor.rgb = mix( vec3( 0.21, 0.22, 0.23 ), vec3( 0.36, 0.29, 0.21 ), smoothstep( 0.22, 0.32, rBig + 0.15 * rFine ) );
diffuseColor.rgb *= 1.0 + 0.08 * rFine;
`,
  [FIND_LOOK.restored]: /* glsl */ `
float rEdge = max( fwidth( vPaintPos.y ), 0.0015 );
float rUp = smoothstep( -rEdge, rEdge, vPaintPos.y - 0.545 );
float rLine = rUp * ( 1.0 - smoothstep( -rEdge, rEdge, vPaintPos.y - 0.57 ) );
diffuseColor.rgb = mix( vec3( 0.74, 0.68, 0.53 ), diffuseColor.rgb, rUp );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.38, 0.08 ), rLine );
paintSpecular = vec3( 0.05 ) + vec3( 0.4, 0.25, 0.06 ) * rLine;
`,
};

const FINISH_PARAMS: Record<PaintLook, { roughness: number; metalness: number; env: number } | null> = {
  // Acrylic: gloss tuned per colour, see applyCarPaint
  [PAINT_FINISH.acrylic]: null,
  [PAINT_FINISH.metallic]: { roughness: 0.3, metalness: 0.45, env: 0.9 },
  [PAINT_FINISH.pearl]: { roughness: 0.28, metalness: 0.15, env: 0.8 },
  [PAINT_FINISH.roller]: { roughness: 0.85, metalness: 0, env: 0.35 },
  [FIND_LOOK.dusty]: { roughness: 1, metalness: 0, env: 0.15 },
  [FIND_LOOK.rusty]: { roughness: 0.9, metalness: 0, env: 0.3 },
  [FIND_LOOK.primer]: { roughness: 0.92, metalness: 0, env: 0.3 },
  [FIND_LOOK.restored]: { roughness: 0.26, metalness: 0.12, env: 0.8 },
};

function setFinish(mat: THREE.MeshStandardMaterial, finish: PaintLook): void {
  if (mat.userData.paintFinish === finish) return;
  mat.userData.paintFinish = finish;
  mat.customProgramCacheKey = () => `car-paint-${finish}`;
  // Runs for acrylic too: three keeps only the uniforms of the last variant it compiled for a material,
  // so every variant has to carry the texture or switching back to an earlier finish would lose it
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.paintPattern = { value: getPaintPattern() };
    if (finish === PAINT_FINISH.acrylic) return;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${COMMON_MAIN}\n${FINISH_MAIN[finish]}`)
      .replace(
        '#include <lights_physical_fragment>',
        '#include <lights_physical_fragment>\nmaterial.specularColor = min( material.specularColor + paintSpecular, 1.0 );'
      );
  };
  mat.needsUpdate = true;
}

/** Paint a material in place: colour, finish and the gloss that goes with them */
export function applyCarPaint(mat: THREE.MeshStandardMaterial, color: THREE.Color, finish: PaintLook): void {
  setFinish(mat, finish);
  mat.color.copy(color);
  const params = FINISH_PARAMS[finish];
  if (params) {
    mat.roughness = params.roughness;
    mat.metalness = params.metalness;
    mat.envMapIntensity = params.env;
    return;
  }
  const isLightPaint = color.r * 0.3 + color.g * 0.59 + color.b * 0.11 > 0.55;
  mat.roughness = isLightPaint ? 0.44 : 0.34;
  mat.metalness = isLightPaint ? 0.14 : 0.26;
  mat.envMapIntensity = isLightPaint ? 0.55 : 0.7;
}
