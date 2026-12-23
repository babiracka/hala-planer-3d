import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Bushes grow at the feet of trees: that puts them in woods, parks and avenues and keeps them off pitches and fields.
 * One instanced mesh per tile. One drives and walks through them, but a car that stops in one is stuck (qte/traps.ts).
 */
export interface Bush { x: number; y: number; z: number; size: number; turn: number }

const hash = (x: number, z: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** `lawn`: height of the ground, NaN where nothing grows */
export function bushesAround(trees: ReadonlyArray<readonly [number, number]>, lawn: (x: number, z: number) => number): Bush[] {
  const out: Bush[] = [];
  for (const [tx, tz] of trees) {
    const h = hash(tx, tz);
    if (h > 0.55) continue;
    const turn = h * 60;
    const away = 1.3 + hash(tz, tx) * 1.6;
    const [x, z] = [tx + Math.cos(turn) * away, tz + Math.sin(turn) * away];
    const y = lawn(x, z);
    // Clear of roads, pavements and walls all around
    if (Number.isNaN(y) || [[1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]].some(([dx, dz]) => Number.isNaN(lawn(x + dx, z + dz)))) continue;
    out.push({ x, y, z, size: 0.6 + hash(x, z) * 0.6, turn });
  }
  return out;
}

/** Bushes of the loaded tiles, in world coordinates */
const standing = new Set<{ x: number; z: number; bushes: readonly Bush[] }>();
const TILE_REACH = 260;

/** `x`, `z`: centre of the tile the bushes are placed from. Returns how to forget them */
export function plantBushes(x: number, z: number, bushes: readonly Bush[]): () => void {
  const tile = { x, z, bushes };
  standing.add(tile);
  return () => { standing.delete(tile); };
}

/** Is there a bush within `reach` of a point (m, from its leaves) */
export function bushNear(x: number, z: number, reach: number): boolean {
  for (const t of standing) {
    const [lx, lz] = [x - t.x, z - t.z];
    if (Math.abs(lx) > TILE_REACH || Math.abs(lz) > TILE_REACH) continue;
    if (t.bushes.some((b) => Math.hypot(b.x - lx, b.z - lz) < b.size * 0.9 + reach)) return true;
  }
  return false;
}

let shared: { geometry: THREE.BufferGeometry; material: THREE.Material } | null = null;

/** Four lumps of leaves about 1.1 m tall, in the style of the trees */
function look() {
  if (shared) return shared;
  const lump = (r: number, x: number, y: number, z: number, hex: string) => {
    const g = new THREE.IcosahedronGeometry(r, 0).rotateY(x * 9).rotateX(z * 5).scale(1, 0.8, 1).translate(x, y, z);
    const c = new THREE.Color(hex);
    const p = g.attributes.position;
    // Darker towards the ground, where little light gets in
    const color = Array.from({ length: p.count }, (_, i) => c.clone().multiplyScalar(0.55 + 0.5 * Math.min(1, Math.max(0, p.getY(i)))).toArray()).flat();
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const geometry = mergeGeometries([
    lump(0.75, 0, 0.45, 0, '#456f30'), lump(0.55, 0.65, 0.32, 0.2, '#568039'),
    lump(0.5, -0.5, 0.3, 0.42, '#4b762c'), lump(0.45, -0.15, 0.34, -0.62, '#5f8a40'),
  ])!;
  geometry.computeVertexNormals();
  shared = { geometry, material: new THREE.MeshLambertMaterial({ vertexColors: true }) };
  return shared;
}

export function bushMesh(bushes: readonly Bush[]): THREE.InstancedMesh | null {
  if (!bushes.length) return null;
  const { geometry, material } = look();
  const mesh = new THREE.InstancedMesh(geometry, material, bushes.length);
  const [m, p, q, s, c] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Color()];
  const up = new THREE.Vector3(0, 1, 0);
  bushes.forEach((b, i) => {
    mesh.setMatrixAt(i, m.compose(p.set(b.x, b.y - 0.08, b.z), q.setFromAxisAngle(up, b.turn), s.set(b.size, b.size * (0.8 + (b.turn % 1) * 0.4), b.size)));
    mesh.setColorAt(i, c.setScalar(0.8 + ((b.turn * 3) % 1) * 0.4));
  });
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.raycast = () => undefined;
  mesh.computeBoundingSphere();
  mesh.name = 'bushes';
  return mesh;
}
