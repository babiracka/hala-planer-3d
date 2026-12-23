import type { ObjectKind } from '../types';

/** Every tank in the game holds this share of the real one */
export const TANK_SCALE = 0.5;

/** Real tanks (l), factory figures of the versions we have. Sources disagree about the ones marked "?" */
const REAL_TANK_L: Partial<Record<ObjectKind, number>> = {
  mazda_mx5_nb: 50,
  mazda_mx5_na: 45, // ? 1.6; 48 in the later ones
  mazda_mx5_na_stock: 48,
  bmw_e46_coupe: 63,
  bmw_e46_compact: 63,
  subaru_forester_mk2: 60,
  nissan_cube: 45, // ? 41 given for the 1.4
  bmw_f11_laweta: 70,
  trabant: 26,
  mini_cooper_2000: 50, // ? found only for its successor
  range_rover_p38: 90,
  mazda_rx7_fc: 72, // ? 63 in the early ones, 76 in Australia
  nissan_300zx: 72,
  mazda_929_hb: 60,
  lexus_is200: 70,
  honda_nsx: 70,
};

/** Tank of a car in the game (l) */
export function tankLitres(kind: ObjectKind): number {
  return (REAL_TANK_L[kind] ?? 50) * TANK_SCALE;
}

/** Below this share of the tank the reserve light comes on */
export const RESERVE = 0.15;
