import { CATALOG, ObjectKind } from '../types';

/** End of one tailpipe in car space (+Z front, +X left, y = 0 on the ground, metres) */
export type ExhaustTip = readonly [x: number, y: number, z: number];

/**
 * Where the exhaust ends on each car, one entry per tailpipe. Measured on the bodies in public/models:
 * changing a GLB or the catalogue size means measuring again. New car = one more line here; without it
 * the flame comes out low on the left of the rear bumper.
 */
const EXHAUST_TIPS: Partial<Record<ObjectKind, readonly ExhaustTip[]>> = {
  mazda_mx5_nb: [[-0.49, 0.32, -1.89]],
  bmw_e46_coupe: [[0.505, 0.217, -2.19], [0.425, 0.217, -2.19]],
  bmw_e46_compact: [[0.48, 0.217, -2.075], [0.405, 0.217, -2.075]],
  subaru_forester_mk2: [[0.375, 0.37, -2.17]],
  mini_cooper_2000: [[0.06, 0.222, -1.815], [-0.068, 0.222, -1.815]],
  bmw_f11_laweta: [[0.59, 0.375, -2.39], [0.51, 0.375, -2.39]],
  range_rover_p38: [[-0.55, 0.39, -2.34]],
  mazda_rx7_fc: [[0.5, 0.235, -2.16], [-0.5, 0.235, -2.16]],
  nissan_300zx: [[0.505, 0.25, -2.15], [-0.505, 0.25, -2.15]],
  mazda_929_hb: [[0.5, 0.27, -2.26]],
  lexus_is200: [[-0.48, 0.255, -2.22]],
  honda_nsx: [[0.546, 0.248, -2.118], [-0.546, 0.248, -2.118]],
  // No pipe on these models: under the bumper, where the real cars have it
  mazda_mx5_na: [[-0.45, 0.25, -1.9]],
  nissan_cube: [[-0.45, 0.26, -1.93]],
  trabant: [[0.38, 0.24, -1.68]],
};

const fallbackTips = new Map<ObjectKind, readonly ExhaustTip[]>();

export function exhaustTips(kind: ObjectKind): readonly ExhaustTip[] {
  const known = EXHAUST_TIPS[kind] ?? fallbackTips.get(kind);
  if (known) return known;
  const { width, length } = CATALOG[kind];
  const guess: readonly ExhaustTip[] = [[width * 0.28, 0.28, -length / 2 + 0.03]];
  fallbackTips.set(kind, guess);
  return guess;
}
