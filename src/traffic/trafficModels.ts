import * as THREE from 'three';
import { shareOf } from './popularity';
import { FLEET } from './trafficFleet';

export interface TrafficModel {
  /** Without the mirrors (m) */
  width: number;
  length: number;
  /** How many of them there are, against the others (popularity.ts) */
  share: number;
}

/**
 * The cars in public/models/traffic-cars.bin. Every player has to pick the same car from the same number, so this
 * table does not wait for the file.
 */
export const MODELS: readonly TrafficModel[] = FLEET.map(({ id, width, length }) => ({ width, length, share: shareOf(id) }));
export const COLORS = ['#d9dce0', '#e9e9e6', '#8d949c', '#4b525b', '#363b43', '#7d1f22', '#24406e', '#3f5a4a', '#9b8f7a', '#b5552a'] as const;

/** Lorries and buses longer than this (m) need room */
const LONG = 7;
const sum = (list: readonly TrafficModel[]) => list.reduce((s, m) => s + m.share, 0);
const total = sum(MODELS);
const totalShort = sum(MODELS.filter((m) => m.length < LONG));

/** 0-1 -> model. `long`: may it be a lorry or a bus */
export function pickModel(r: number, long: boolean): number {
  let left = r * (long ? total : totalShort);
  const i = MODELS.findIndex((m) => (long || m.length < LONG) && (left -= m.share) < 0);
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
