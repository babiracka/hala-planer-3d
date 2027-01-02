import * as THREE from 'three';
import { detectMobileDevice } from './mobileControls';

/**
 * Light of the street lamps and headlights on whatever stands around: walls, cars, trees, posts, the road.
 *
 * No three.js lights: their number is compiled into every material. Instead the lit-material shaders get the few
 * nearest sources in fixed uniform arrays (skyMaterialPatch.ts), which every material shares by reference. By day the
 * counts are zero and it costs one comparison. No shadows: only the reach is cut short.
 *
 * Lamps count up to `NIGHT_PARAMS[0]` metres from the eye and fade out over the last part of the way, while the painted
 * patches of light on the ground (`fadeNear`) fade in, so that neither is seen to switch.
 */
const phone = typeof window !== 'undefined' && detectMobileDevice();
/** Phones keep to the headlights: they have never drawn light under the lamps */
export const MAX_LAMPS = phone ? 1 : 12;
export const MAX_BEAMS = phone ? 1 : 4;
/** No lamp lights anything beyond this (m) */
export const LAMP_RANGE = 22;

/** Reach from the eye (m), lamps, beams, level of the lamps */
export const NIGHT_PARAMS = new Float32Array(4);
/** Position in drawing coordinates, range */
export const LAMP_POS = new Float32Array(MAX_LAMPS * 4);
/** Linear colour x strength, height of the light over its foot */
export const LAMP_COLOR = new Float32Array(MAX_LAMPS * 4);
/** Between the headlights: position, range */
export const BEAM_POS = new Float32Array(MAX_BEAMS * 4);
/** Unit direction, strength */
export const BEAM_DIR = new Float32Array(MAX_BEAMS * 4);
/** 1 = the car stands in the hall */
export const BEAM_INSIDE = new Float32Array(MAX_BEAMS);

export const NIGHT_UNIFORMS: Record<string, THREE.IUniform> = {
  nightParams: { value: NIGHT_PARAMS },
  nightLampPos: { value: LAMP_POS },
  nightLampColor: { value: LAMP_COLOR },
  nightBeamPos: { value: BEAM_POS },
  nightBeamDir: { value: BEAM_DIR },
  nightBeamInside: { value: BEAM_INSIDE },
};

export const NIGHT_PARS = /* glsl */ `
uniform vec4 nightParams;
uniform vec4 nightLampPos[ ${MAX_LAMPS} ];
uniform vec4 nightLampColor[ ${MAX_LAMPS} ];
uniform vec4 nightBeamPos[ ${MAX_BEAMS} ];
uniform vec4 nightBeamDir[ ${MAX_BEAMS} ];
uniform float nightBeamInside[ ${MAX_BEAMS} ];
`;

/** Goes in after the directional lights of lights_fragment_begin, where everything RE_Direct needs is at hand */
export const NIGHT_LIGHTS = /* glsl */ `
#if defined( RE_Direct )
	if ( nightParams.y + nightParams.z > 0.0 ) {
		vec3 nightOffset = ( vec4( geometryPosition, 0.0 ) * viewMatrix ).xyz;
		float nightHall = skyHallMask( geometryPosition );
		float nightNear = nightParams.w * ( 1.0 - nightHall ) * ( 1.0 - smoothstep( 0.6 * nightParams.x, nightParams.x, length( geometryPosition ) ) );
		if ( nightNear > 0.0 ) {
			for ( int i = 0; i < ${MAX_LAMPS}; i ++ ) {
				if ( float( i ) >= nightParams.y ) break;
				vec4 lampAt = nightLampPos[ i ];
				vec4 lampColor = nightLampColor[ i ];
				vec3 toLamp = lampAt.xyz - cameraPosition - nightOffset;
				float d2 = dot( toLamp, toLamp );
				float window = 1.0 - d2 / ( lampAt.w * lampAt.w );
				if ( window <= 0.0 ) continue;
				vec3 dir = toLamp * inversesqrt( d2 );
				// Shades throw the light down; what lies well below the street is under a roof
				float shade = mix( 0.12, 1.0, smoothstep( 0.0, 0.45, dir.y ) ) * smoothstep( 4.0, 2.0, toLamp.y - lampColor.w );
				directLight.color = lampColor.rgb * ( nightNear * shade * window * window * lampColor.w * lampColor.w / ( d2 + 0.15 * lampColor.w * lampColor.w ) );
				directLight.direction = ( viewMatrix * vec4( dir, 0.0 ) ).xyz;
				directLight.visible = true;
				RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
			}
		}
		for ( int i = 0; i < ${MAX_BEAMS}; i ++ ) {
			if ( float( i ) >= nightParams.z ) break;
			vec4 beamAt = nightBeamPos[ i ];
			vec4 beam = nightBeamDir[ i ];
			vec3 ray = cameraPosition - beamAt.xyz + nightOffset;
			float ahead = dot( ray, beam.xyz );
			if ( ahead <= 0.05 || ahead >= beamAt.w ) continue;
			float d = length( ray );
			vec3 off = ray - beam.xyz * ahead;
			// Dipped beam: wide, with a sharp upper edge and a little stray light above it
			float side = 1.0 - smoothstep( 0.12, 0.8, length( off.xz ) / ahead );
			float cut = mix( 1.0, 0.05, smoothstep( - 0.012, 0.03, off.y / ahead ) );
			float window = 1.0 - ahead / beamAt.w;
			float same = 1.0 - abs( nightBeamInside[ i ] - nightHall );
			directLight.color = vec3( 1.0, 0.92, 0.78 ) * ( beam.w * same * side * cut * window * smoothstep( 0.0, 1.2, ahead ) / ( 1.0 + d * d * 0.006 ) );
			// Lifted, or the road, which it only grazes, would stay dark
			directLight.direction = normalize( ( viewMatrix * vec4( - ray / d + vec3( 0.0, 0.4, 0.0 ), 0.0 ) ).xyz );
			directLight.visible = true;
			RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
		}
	}
#endif
`;

const SOFT_FADE = 'diffuseColor.a = opacity * pow( diffuseColor.a / max( opacity, 0.0001 ), 2.2 );';

/**
 * For light that is added to the picture: patches, beams, halos. Adding comes before the tone mapping, where a fade drawn
 * for the screen ends in a hard rim. This is the same fade in linear light
 */
export function softLight<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(/#include <map(_particle)?_fragment>/, (chunk) => `${chunk}\n${SOFT_FADE}`);
  };
  m.customProgramCacheKey = () => 'soft-light';
  return m;
}

/** A painted patch of light that gives way to the real thing near the eye */
export function fadeNear<T extends THREE.MeshBasicMaterial>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.uniforms.nightParams = NIGHT_UNIFORMS.nightParams;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vNightEye;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvNightEye = mvPosition.xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vNightEye;\nuniform vec4 nightParams;')
      .replace('#include <map_fragment>', `#include <map_fragment>
  ${SOFT_FADE}
  if ( nightParams.y > 0.0 ) diffuseColor.a *= smoothstep( 0.6 * nightParams.x, nightParams.x, length( vNightEye ) );`);
  };
  m.customProgramCacheKey = () => 'night-patch';
  return m;
}
