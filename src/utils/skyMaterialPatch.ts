import * as THREE from 'three';
import { HALL } from '../types';
import { NOON_FILL, TONE_TOE } from './dayCycle';
import { RT_AROUND, RT_AROUND_CUBE, RT_AROUND_GLSL } from './rtAround';
import { NIGHT_LIGHTS, NIGHT_PARS, NIGHT_UNIFORMS } from './nightLight';

/**
 * Global patch of three.js' lit-material shaders (r169), applied once at import, before anything compiles.
 * It reaches every MeshStandard/Physical/Lambert/Phong material without touching the components that
 * own them:
 *
 * 1. Reflections (envMap) come from the sky, but inside the hall they are replaced by a small analytic
 *    "studio" (ceiling + soft side panels): the hall is lit by its lamps, not by the sky.
 * 2. The sky's ambient light is weaker inside the hall and loses most of its tint.
 * 3. Moving cloud shadows attenuate the directional light, and its own shadows fade out where their map ends.
 * 4. After dark the nearest street lamps and headlights light everything around them (nightLight.ts).
 *
 * 5. In Ray Tracing mode materials say how much they mirror (`rtMirror`, 0..1) in the alpha of the picture, for
 *    ssrPass.ts; the pavement sets it (paveTexture.ts), the window panes (facades.ts), and the puddles on materials with
 *    the define WET_GROUND (WeatherEffects.tsx) do here.
 * 6. In Ray Tracing mode smooth things mirror the real surroundings (rtAround.ts) instead of 1.
 * 7. Tone mapping keeps more of the dark tones (TONE_TOE in dayCycle.ts).
 *
 * The shared uniforms are added to ShaderLib, whose uniforms three clones per material. Typed arrays
 * are passed by reference by that clone, and the shadow texture clones to itself, so all materials read
 * the live values without per-material updates.
 */

/** x, z: centre of the shadow square (m, world), y: 1 / side length, w: strength (0 = off) */
export const CLOUD_SHADOW_PARAMS = new Float32Array(4);

/** One small target for the whole session; written by the cloud renderer */
export const CLOUD_SHADOW_TARGET = new THREE.WebGLRenderTarget(128, 128, { depthBuffer: false });
// cloneUniforms() drops render target textures and copies all others: opt out of both, so every
// material samples this very texture
CLOUD_SHADOW_TARGET.texture.isRenderTargetTexture = false;
// Version 0 = nothing to upload from the CPU (the constructor's internal clone bumps it)
CLOUD_SHADOW_TARGET.texture.version = 0;
CLOUD_SHADOW_TARGET.texture.clone = () => CLOUD_SHADOW_TARGET.texture;

/** Ray Tracing mode: on (0 / 1), wetness of the ground 0..1, sky light left to materials that get the global reflections */
export const RT_PARAMS = new Float32Array([0, 0, 1, 0]);

/** Share of a puddle's mirroring that wet ground has between the puddles: a sheen, no picture. GLSL */
export const WET_FILM = '0.06';

/** The hall has its own lamps: of the daylight outside it gets as much as when these were set (0.83 at noon). GLSL */
const HALL_SKY = (0.83 / NOON_FILL).toFixed(3);

const PATCH_FLAG = '__halaSkyPatch';

const HALL_FN = /* glsl */ `
#ifndef SKY_HALL_FN
#define SKY_HALL_FN
// 1 inside the hall, 0 outdoors, with a soft edge just behind the gate wall (x = 0)
float skyHallMask( vec3 viewPosition ) {
	vec3 w = cameraPosition + ( vec4( viewPosition, 0.0 ) * viewMatrix ).xyz;
	vec2 inZ = step( vec2( - 0.05, w.z ), vec2( w.z, ${(HALL.WIDTH + 0.05).toFixed(2)} ) );
	vec2 inY = step( vec2( - 0.4, w.y ), vec2( w.y, ${(HALL.HEIGHT + 0.5).toFixed(2)} ) );
	return smoothstep( - 1.2, 2.2, w.x ) * step( w.x, ${(HALL.LENGTH + 0.05).toFixed(2)} ) * inZ.x * inZ.y * inY.x * inY.y;
}
// Neutral soft-box lighting: bright ceiling, two long side panels, dim floor
vec3 skyHallStudio( vec3 d, float roughness ) {
	float s = 0.05 + 0.6 * roughness;
	float ceiling = smoothstep( 0.5 - s, 0.5 + s, d.y );
	float side = smoothstep( 0.45 - s, 0.45 + s, abs( d.z ) ) * smoothstep( - 0.3 - s, - 0.1 + s, d.y );
	float ends = smoothstep( 0.45 - s, 0.45 + s, abs( d.x ) ) * smoothstep( - 0.3 - s, - 0.1 + s, d.y );
	vec3 walls = vec3( 0.7, 0.71, 0.72 ) * side + mix( vec3( 0.55, 0.57, 0.6 ), vec3( 0.65, 0.62, 0.58 ), step( d.x, 0.0 ) ) * ends * ( 1.0 - side );
	vec3 floorCol = vec3( 0.13, 0.16, 0.2 );
	return mix( mix( floorCol, walls, clamp( side + ends, 0.0, 1.0 ) ), vec3( 0.93, 1.0, 1.1 ), ceiling );
}
#endif
`;

const PUDDLES = /* glsl */ `
// hollow: 0..1, mean 0.5. Puddles fill up late in the rain and shrink first when it dries
float rtPuddle( float hollow ) {
	float level = mix( 0.8, 0.63, rtParams.y );
	return smoothstep( level, level + 0.08, hollow ) * smoothstep( 0.3, 0.7, rtParams.y );
}
#ifdef WET_GROUND
float rtHash( vec2 p ) {
	vec3 q = fract( mod( p, 512.0 ).xyx * 0.1031 );
	q += dot( q, q.yzx + 33.33 );
	return fract( ( q.x + q.y ) * q.z );
}
float rtNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p );
	f *= f * ( 3.0 - 2.0 * f );
	return mix( mix( rtHash( i ), rtHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( rtHash( i + vec2( 0.0, 1.0 ) ), rtHash( i + 1.0 ), f.x ), f.y );
}
#endif
`;

/** Only what lies flat under the open sky gets wet */
const MIRROR = /* glsl */ `
	if ( rtParams.y > 0.0 ) {
		#ifdef WET_GROUND
			vec2 rtAt = ( cameraPosition + ( vec4( geometryPosition, 0.0 ) * viewMatrix ).xyz ).xz;
			rtMirror = max( rtMirror, 0.85 * rtParams.y * mix( ${WET_FILM}, 1.0, rtPuddle( rtNoise( rtAt * 0.22 ) * 0.7 + rtNoise( rtAt * 0.9 ) * 0.3 ) ) );
		#endif
		rtMirror *= smoothstep( 0.8, 0.95, ( vec4( nonPerturbedNormal, 0.0 ) * viewMatrix ).y ) * ( 1.0 - skyHallMask( geometryPosition ) );
	}
`;

function replaceOnce(src: string, from: string, to: string): string {
  if (!src.includes(from)) {
    console.warn('skyMaterialPatch: three.js shader chunk changed, skipping:', from.slice(0, 60));
    return src;
  }
  return src.replace(from, to);
}

function applyPatch(): void {
  const chunks = THREE.ShaderChunk as unknown as Record<string, unknown> & typeof THREE.ShaderChunk;
  if (chunks[PATCH_FLAG]) return; // hot reload
  chunks[PATCH_FLAG] = true;

  let env = HALL_FN + RT_AROUND_GLSL + chunks.envmap_physical_pars_fragment;
  env = replaceOnce(
    env,
    'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );',
    `float hallMask = skyHallMask( - vViewPosition );
			vec4 envMapColor = vec4( 0.0 );
			if ( hallMask < 0.999 ) envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );
			envMapColor.rgb = mix( envMapColor.rgb, skyHallStudio( worldNormal, 1.0 ), hallMask );`
  );
  env = replaceOnce(
    env,
    'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );',
    `float hallMask = skyHallMask( - vViewPosition );
			vec4 envMapColor = vec4( 0.0 );
			if ( hallMask < 0.999 ) envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );
			envMapColor.rgb = mix( envMapColor.rgb, skyHallStudio( reflectVec, roughness ), hallMask );
			if ( rtAround.w > 0.0 ) {
				vec3 rtPlace = cameraPosition - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz;
				float rtSmooth = smoothstep( 0.75, 0.4, roughness ) * ( 1.0 - smoothstep( 40.0, 90.0, distance( rtPlace, rtAround.xyz ) ) );
				if ( rtSmooth > 0.0 ) envMapColor.rgb = mix( envMapColor.rgb, 1.35 * rtAroundAt( rtPlace, reflectVec, roughness * 7.0 ), rtSmooth );
			}`
  );
  chunks.envmap_physical_pars_fragment = env;

  chunks.lights_pars_begin =
    HALL_FN +
    RT_AROUND_GLSL +
    NIGHT_PARS +
    'uniform vec4 rtParams;\n' +
    PUDDLES +
    /* glsl */ `
// 1 well inside the sun's shadow map, 0 at its edge
float skyShadowEdge( vec2 uv ) {
	vec2 e = abs( uv - 0.5 );
	return 1.0 - smoothstep( 0.41, 0.5, max( e.x, e.y ) );
}
uniform vec4 cloudShadowParams;
uniform sampler2D cloudShadowMap;
float skyCloudShadow( vec3 viewPosition ) {
	if ( cloudShadowParams.w <= 0.0 ) return 1.0;
	vec3 w = cameraPosition + ( vec4( viewPosition, 0.0 ) * viewMatrix ).xyz;
	vec2 uv = ( w.xz - cloudShadowParams.xz ) * cloudShadowParams.y;
	float edge = smoothstep( 0.5, 0.4, max( abs( uv.x ), abs( uv.y ) ) );
	return mix( 1.0, texture2D( cloudShadowMap, uv + 0.5 ).r, cloudShadowParams.w * edge );
}
` +
    chunks.lights_pars_begin;

  let lights = chunks.lights_fragment_begin as string;
  lights = replaceOnce(
    lights,
    'getDirectionalLightInfo( directionalLight, directLight );',
    'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= skyCloudShadow( geometryPosition );'
  );
  // Where the shadow map ends the shadows fade out instead of being cut along a line
  lights = replaceOnce(
    lights,
    'directionalLightShadow.shadowIntensity',
    'directionalLightShadow.shadowIntensity * skyShadowEdge( vDirectionalShadowCoord[ i ].xy )'
  );
  lights = replaceOnce(
    lights,
    'irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );',
    `vec3 skyFill = getLightProbeIrradiance( lightProbe, geometryNormal );
		#if defined( STANDARD ) && defined( USE_ENVMAP )
			skyFill *= rtParams.z;
		#endif
		float hallFill = skyHallMask( geometryPosition );
		irradiance += mix( skyFill, dot( skyFill, vec3( 0.2126, 0.7152, 0.0722 ) ) * vec3( 1.0, 0.99, 0.97 ), 0.85 * hallFill ) * mix( 1.0, ${HALL_SKY}, hallFill );`
  );
  lights = replaceOnce(lights, '#if defined( RE_IndirectDiffuse )', `${NIGHT_LIGHTS}\n${MIRROR}\n#if defined( RE_IndirectDiffuse )`);
  chunks.lights_fragment_begin = lights;

  chunks.tonemapping_pars_fragment = replaceOnce(chunks.tonemapping_pars_fragment, 'color -= offset;', `color -= ${TONE_TOE.toFixed(2)} * offset;`);

  chunks.common = `${chunks.common}\nfloat rtMirror = 0.0;\n`;
  chunks.opaque_fragment = replaceOnce(chunks.opaque_fragment, 'diffuseColor.a = 1.0;', 'diffuseColor.a = 1.0 - clamp( rtMirror, 0.0, 0.98 );');

  for (const name of ['standard', 'physical', 'lambert', 'phong', 'toon'] as const) {
    const uniforms = THREE.ShaderLib[name].uniforms as Record<string, THREE.IUniform>;
    uniforms.cloudShadowParams = { value: CLOUD_SHADOW_PARAMS };
    uniforms.cloudShadowMap = { value: CLOUD_SHADOW_TARGET.texture };
    uniforms.rtParams = { value: RT_PARAMS };
    uniforms.rtAround = { value: RT_AROUND };
    uniforms.rtAroundMap = { value: RT_AROUND_CUBE.texture };
    for (const [key, u] of Object.entries(NIGHT_UNIFORMS)) uniforms[key] = { value: u.value };
  }
}

applyPatch();
