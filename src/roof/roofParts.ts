import * as THREE from 'three';
import type { ObjectKind } from '../types';
import { ROOFS, SOFT_TOP_DONOR } from './roof';

/**
 * Takes the moving roof out of a car's model. None of the GLBs has it as a mesh of its own, so its pieces are found
 * by where they are: first the loose islands of each material, then (the hard top's lining) single triangles.
 */

/** cloth = folds, window = winds down into the door, panel = slides behind the seats, rear = the RF's lifted back */
export type RoofRole = 'cloth' | 'window' | 'panel' | 'rear';

export interface RoofPart {
  role: RoofRole;
  geometry: THREE.BufferGeometry;
  /** null = body paint */
  material: THREE.Material | null;
}

/** Where the RF's roof panel ends and its lifted back begins (car space, m) */
const RF_SPLIT_Z = -0.585;

/** Role of an island of triangles by its box, null = it stays on the body, 'split' = part panel, part back */
function roleOf(kind: ObjectKind, name: string, b: THREE.Box3): RoofRole | 'split' | null {
  const { min, max } = b;
  if (kind === SOFT_TOP_DONOR) {
    if (/^(interior|mirror)/.test(name) || min.y < 0.79 || max.z > 0.085 || min.z < -1.2 || max.y < 0.9) return null;
    // Panes of the doors with their frames; everything else reaches over both sides or sits on the cloth
    const side = (min.x > 0.5 || max.x < -0.5) && max.y > 1 && max.z - min.z > 0.3;
    return side ? 'window' : 'cloth';
  }
  if (kind !== 'mazda_mx5_rf' || max.y < 1.1 || min.z < -1.55) return null;
  if (name === 'interior_21') return 'split';
  const inside = name.startsWith('interior');
  if (max.z < -0.5 && !inside) return 'rear';
  if (max.z < -0.125 && min.y > 1.08) return max.z > -0.5 ? 'panel' : 'rear';
  return null;
}

/** Moves the roof's triangles out of `g` (a geometry of the whole car) into `out` */
export function takeRoof(kind: ObjectKind, g: THREE.BufferGeometry, material: THREE.Material | null, out: RoofPart[]): void {
  if (!ROOFS[kind] || ROOFS[kind]!.borrowed) return;
  const pos = g.getAttribute('position');
  const count = g.index ? g.index.count : pos.count;
  const at = (i: number) => (g.index ? g.index.getX(i) : i);
  // Islands: vertices in one place are one, seams of the texture do not count
  const first = new Map<string, number>();
  const parent = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    const same = first.get(key);
    parent[i] = same ?? i;
    if (same === undefined) first.set(key, i);
  }
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i + 2 < count; i += 3) {
    const a = find(at(i));
    parent[find(at(i + 1))] = a;
    parent[find(at(i + 2))] = find(a);
  }
  const boxes = new Map<number, THREE.Box3>();
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const island = find(at(i));
    let box = boxes.get(island);
    if (!box) boxes.set(island, (box = new THREE.Box3()));
    box.expandByPoint(v.fromBufferAttribute(pos, at(i)));
  }
  const name = material?.name.toLowerCase() ?? '';
  const roles = new Map([...boxes].map(([island, box]) => [island, roleOf(kind, name, box)]));
  const body: number[] = [];
  const taken = new Map<RoofRole, number[]>();
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [at(i), at(i + 1), at(i + 2)];
    let role = roles.get(find(tri[0])) ?? null;
    if (role === 'split') role = Math.max(...tri.map((v) => pos.getZ(v))) > RF_SPLIT_Z + 0.01 ? 'panel' : 'rear';
    if (!role) { body.push(...tri); continue; }
    const list = taken.get(role);
    if (list) list.push(...tri);
    else taken.set(role, tri);
  }
  if (!taken.size) return;
  for (const [role, list] of taken) out.push({ role, geometry: compact(g, list), material });
  g.setIndex(body);
}

/** Geometry with only the vertices these triangles use: the cloth is moved vertex by vertex */
function compact(g: THREE.BufferGeometry, triangles: number[]): THREE.BufferGeometry {
  const used = new Map<number, number>();
  const index = triangles.map((v) => {
    let n = used.get(v);
    if (n === undefined) used.set(v, (n = used.size));
    return n;
  });
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) {
    const array = new Float32Array(used.size * attr.itemSize);
    for (const [from, to] of used) for (let k = 0; k < attr.itemSize; k++) array[to * attr.itemSize + k] = attr.getComponent(from, k);
    out.setAttribute(name, new THREE.BufferAttribute(array, attr.itemSize));
  }
  out.setIndex(index);
  return out;
}

/** Cloth like the folded roof in the models of the NA: the NB's is grey */
const darkened = new Map<THREE.Material, THREE.Material>();
function darken(source: THREE.Material): THREE.Material {
  let m = darkened.get(source);
  if (!m) {
    m = source.clone();
    (m as THREE.MeshStandardMaterial).color.set('#17181a');
    darkened.set(source, m);
  }
  return m;
}

/** The NB's roof for a car that has none */
export function borrowRoof(parts: readonly RoofPart[], [y, z]: [number, number]): RoofPart[] {
  return parts.map((p) => ({
    ...p,
    geometry: p.geometry.clone().translate(0, y, z),
    material: p.material && !p.material.transparent ? darken(p.material) : p.material,
  }));
}
