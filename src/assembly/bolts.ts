import * as THREE from 'three';
import type { CarDamageRig } from '../components/objects/carDamageRig';
import { enginePartSize } from '../engineBay/EngineBay';
import type { EnginePart } from '../engineBay/parts';
import { CATALOG, type SceneObject } from '../types';
import { anchorOf } from './anchors';
import { enginePose } from './enginePose';
import { isEnginePart, isSuspensionPart, isWheel, PART_INFO, wheelFor, type CarPart } from './partList';
import { suspensionFrame, suspensionMounts, wheelAnchor } from './suspension';

export interface BoltSpot { at: THREE.Vector3; /** The way out */ out: THREE.Vector3 }

/** Round the edge of the part, as it sits in the engine (space of `rig.body`) */
function engineBolts(car: SceneObject, part: EnginePart, rig: CarDamageRig | null): BoltSpot[] {
  const pose = enginePose(car, part, rig);
  const s = enginePartSize(car, part);
  if (!pose || !s) return [];
  const n = PART_INFO[part].bolts;
  // Flat ones at the end of the engine are bolted on from there, the rest from above
  const flat = s.z < Math.min(s.x, s.y) * 0.5;
  return Array.from({ length: n }, (_, i) => {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const [u, v] = n === 1 ? [0, 0] : [Math.cos(a) * s.x * 0.36, Math.sin(a) * (flat ? s.y : s.z) * 0.36];
    return {
      at: (flat ? new THREE.Vector3(u, v, s.z / 2) : new THREE.Vector3(u, s.y / 2, v)).applyMatrix4(pose),
      out: (flat ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).transformDirection(pose),
    };
  });
}

/** Where the bolts of a part are: in the space of `rig.body` for the engine, else of the car. Roughly: they are drawn over everything */
export function boltSpots(car: SceneObject, part: CarPart, rig: CarDamageRig | null, group: THREE.Object3D | null = null): BoltSpot[] {
  if (isEnginePart(part)) return engineBolts(car, part, rig);
  if (isSuspensionPart(part)) {
    const frame = suspensionFrame(car.kind, wheelFor(part), group, new THREE.Matrix4());
    return suspensionMounts(part).map((mount) => ({
      at: new THREE.Vector3(...mount).applyMatrix4(frame),
      out: new THREE.Vector3(1, 0, 0).transformDirection(frame),
    }));
  }
  const n = PART_INFO[part].bolts;
  const [x, y, z] = isWheel(part) ? wheelAnchor(car.kind, part, group, new THREE.Vector3()).toArray() : anchorOf(car.kind, part);
  const spots = (place: (i: number, angle: number) => [number, number, number], out: [number, number, number]): BoltSpot[] =>
    Array.from({ length: n }, (_, i) => ({ at: new THREE.Vector3(x, y, z).add(new THREE.Vector3(...place(i, ((i + 0.5) / n) * Math.PI * 2))), out: new THREE.Vector3(...out) }));
  const { width, length } = CATALOG[car.kind];
  const across = (i: number): number => (n > 1 ? i / (n - 1) - 0.5 : 0);
  const side = Math.sign(x);
  if (isWheel(part)) return spots((_i, a) => [side * 0.09, Math.sin(a) * 0.057, Math.cos(a) * 0.057], [side, 0, 0]);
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
