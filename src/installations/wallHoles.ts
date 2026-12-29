import { useSyncExternalStore } from 'react';
import * as THREE from 'three';

/**
 * Holes in the walls of the hall. The walls stay whole: their materials leave out what lies inside a hole, so a change
 * of the holes is only a change of uniforms. Coordinates are those of the merged walls, which are the world's:
 * `renderOrigin` moves the scene, not them.
 */
export interface WallHole {
  x: number;
  y: number;
  z: number;
  /** Half of the size along each axis (m); across the wall it reaches out of it, for banners and trims */
  hx: number;
  hy: number;
  hz: number;
  /** Axis of a round hole, null = rectangular */
  round: 'x' | 'z' | null;
}

/** Phones have room for few uniforms. Holes above that are drawn as dark insets */
const MAX_HOLES = 32;

const at = Array.from({ length: MAX_HOLES }, () => new THREE.Vector4());
const size = Array.from({ length: MAX_HOLES }, () => new THREE.Vector4());
const uniforms = { hallHoleAt: { value: at }, hallHoleSize: { value: size }, hallHoleCount: { value: 0 } };

const holes = new Map<string, WallHole>();
let cut: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function write(): void {
  const first = [...holes].slice(0, MAX_HOLES);
  first.forEach(([, h], i) => {
    at[i].set(h.x, h.y, h.z, h.round === 'x' ? 1 : h.round === 'z' ? 2 : 0);
    size[i].set(h.hx, h.hy, h.hz, 0);
  });
  uniforms.hallHoleCount.value = first.length;
  cut = new Set(first.map(([id]) => id));
  listeners.forEach((l) => l());
}

export function cutHole(id: string, hole: WallHole): void {
  holes.set(id, hole);
  write();
}

export function fillHole(id: string): void {
  if (holes.delete(id)) write();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useIsCut = (id: string): boolean => useSyncExternalStore(subscribe, () => cut.has(id));

/** Near enough to see through a hole what InteriorCulling takes for hidden behind the wall */
export function isNearHole(x: number, z: number): boolean {
  for (const h of holes.values()) {
    const reach = 1.5 + 10 * Math.max(h.hy, Math.min(h.hx, h.hz)) + Math.max(h.hx, h.hz);
    if (Math.abs(h.x - x) < reach && Math.abs(h.z - z) < reach) return true;
  }
  return false;
}

function patch(s: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(s.uniforms, uniforms);
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vHallAt;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHallAt = position;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vHallAt;
uniform vec4 hallHoleAt[${MAX_HOLES}];
uniform vec4 hallHoleSize[${MAX_HOLES}];
uniform int hallHoleCount;`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
for (int i = 0; i < ${MAX_HOLES}; i++) {
  if (i >= hallHoleCount) break;
  vec3 q = abs(vHallAt - hallHoleAt[i].xyz) / hallHoleSize[i].xyz;
  if (max(q.x, max(q.y, q.z)) > 1.0) continue;
  float shape = hallHoleAt[i].w;
  if (shape < 0.5 || length(shape < 1.5 ? q.yz : q.xy) < 1.0) discard;
}`);
}

/** For materials of meshes whose vertices are in the coordinates of the hall */
export function withHoles<T extends THREE.MeshStandardMaterial>(material: T): T {
  material.onBeforeCompile = patch;
  return material;
}
