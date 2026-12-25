import * as THREE from 'three';
import { enginePartSize } from '../engineBay/EngineBay';
import { CATALOG, type SceneObject } from '../types';
import { anchorOf } from './anchors';
import { isEnginePart, PART_INFO, type CarPart } from './partList';

export interface BoltSpot { at: THREE.Vector3; /** The way out */ out: THREE.Vector3 }

/** Where the bolts of a part are, in car space. Roughly: they are drawn over everything */
export function boltSpots(car: SceneObject, part: CarPart): BoltSpot[] {
  const n = PART_INFO[part].bolts;
  const [x, y, z] = anchorOf(car.kind, part);
  const spots = (place: (i: number, angle: number) => [number, number, number], out: [number, number, number]): BoltSpot[] =>
    Array.from({ length: n }, (_, i) => ({ at: new THREE.Vector3(x, y, z).add(new THREE.Vector3(...place(i, ((i + 0.5) / n) * Math.PI * 2))), out: new THREE.Vector3(...out) }));
  const { width, length } = CATALOG[car.kind];
  const across = (i: number): number => (n > 1 ? i / (n - 1) - 0.5 : 0);
  if (isEnginePart(part)) {
    const s = enginePartSize(car, part) ?? new THREE.Vector3(0.3, 0.2, 0.3);
    // Flat ones at the front of the engine are bolted on from the front, the rest from above
    if (s.z < 0.12) return spots((_i, a) => (n === 1 ? [0, 0, s.z / 2] : [Math.cos(a) * s.x * 0.36, Math.sin(a) * s.y * 0.36, s.z / 2]), [0, 0, 1]);
    return spots((_i, a) => (n === 1 ? [0, s.y / 2, 0] : [Math.cos(a) * s.x * 0.36, s.y / 2, Math.sin(a) * s.z * 0.38]), [0, 1, 0]);
  }
  const side = Math.sign(x);
  if (part.startsWith('wheel')) return spots((_i, a) => [side * 0.09, Math.sin(a) * 0.057, Math.cos(a) * 0.057], [side, 0, 0]);
  switch (part) {
    case 'hood': return spots((i) => [across(i) * width * 0.6, 0.03, -length * 0.1], [0, 1, 0]);
    case 'trunk': return spots((i) => [across(i) * width * 0.5, 0.1, length * 0.04], [0, 1, 0]);
    case 'doorL':
    case 'doorR': return spots((i) => [0, across(i) * 0.45, 0.45], [side, 0, 0]);
    case 'frontBumper': return spots((i) => [across(i) * width * 0.7, 0.1, 0], [0, 0, 1]);
    case 'rearBumper': return spots((i) => [across(i) * width * 0.7, 0.1, 0], [0, 0, -1]);
    default: return spots((i) => [i & 1 ? 0.2 : -0.2, -0.25, i & 2 ? 0.2 : -0.25], [0, 1, 0]);
  }
}
