import { CATALOG, type ObjectKind } from '../types';

export interface DoorRoom {
  /** How far from the side of the car (m) */
  swing: number;
  length: number;
  /** Middle, in the axes of the car (m) */
  z: number;
}

/** Room on each side of a car for its open door; null: nothing to open (a kart) */
export function doorRoom(kind: ObjectKind): DoorRoom | null {
  const swing = CATALOG[kind].doorSwing;
  if (swing === undefined) return null;
  const roadster = kind === 'mazda_mx5_nb';
  return { swing, length: roadster || kind === 'bmw_e46_coupe' ? 1.15 : 1.05, z: roadster ? -0.05 : 0.08 };
}
