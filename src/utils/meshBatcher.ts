import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type BatchPart =
  | {
      type: 'box';
      args: [number, number, number];
      pos: [number, number, number];
      rot?: [number, number, number];
      color?: string;
    }
  | {
      type: 'cylinder';
      args: [number, number, number, number?];
      pos: [number, number, number];
      rot?: [number, number, number];
      color?: string;
    };

const geometryBatchCache = new Map<string, THREE.BufferGeometry>();

/**
 * Merges an array of static boxes & cylinders into a single cached THREE.BufferGeometry
 * with optional per-part vertex colors. Collapses 20–45 sub-meshes into 1 GPU draw call.
 */
export function getMergedGeometry(
  cacheKey: string,
  parts: BatchPart[],
  withVertexColors = true
): THREE.BufferGeometry {
  const cached = geometryBatchCache.get(cacheKey);
  if (cached) return cached;

  const built: THREE.BufferGeometry[] = [];
  const tmpColor = new THREE.Color();
  const matrix = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);

  for (const p of parts) {
    const raw =
      p.type === 'box'
        ? new THREE.BoxGeometry(p.args[0], p.args[1], p.args[2])
        : new THREE.CylinderGeometry(p.args[0], p.args[1], p.args[2], p.args[3] ?? 12);

    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();

    pos.set(p.pos[0], p.pos[1], p.pos[2]);
    if (p.rot) {
      euler.set(p.rot[0], p.rot[1], p.rot[2]);
      quat.setFromEuler(euler);
    } else {
      quat.identity();
    }
    matrix.compose(pos, quat, one);
    g.applyMatrix4(matrix);

    if (withVertexColors) {
      tmpColor.set(p.color ?? '#ffffff');
      const count = g.attributes.position.count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        colors[i * 3] = tmpColor.r;
        colors[i * 3 + 1] = tmpColor.g;
        colors[i * 3 + 2] = tmpColor.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }

    built.push(g);
  }

  const merged = mergeGeometries(built, false);
  for (const g of built) g.dispose();

  if (!merged) {
    throw new Error(`Failed to merge geometry batch: ${cacheKey}`);
  }
  merged.computeBoundingSphere();
  geometryBatchCache.set(cacheKey, merged);
  return merged;
}
