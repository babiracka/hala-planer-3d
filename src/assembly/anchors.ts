import * as THREE from 'three';
import type { EnginePart } from '../engineBay/parts';
import { CATALOG, type ObjectKind } from '../types';
import { getCarSeats } from '../utils/carSeats';
import { DAMAGE_PART_IDS } from '../utils/carDamage';
import { BODY_PARTS, isEnginePart, type CarPart } from './partList';

type Vec3 = [number, number, number];
/** Middle of the parts from the middle of the engine (m), front = +z */
export const ENGINE_LAYOUT: Record<EnginePart, Vec3> = {
  block: [0, -0.1, 0], pistons: [0, 0.03, 0.02], head: [0, 0.11, 0], camCover: [0, 0.21, 0], timing: [0, 0.02, 0.27], intake: [0.24, 0.12, 0],
  exhaust: [-0.22, 0.04, 0], turbo: [-0.34, 0.06, 0.12], radiator: [0, -0.02, 0.5], alternator: [0.2, -0.08, 0.2], battery: [0.45, 0.1, -0.2],
  belt: [0, -0.06, 0.33], gearbox: [0, -0.18, -0.42],
};
/** Middle of the engine in the car */
export const engineAt = (kind: ObjectKind): Vec3 => [0, CATALOG[kind].height * 0.4, CATALOG[kind].length * 0.31];

/** Roughly where a part sits, in car space (+X left, +Z front): where one has to look and stand */
export function anchorOf(kind: ObjectKind, part: CarPart): Vec3 {
  const { width: w, length: l, height: h } = CATALOG[kind];
  if (isEnginePart(part)) return ENGINE_LAYOUT[part].map((v, i) => v + engineAt(kind)[i]) as Vec3;
  const wheel = BODY_PARTS.indexOf(part);
  if (wheel < 4) return [(wheel & 1 ? 1 : -1) * w * 0.43, 0.32, (wheel & 2 ? 1 : -1) * l * 0.3];
  switch (part) {
    case 'hood': return [0, h * 0.62, l * 0.32];
    case 'trunk': return [0, h * 0.66, -l * 0.44];
    case 'doorL': return [w * 0.47, h * 0.45, l * 0.03];
    case 'doorR': return [-w * 0.47, h * 0.45, l * 0.03];
    case 'frontBumper': return [0, h * 0.28, l * 0.48];
    case 'rearBumper': return [0, h * 0.28, -l * 0.48];
    default: {
      const [x, y, z] = getCarSeats(kind)[part === 'seatR' ? 1 : 0].hip;
      return [x, y + 0.15, z];
    }
  }
}

/** The room one front seat takes up */
export function seatHole(kind: ObjectKind, part: 'seatL' | 'seatR'): THREE.Box3 {
  const [x, y, z] = getCarSeats(kind)[part === 'seatR' ? 1 : 0].hip;
  return new THREE.Box3(new THREE.Vector3(x - 0.27, y - 0.26, z - 0.46), new THREE.Vector3(x + 0.27, y + 0.75, z + 0.36));
}

const panel = (id: (typeof DAMAGE_PART_IDS)[number]): number => DAMAGE_PART_IDS.indexOf(id);
/** Panels of the damage model which come off with a part: the mirror sits on the door */
export const PANELS: Partial<Record<CarPart, readonly number[]>> = {
  hood: [panel('hood')], trunk: [panel('trunk')], frontBumper: [panel('frontBumper')], rearBumper: [panel('rearBumper')],
  doorL: [panel('doorL'), panel('mirrorL')], doorR: [panel('doorR'), panel('mirrorR')],
};
