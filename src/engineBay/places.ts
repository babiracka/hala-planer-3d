import type { ObjectKind } from '../types';

/**
 * Where the engine sits and which piece of the body opens above it. The models have no separate bonnets, so the
 * lid is cut out of the body along this outline (lid.ts). Car space: +Z front, +X left, metres.
 */
export interface EnginePlace {
  /** Hinged edge of the lid (z) and half its width there */
  hinge: readonly [z: number, half: number];
  /** The edge that goes up */
  edge: readonly [z: number, half: number];
  /** Crankshaft across the car */
  across?: true;
  /** The lid reaches this far below its highest point (m), for upright tailgates */
  deep?: number;
  /** What lies this far below the highest point is not the lid's (m): louvres under a rear window */
  skin?: number;
  /** No water, so no radiator */
  airCooled?: true;
}

/** Cars with an engine under a lid. Electric cars, karts and the trailer are not here on purpose */
const PLACES: Partial<Record<ObjectKind, EnginePlace>> = {
  // The pop-up lamps of the two NAs stay in front of the lid
  mazda_mx5_nb: { hinge: [0.83, 0.68], edge: [1.7, 0.45] },
  mazda_mx5_na: { hinge: [0.84, 0.66], edge: [1.45, 0.64] },
  mazda_mx5_na_stock: { hinge: [0.85, 0.66], edge: [1.43, 0.64] },
  bmw_e46_coupe: { hinge: [1.05, 0.7], edge: [1.96, 0.42] },
  bmw_e46_compact: { hinge: [0.98, 0.7], edge: [1.86, 0.42] },
  subaru_forester_mk2: { hinge: [1.16, 0.7], edge: [1.98, 0.46] },
  nissan_cube: { hinge: [1.24, 0.7], edge: [1.8, 0.64], across: true },
  bmw_f11_laweta: { hinge: [1.2, 0.75], edge: [2.22, 0.44] },
  trabant: { hinge: [0.82, 0.56], edge: [1.6, 0.42], across: true, airCooled: true },
  mini_cooper_2000: { hinge: [1, 0.68], edge: [1.66, 0.42], across: true },
  range_rover_p38: { hinge: [1.05, 0.78], edge: [2.18, 0.78] },
  mazda_rx7_fc: { hinge: [0.9, 0.68], edge: [1.71, 0.66] },
  nissan_300zx: { hinge: [1.03, 0.7], edge: [1.9, 0.38] },
  mazda_929_hb: { hinge: [0.95, 0.74], edge: [1.9, 0.72] },
  lexus_is200: { hinge: [1.08, 0.7], edge: [2.08, 0.5] },
  honda_nsx: { hinge: [-0.76, 0.64], edge: [-1.42, 0.5], across: true, skin: 0.015 },
  nissan_laurel_c33: { hinge: [1.08, 0.7], edge: [2.18, 0.66] },
  subaru_impreza_gg: { hinge: [1.14, 0.68], edge: [2.03, 0.46] },
  honda_prelude_88: { hinge: [1.11, 0.7], edge: [1.9, 0.68], across: true },
  honda_civic_67: { hinge: [0.78, 0.5], edge: [1.5, 0.46], across: true, airCooled: true },
  toyota_sera: { hinge: [1.01, 0.68], edge: [1.74, 0.45], across: true },
  peugeot_106_rallye: { hinge: [0.99, 0.66], edge: [1.7, 0.44], across: true },
  bmw_e46_sedan: { hinge: [1.25, 0.7], edge: [2.05, 0.42] },
  corvette_c6: { hinge: [0.88, 0.74], edge: [1.9, 0.44] },
  ferrari_512tr: { hinge: [-0.92, 0.54], edge: [-1.94, 0.54] },
  lamborghini_diablo_vt: { hinge: [-0.52, 0.43], edge: [-1.66, 0.43] },
  porsche_911_singer: { hinge: [-1.42, 0.43], edge: [-1.94, 0.41], airCooled: true },
  mazda_mx5_rf: { hinge: [0.7, 0.68], edge: [1.72, 0.42] },
  mazda_rx8_r3: { hinge: [1.08, 0.66], edge: [1.96, 0.42] },
  mazda3_bp: { hinge: [1.07, 0.7], edge: [1.96, 0.46], across: true },
  mazdaspeed3_bl: { hinge: [1.22, 0.7], edge: [1.96, 0.42], across: true },
  mazda_rx7_fc_infini: { hinge: [0.84, 0.66], edge: [1.66, 0.64] },
  vw_golf_8: { hinge: [1.15, 0.72], edge: [1.96, 0.58], across: true },
  smart_fortwo: { hinge: [-0.84, 0.52], edge: [-1.2, 0.52], across: true, deep: 0.35 },
  toyota_corolla: { hinge: [1.37, 0.7], edge: [2.08, 0.44], across: true },
  audi_a6_c8: { hinge: [1.28, 0.74], edge: [2.24, 0.58] },
  audi_s4_avant: { hinge: [1.18, 0.72], edge: [2.16, 0.54] },
  audi_a4_2019: { hinge: [1.21, 0.72], edge: [2.16, 0.54] },
  audi_q5: { hinge: [1.21, 0.74], edge: [2.12, 0.58] },
  audi_r8: { hinge: [-0.6, 0.55], edge: [-1.79, 0.55] },
  mercedes_e63: { hinge: [1.22, 0.75], edge: [2.24, 0.5] },
  mercedes_s_w223: { hinge: [1.28, 0.75], edge: [2.32, 0.58] },
  mercedes_g63: { hinge: [1, 0.76], edge: [2.2, 0.5] },
  porsche_panamera: { hinge: [1.17, 0.72], edge: [2.14, 0.48] },
  porsche_911_targa: { hinge: [-1.58, 0.52], edge: [-2.06, 0.5] },
  toyota_land_cruiser_200: { hinge: [1.26, 0.74], edge: [2.16, 0.58] },
  toyota_supra: { hinge: [0.68, 0.78], edge: [1.84, 0.42] },
  toyota_avalon: { hinge: [1.35, 0.72], edge: [2.16, 0.54], across: true },
  hyundai_elantra: { hinge: [1.48, 0.7], edge: [2.06, 0.42], across: true },
  fiat_toro: { hinge: [1.48, 0.72], edge: [2.18, 0.5], across: true },
  fiat_ducato: { hinge: [2.13, 0.55], edge: [2.54, 0.55], across: true },
  audi_rs6_policja: { hinge: [1.26, 0.7], edge: [2.26, 0.54] },
  mercedes_sprinter_policja: { hinge: [2.14, 0.72], edge: [2.74, 0.54] },
  dodge_charger_policja: { hinge: [1.17, 0.78], edge: [2.12, 0.64] },
};

export const enginePlace = (kind: ObjectKind): EnginePlace | undefined => PLACES[kind];
/** Behind the seats: the lid is where the damage model has the boot */
export const isRearEngine = (place: EnginePlace): boolean => place.hinge[0] < 0;
