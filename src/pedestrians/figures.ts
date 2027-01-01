import * as THREE from 'three';
import { merged, painted } from '../traffic/trafficModels';

/**
 * The figures of people in the street: three bodies with parts that swing in the shader and take the colours of their
 * instance. Facing +Z, feet at 0. Lambert and no cast shadows: dozens of them walk about at once.
 */
/** What a part hangs on: nothing, thigh, shin, arm. Negative = the right one (-X) */
const [STILL, THIGH, SHIN, ARM] = [0, 1, 2, 3];
/** Whose colour: its own, or one of the instance's */
const [OWN, TOP, LEGS, SKIN, HAIR] = [0, 1, 2, 3, 4];
export const HIP = 0.9;
const KNEE = 0.48;
const SHOULDER = 1.4;

type V = readonly [number, number, number];
function part(g: THREE.BufferGeometry, limb: number, slot: number, color = '#ffffff'): THREE.BufferGeometry {
  const out = painted(g, color);
  const n = out.getAttribute('position').count;
  const a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a[i * 2] = limb; a[i * 2 + 1] = slot; }
  return out.setAttribute('part', new THREE.BufferAttribute(a, 2));
}
const ball = (r: number, x: number, y: number, z: number, s: V = [1, 1, 1]): THREE.BufferGeometry => new THREE.SphereGeometry(r, 9, 7).scale(...s).translate(x, y, z);
const tube = (r0: number, r1: number, top: number, bottom: number, x: number, z: number, flat = 1): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(r0, r1, top - bottom, 8, 1).scale(1, 1, flat).translate(x, (top + bottom) / 2, z);

/** `w`: width of the shoulders */
function limbs(w: number): THREE.BufferGeometry[] {
  return [1, -1].flatMap((s) => [
    part(tube(0.095, 0.07, HIP + 0.04, KNEE - 0.03, s * 0.095, 0), s * THIGH, LEGS),
    part(tube(0.068, 0.05, KNEE + 0.03, 0.07, s * 0.095, 0), s * SHIN, LEGS),
    part(new THREE.BoxGeometry(0.1, 0.085, 0.26).translate(s * 0.095, 0.043, 0.045), s * SHIN, OWN, '#26262a'),
    part(ball(0.068, s * w, SHOULDER - 0.01, 0), s * ARM, TOP),
    part(tube(0.06, 0.045, SHOULDER, 0.86, s * (w + 0.015), 0), s * ARM, TOP),
    part(ball(0.048, s * (w + 0.015), 0.81, 0.01), s * ARM, SKIN),
  ]);
}
const head = (): THREE.BufferGeometry[] => [
  part(tube(0.05, 0.055, 1.52, 1.4, 0, 0), STILL, SKIN),
  part(ball(0.112, 0, 1.63, 0.01, [0.92, 1.14, 1]), STILL, SKIN),
  part(ball(0.022, 0, 1.62, 0.12), STILL, SKIN),
];
const torso = (w: number): THREE.BufferGeometry[] => [
  part(tube(w - 0.02, 0.145, 1.44, 0.98, 0, 0, 0.68), STILL, TOP),
  part(ball(w - 0.02, 0, 1.43, 0, [1, 0.35, 0.68]), STILL, TOP),
  part(tube(0.147, 0.15, 1, 0.84, 0, 0, 0.72), STILL, LEGS),
];
const shortHair = (): THREE.BufferGeometry => part(new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.52).rotateX(-0.35).scale(0.96, 1.12, 1.03).translate(0, 1.645, 0), STILL, HAIR);

const NAMES = ['position', 'normal', 'color', 'part'];
/** As many as BODIES in pedestrianSim.ts */
export const bodies = (): THREE.BufferGeometry[] => [
  merged([...head(), ...torso(0.2), ...limbs(0.225), shortHair()], NAMES),
  // Long hair and a coat
  merged([
    ...head(), ...torso(0.175), ...limbs(0.198), shortHair(),
    part(ball(0.115, 0, 1.53, -0.045, [1, 1.5, 0.62]), STILL, HAIR),
    part(tube(0.15, 0.225, 1.02, 0.58, 0, 0, 0.9), STILL, TOP),
  ], NAMES),
  // Cap and a backpack
  merged([
    ...head(), ...torso(0.2), ...limbs(0.225), shortHair(),
    part(ball(0.126, 0, 1.685, 0, [0.96, 0.75, 1.03]), STILL, LEGS),
    part(new THREE.BoxGeometry(0.15, 0.015, 0.11).translate(0, 1.675, 0.155), STILL, LEGS),
    part(new THREE.BoxGeometry(0.28, 0.4, 0.15).translate(0, 1.22, -0.2), STILL, OWN, '#3a3f38'),
  ], NAMES),
];

/** Held in the raised right hand */
export function umbrella(): THREE.BufferGeometry {
  return merged([
    painted(new THREE.CylinderGeometry(0.012, 0.012, 0.95, 5).rotateX(-0.3).translate(-0.24, 1.66, 0.4), '#3a3a3a'),
    painted(new THREE.ConeGeometry(0.55, 0.24, 10, 1, true).rotateX(-0.12).translate(-0.2, 2.1, 0.22), '#ffffff'),
  ]);
}

const SWING = `
  attribute vec2 part;
  /** Phase of the step, its size (rad), right arm raised 0-1, limbs spread 0-1 */
  attribute vec4 pose;
  attribute vec3 topColor;
  attribute vec3 legsColor;
  attribute vec3 skinColor;
  attribute vec3 hairColor;
  vec3 aboutX(vec3 p, float a) { float s = sin(a), c = cos(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
  vec3 aboutZ(vec3 p, float a) { float s = sin(a), c = cos(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
  /** at = 1: a place, 0: a direction */
  vec3 swung(vec3 p, float at) {
    float limb = abs(part.x);
    if (limb < 0.5) return p;
    float side = sign(part.x);
    float phase = pose.x + (side < 0.0 ? PI : 0.0);
    if (limb > 2.5) {
      vec3 pivot = vec3(side * 0.2, ${SHOULDER.toFixed(2)}, 0.0) * at;
      float raised = side < 0.0 ? pose.z : 0.0;
      return aboutZ(aboutX(p - pivot, mix(-0.8 * pose.y * sin(phase), -1.2, raised)), side * (0.06 + 2.2 * pose.w)) + pivot;
    }
    if (limb > 1.5) {
      vec3 knee = vec3(0.0, ${KNEE.toFixed(2)}, 0.0) * at;
      p = aboutX(p - knee, pose.y * (0.15 + 1.5 * max(0.0, -cos(phase - 0.4)))) + knee;
    }
    vec3 hip = vec3(side * 0.095, ${HIP.toFixed(2)}, 0.0) * at;
    return aboutZ(aboutX(p - hip, pose.y * sin(phase)), side * 0.45 * pose.w) + hip;
  }`;

export function figureMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${SWING}`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        if (part.y > 3.5) vColor.rgb = hairColor;
        else if (part.y > 2.5) vColor.rgb = skinColor;
        else if (part.y > 1.5) vColor.rgb = legsColor;
        else if (part.y > 0.5) vColor.rgb = topColor;`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = swung(objectNormal, 0.0);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = swung(transformed, 1.0);');
  };
  m.customProgramCacheKey = () => 'pedestrians';
  return m;
}
