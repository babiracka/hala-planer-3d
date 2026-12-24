import * as THREE from 'three';
import type { LodReply, LodRequest } from './meshLodWorker';

/**
 * Simpler versions of detailed models for drawing them from a distance. A level is only a shorter index list over
 * the same vertices, swapped in for the draw call: materials, picking, damage and stickers keep the full model, and
 * every camera (mirrors, floor reflection) gets the level it needs.
 */

/** How far a level may stray from the full shape (m) */
const ERRORS = [0.006, 0.016, 0.045];
/** ... and how much of that may show on screen (px) */
const MAX_PIXELS = 0.9;
/** Not worth a level below this (triangles) */
const MIN_TRIANGLES = 300;

interface Level {
  error: number;
  index: THREE.BufferAttribute;
}

/** From the finest to the coarsest; empty while the worker is busy with it */
const levelsOf = new WeakMap<THREE.BufferGeometry, Level[]>();
const waiting = new Map<number, THREE.BufferGeometry>();
let worker: Worker | null = null;
let nextId = 0;

function receive(e: MessageEvent<LodReply>): void {
  const { id, levels } = e.data;
  const geometry = waiting.get(id);
  waiting.delete(id);
  if (!geometry) return;
  const wide = geometry.attributes.position.count > 65535;
  const out: Level[] = [];
  let last = geometry.index ? geometry.index.count : geometry.attributes.position.count;
  levels.forEach((list, i) => {
    // An empty list would make a thin part vanish, a hardly shorter one only costs memory
    if (list.length === 0 || list.length > last * 0.8) return;
    last = list.length;
    out.push({ error: ERRORS[i], index: new THREE.BufferAttribute(wide ? list : new Uint16Array(list), 1) });
  });
  levelsOf.set(geometry, out);
}

function plainCopy(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array {
  const out = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) {
    out[i * 3] = a.getX(i);
    out[i * 3 + 1] = a.getY(i);
    out[i * 3 + 2] = a.getZ(i);
  }
  return out;
}

function request(geometry: THREE.BufferGeometry): void {
  const pos = geometry.attributes.position;
  const count = geometry.index ? geometry.index.count : pos.count;
  if (levelsOf.has(geometry) || !geometry.attributes.normal || count < MIN_TRIANGLES * 3) return;
  levelsOf.set(geometry, []);
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  if (!worker) {
    worker = new Worker(new URL('./meshLodWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = receive;
  }
  const position = plainCopy(pos);
  const normal = plainCopy(geometry.attributes.normal);
  const index = geometry.index ? Uint32Array.from(geometry.index.array) : Uint32Array.from({ length: count }, (_, i) => i);
  const id = nextId++;
  waiting.set(id, geometry);
  const msg: LodRequest = { id, position, normal, index, errors: ERRORS };
  worker.postMessage(msg, [position.buffer, normal.buffer, index.buffer]);
}

const at = new THREE.Vector3();
const viewport = new THREE.Vector4();
/** One draw call at a time: the full index of the geometry being drawn */
let full: THREE.BufferAttribute | null = null;
let swapped = false;

function swap(geometry: THREE.BufferGeometry, level: Level): void {
  full = geometry.index;
  swapped = true;
  geometry.index = level.index;
}

function putBack(geometry: THREE.BufferGeometry): void {
  if (!swapped) return;
  geometry.index = full;
  swapped = false;
  full = null;
}

function before(this: THREE.Object3D, renderer: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera, geometry: THREE.BufferGeometry): void {
  const levels = levelsOf.get(geometry);
  if (!levels?.length || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return;
  // To the near end of the part, not to its middle
  const { center, radius } = geometry.boundingSphere!;
  const distance = at.copy(center).applyMatrix4(this.matrixWorld).applyMatrix4(camera.matrixWorldInverse).length() - radius;
  if (distance <= 0) return;
  const pixelsPerMetre = (renderer.getCurrentViewport(viewport).w * camera.projectionMatrix.elements[5]) / 2 / distance;
  for (let i = levels.length - 1; i >= 0; i--) {
    if (levels[i].error * pixelsPerMetre > MAX_PIXELS) continue;
    swap(geometry, levels[i]);
    return;
  }
}

function after(this: THREE.Object3D, _r: THREE.WebGLRenderer, _s: THREE.Scene, _c: THREE.Camera, geometry: THREE.BufferGeometry): void {
  putBack(geometry);
}

/** Error of the level that casts the shadow: well below a texel of the shadow map (~7 cm) */
const SHADOW_ERROR = 0.016;

function beforeShadow(this: THREE.Object3D, _r: THREE.WebGLRenderer, _o: THREE.Object3D, _c: THREE.Camera, _s: THREE.Camera, geometry: THREE.BufferGeometry): void {
  const level = levelsOf.get(geometry)?.filter((l) => l.error <= SHADOW_ERROR).pop();
  if (level) swap(geometry, level);
}

function afterShadow(this: THREE.Object3D, _r: THREE.WebGLRenderer, _o: THREE.Object3D, _c: THREE.Camera, _s: THREE.Camera, geometry: THREE.BufferGeometry): void {
  putBack(geometry);
}

/** For meshes whose geometry is shared and never edited in place. A geometry given to the mesh later is drawn in full */
export function drawSimplerFromAfar(mesh: THREE.Mesh): void {
  request(mesh.geometry);
  mesh.onBeforeRender = before;
  mesh.onAfterRender = after;
  mesh.onBeforeShadow = beforeShadow;
  mesh.onAfterShadow = afterShadow;
}
