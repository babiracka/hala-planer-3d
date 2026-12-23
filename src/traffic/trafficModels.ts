import * as THREE from 'three';

/** Four plain cars out of a few boxes each; the paint is white and takes the instance's colour */
export interface TrafficModel {
  width: number;
  length: number;
  /** Lamps: height, and how far out from the middle (m) */
  lampY: number;
  tailY: number;
  lampX: number;
}

export const MODELS: readonly TrafficModel[] = [
  { width: 1.74, length: 3.95, lampY: 0.68, tailY: 0.86, lampX: 0.64 }, // hatchback
  { width: 1.8, length: 4.6, lampY: 0.66, tailY: 0.8, lampX: 0.66 }, // saloon
  { width: 1.88, length: 4.5, lampY: 0.82, tailY: 0.98, lampX: 0.7 }, // SUV
  { width: 1.98, length: 5.3, lampY: 0.8, tailY: 1.0, lampX: 0.78 }, // van
];
export const COLORS = ['#d9dce0', '#e9e9e6', '#8d949c', '#2c3036', '#1e2126', '#7d1f22', '#24406e', '#3f5a4a', '#9b8f7a', '#b5552a'] as const;

const PAINT = '#ffffff';
const GLASS = '#1b242c';
const TRIM = '#25272a';

/** Side view of every body: outline points [z from the middle, y], front first, and the cabin's glass */
const SHAPES: ReadonlyArray<{ body: number[][]; cabin: number[][]; roof: number[][]; wheel: number; axle: number }> = [
  { body: [[1.95, 0.32], [1.97, 0.68], [1.75, 0.82], [0.95, 0.95], [-1.9, 1.0], [-1.97, 0.6], [-1.92, 0.32]], cabin: [[1.0, 0.94], [0.25, 1.42], [-1.45, 1.44], [-1.88, 0.98]], roof: [[0.25, 1.42], [0.1, 1.48], [-1.35, 1.49], [-1.45, 1.44]], wheel: 0.31, axle: 1.25 },
  { body: [[2.27, 0.32], [2.3, 0.66], [2.05, 0.8], [1.05, 0.92], [-1.5, 0.98], [-2.25, 0.96], [-2.3, 0.6], [-2.24, 0.32]], cabin: [[1.05, 0.91], [0.3, 1.38], [-1.0, 1.4], [-1.75, 0.97]], roof: [[0.3, 1.38], [0.12, 1.44], [-0.85, 1.45], [-1.0, 1.4]], wheel: 0.32, axle: 1.4 },
  { body: [[2.2, 0.42], [2.25, 0.86], [2.0, 1.0], [1.1, 1.08], [-2.15, 1.14], [-2.25, 0.7], [-2.18, 0.42]], cabin: [[1.12, 1.07], [0.45, 1.6], [-1.75, 1.63], [-2.12, 1.13]], roof: [[0.45, 1.6], [0.3, 1.67], [-1.65, 1.7], [-1.75, 1.63]], wheel: 0.36, axle: 1.36 },
  { body: [[2.6, 0.4], [2.65, 0.85], [2.4, 1.05], [1.75, 1.2], [1.0, 1.2], [1.0, 1.98], [0.8, 2.08], [-2.55, 2.1], [-2.65, 1.9], [-2.62, 0.4]], cabin: [[1.8, 1.19], [1.05, 1.92], [0.2, 1.92], [0.2, 1.19]], roof: [[1.05, 1.92], [0.85, 2.06], [0.2, 2.06], [0.2, 1.92]], wheel: 0.35, axle: 1.68 },
];

export function painted(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const n = flat.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return flat;
}

/** Side view pulled out to a width */
export function slab(outline: number[][], width: number, color: string): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(-z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  return painted(g.translate(0, 0, -width / 2).rotateY(Math.PI / 2), color);
}

export function merged(parts: THREE.BufferGeometry[], names = ['position', 'normal', 'color']): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of names) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const all = new Float32Array(arrays.reduce((s, a) => s + a.length, 0));
    let o = 0;
    for (const a of arrays) { all.set(a, o); o += a.length; }
    g.setAttribute(name, new THREE.BufferAttribute(all, parts[0].getAttribute(name).itemSize));
  }
  parts.forEach((p) => p.dispose());
  return g;
}

export function bodyGeometry(m: number): THREE.BufferGeometry {
  const { width, length } = MODELS[m];
  const { body, cabin, roof, wheel, axle } = SHAPES[m];
  const parts = [
    slab(body, width, PAINT),
    slab(cabin, width * 0.86, GLASS),
    slab(roof, width * 0.84, PAINT),
    painted(new THREE.BoxGeometry(width * 0.96, 0.2, length * 0.985).translate(0, 0.36, 0), TRIM),
  ];
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    parts.push(painted(new THREE.CylinderGeometry(wheel, wheel, 0.22, 10).rotateZ(Math.PI / 2).translate(sx * (width / 2 - 0.09), wheel, sz * axle), '#141516'));
    parts.push(painted(new THREE.CylinderGeometry(wheel * 0.6, wheel * 0.6, 0.23, 8).rotateZ(Math.PI / 2).translate(sx * (width / 2 - 0.085), wheel, sz * axle), '#8b9096'));
  }
  return merged(parts);
}

/** A pair of lamps, 1 m either side of the middle: scaled to fit each model */
export function lampGeometry(): THREE.BufferGeometry {
  return merged([1, -1].map((s) => painted(new THREE.BoxGeometry(0.42, 0.13, 0.05).translate(s, 0, 0), PAINT)));
}
