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
  gokart_rental: 16, // twice the real one, or halving would leave too little
  gokart_racing: 17,
  trabant: 26,
  mini_cooper_2000: 50, // ? found only for its successor
  range_rover_p38: 90,
  mazda_rx7_fc: 72, // ? 63 in the early ones, 76 in Australia
  nissan_300zx: 72,
  mazda_929_hb: 60,
  lexus_is200: 70,
  honda_nsx: 70,
  // Converted cars (2real pack and single mods): rounded, from memory and not checked; the ones left out hold about 50
  nissan_laurel_c33: 65,
  toyota_sera: 40,
  honda_prelude_88: 60,
  peugeot_106_rallye: 45,
  subaru_impreza_gg: 60,
  bmw_e46_sedan: 63,
  corvette_c6: 68,
  ferrari_512tr: 100,
  lamborghini_diablo_vt: 100,
  porsche_911_singer: 75,
  mazda_mx5_rf: 45,
  mazda_rx8_r3: 64,
  mazdaspeed3_bl: 60,
  mazda_rx7_fc_infini: 72,
  smart_fortwo: 35,
  honda_civic_67: 26,
  audi_a6_c8: 65,
  audi_s4_avant: 60,
  audi_q5: 65,
  audi_r8: 75,
  mercedes_e63: 65,
  mercedes_s_w223: 75,
  mercedes_g63: 100,
  porsche_panamera: 90,
  porsche_911_targa: 65,
  toyota_land_cruiser_200: 95,
  fiat_toro: 60,
  fiat_ducato: 90,
  audi_rs6_policja: 75,
  mercedes_sprinter_policja: 70,
  dodge_charger_policja: 70,
};

/** Tank of a car in the game (l) */
export function tankLitres(kind: ObjectKind): number {
  return (REAL_TANK_L[kind] ?? 50) * TANK_SCALE;
}

/** Below this share of the tank the reserve light comes on */
export const RESERVE = 0.15;
