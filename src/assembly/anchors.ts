import * as THREE from 'three';
import { CATALOG, type ObjectKind } from '../types';
import { getCarSeats } from '../utils/carSeats';
import { DAMAGE_PART_IDS } from '../utils/carDamage';
import { isWheel, WHEELS, type BodyPart, type CarPart, type SuspensionPart } from './partList';

type Vec3 = [number, number, number];
/** Roughly where a part of the body sits, in car space (+X left, +Z front): where one has to look and stand */
export function anchorOf(kind: ObjectKind, part: Exclude<BodyPart, SuspensionPart>): Vec3 {
  const { width: w, length: l, height: h } = CATALOG[kind];
  if (isWheel(part)) {
    const wheel = WHEELS.indexOf(part);
    return [(wheel & 1 ? 1 : -1) * w * 0.43, 0.32, (wheel & 2 ? 1 : -1) * l * 0.3];
  }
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
