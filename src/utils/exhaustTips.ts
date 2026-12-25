import { packTable } from '../data/packCar';
import type * as THREE from 'three';
import { CATALOG, ObjectKind } from '../types';

/**
 * End of one tailpipe in car space (+Z front, +X left, y = 0 on the ground, metres). `yaw` = where it
 * points: 0 or none = straight back, positive = turned to the left (rad)
 */
export type ExhaustTip = readonly [x: number, y: number, z: number, yaw?: number];

/**
 * Where the exhaust ends on each car, one entry per tailpipe: middle of the pipe's last ring. Measured on
 * the bodies in public/models: changing a GLB or the catalogue size means measuring again. New car = one
 * more line here; without it the flame comes out low on the left of the rear bumper.
 */
const EXHAUST_TIPS: Partial<Record<ObjectKind, readonly ExhaustTip[]>> = {
  mazda_mx5_nb: [[-0.494, 0.312, -1.87]],
  mazda_mx5_na: [[0.461, 0.211, -1.946], [-0.456, 0.211, -1.946]],
  mazda_mx5_na_stock: [[-0.489, 0.271, -1.834]],
  bmw_e46_coupe: [[0.507, 0.21, -2.188], [0.427, 0.21, -2.188]],
  bmw_e46_compact: [[0.481, 0.216, -2.076], [0.405, 0.216, -2.076]],
  subaru_forester_mk2: [[0.353, 0.365, -2.185]],
  gokart_rental: [[-0.2, 0.3, -0.955]],
  gokart_racing: [[-0.46, 0.29, -0.845]],
  mini_cooper_2000: [[0.046, 0.223, -1.815], [-0.053, 0.223, -1.815]],
  bmw_f11_laweta: [[0.59, 0.375, -2.388], [0.51, 0.375, -2.388]],
  range_rover_p38: [[-0.55, 0.39, -2.341]],
  mazda_rx7_fc: [[0.497, 0.235, -2.147], [-0.497, 0.235, -2.147]],
  nissan_300zx: [[0.548, 0.25, -2.129], [0.458, 0.25, -2.129], [-0.458, 0.25, -2.129], [-0.548, 0.25, -2.129]],
  mazda_929_hb: [[0.5, 0.27, -2.257]],
  lexus_is200: [[-0.534, 0.207, -2.224]],
  honda_nsx: [[0.546, 0.247, -2.119], [-0.546, 0.247, -2.119]],
  // Comes out on the side, behind the left rear wheel
  trabant: [[0.703, 0.253, -1.369, 1.01]],
  // No pipe on the model: ours, see ADDED_PIPE_RADIUS
  nissan_cube: [[-0.45, 0.268, -1.945]],
};

/** Cars whose model has no tailpipe: a plain one of this radius (m) is added at their tips */
export const ADDED_PIPE_RADIUS: Partial<Record<ObjectKind, number>> = { nissan_cube: 0.03 };

const CONVERTED_TIPS: Partial<Record<ObjectKind, readonly ExhaustTip[] | undefined>> = packTable((c) => c.exhaust);

const fallbackTips = new Map<ObjectKind, readonly ExhaustTip[]>();

export function exhaustTips(kind: ObjectKind): readonly ExhaustTip[] {
  const known = EXHAUST_TIPS[kind] ?? CONVERTED_TIPS[kind] ?? fallbackTips.get(kind);
  if (known) return known;
  const { width, length } = CATALOG[kind];
  const guess: readonly ExhaustTip[] = [[width * 0.28, 0.28, -length / 2 + 0.03]];
  fallbackTips.set(kind, guess);
  return guess;
}

/**
 * Pipe ends of a car as it stands: a rear bumper from the body kit brings its own pipe or lengthens the
 * factory ones, and leaves their ends on the sprung body (see BodyKitRig).
 */
export function fittedExhaustTips(kind: ObjectKind, body: THREE.Object3D | null | undefined): readonly ExhaustTip[] {
  return (body?.userData.exhaustTips as readonly ExhaustTip[] | undefined) ?? exhaustTips(kind);
}
