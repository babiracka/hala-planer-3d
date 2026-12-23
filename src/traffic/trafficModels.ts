import * as THREE from 'three';

export interface TrafficModel {
  /** Without the mirrors (m) */
  width: number;
  length: number;
  /** How many of them there are, against the others */
  share: number;
}

/**
 * The cars in public/models/traffic-cars.bin, in the same order (scripts/assetto/traffic.mjs prints the sizes;
 * the widths of the Tesla, the R8, the Ducato and the lorry are corrected by hand).
 * Every player has to pick the same car from the same number, so this table does not wait for the file.
 */
export const MODELS: readonly TrafficModel[] = [
  { width: 1.76, length: 4.2, share: 6 }, // VW Golf
  { width: 1.57, length: 2.57, share: 3 }, // Smart Fortwo
  { width: 1.77, length: 4.67, share: 6 }, // Toyota Corolla
  { width: 1.8, length: 4.73, share: 4 }, // Audi A6
  { width: 1.8, length: 4.6, share: 4 }, // Audi S4 Avant
  { width: 1.81, length: 4.69, share: 3 }, // Mercedes E63
  { width: 1.92, length: 4.69, share: 3 }, // Tesla Model Y
  { width: 1.85, length: 4.74, share: 1.5 }, // Porsche Panamera
  { width: 1.79, length: 4.37, share: 1 }, // Porsche 911 Targa
  { width: 1.94, length: 4.71, share: 0.7 }, // Audi R8
  { width: 1.91, length: 4.71, share: 4 }, // Audi Q5
  { width: 1.85, length: 4.78, share: 2 }, // Toyota Land Cruiser
  { width: 1.98, length: 5.38, share: 4 }, // Fiat Ducato
  { width: 2.1, length: 6.22, share: 2 }, // lorry
];
export const COLORS = ['#d9dce0', '#e9e9e6', '#8d949c', '#4b525b', '#363b43', '#7d1f22', '#24406e', '#3f5a4a', '#9b8f7a', '#b5552a'] as const;

const total = MODELS.reduce((s, m) => s + m.share, 0);

/** 0-1 -> model */
export function pickModel(r: number): number {
  let left = r * total;
  const i = MODELS.findIndex((m) => (left -= m.share) < 0);
  return i < 0 ? 0 : i;
}

// Simple shapes, for the trams and the street furniture too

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

/** A pair of lamps, 1 m either side of the middle: scaled to fit */
export function lampGeometry(): THREE.BufferGeometry {
  return merged([1, -1].map((s) => painted(new THREE.BoxGeometry(0.42, 0.13, 0.05).translate(s, 0, 0), '#ffffff')));
}
