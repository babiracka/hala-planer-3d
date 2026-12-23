import type { ConvertedCarKind } from './packCar';

/** Middle (x, y, z), lean back towards the driver (rad) and radius of a live dial (m) */
export type PackDial = [number, number, number, number, number];

/** Where the pack's own cabins have their painted instruments: the live dials cover them. Electric cars have no rev counter */
export const PACK_DIALS: Partial<Record<ConvertedCarKind, { speed: PackDial; rpm?: PackDial }>> = {
  toyota_corolla: { speed: [0.363, 0.946, 0.616, 0.203, 0.069], rpm: [0.471, 0.931, 0.621, 0.222, 0.033] },
  toyota_land_cruiser_200: { speed: [0.394, 1.135, 0.624, 0.182, 0.077], rpm: [0.517, 1.118, 0.629, 0.203, 0.037] },
  toyota_supra: { speed: [0.349, 0.87, 0.079, 0.22, 0.066], rpm: [0.456, 0.857, 0.086, 0.236, 0.032] },
  toyota_avalon: { speed: [0.378, 0.996, 0.551, 0.212, 0.07], rpm: [0.487, 0.981, 0.557, 0.23, 0.034] },
  audi_a6_c8: { speed: [0.269, 0.951, 0.633, 0.324, 0.037], rpm: [0.489, 0.95, 0.635, 0.324, 0.037] },
  audi_s4_avant: { speed: [0.45, 0.972, 0.453, 0.348, 0.048], rpm: [0.284, 0.969, 0.455, 0.351, 0.043] },
  audi_a4_2019: { speed: [0.291, 0.875, 0.6, 0.308, 0.051], rpm: [0.435, 0.876, 0.599, 0.308, 0.051] },
  audi_q5: { speed: [0.302, 1.057, 0.553, 0.195, 0.041], rpm: [0.464, 1.057, 0.553, 0.195, 0.041] },
  audi_r8: { speed: [0.257, 0.799, 0.457, 0.345, 0.046], rpm: [0.472, 0.799, 0.459, 0.345, 0.046] },
  mercedes_e63: { speed: [0.336, 0.911, 0.629, 0.284, 0.065], rpm: [0.211, 0.893, 0.635, 0.305, 0.041] },
  mercedes_s_w223: { speed: [0.648, 0.97, 0.742, 0.284, 0.071], rpm: [0.357, 0.97, 0.742, 0.284, 0.071] },
  mercedes_g63: { speed: [0.547, 1.313, 0.592, 0.38, 0.067], rpm: [0.306, 1.313, 0.592, 0.38, 0.067] },
  tesla_model_s: { speed: [0.402, 0.9, 0.661, 0.329, 0.049] },
  hyundai_elantra: { speed: [0.288, 0.86, 0.807, 0.398, 0.041], rpm: [0.427, 0.86, 0.807, 0.398, 0.041] },
  fiat_toro: { speed: [0.334, 1.128, 0.808, 0.305, 0.038], rpm: [0.509, 1.129, 0.807, 0.305, 0.038] },
  audi_rs6_policja: { speed: [0.324, 0.995, 0.696, 0.289, 0.042], rpm: [0.433, 0.995, 0.696, 0.289, 0.042] },
  mercedes_sprinter_policja: { speed: [0.563, 1.374, 1.566, 0.305, 0.046], rpm: [0.41, 1.378, 1.554, 0.305, 0.045] },
  dodge_charger_policja: { speed: [0.28, 0.985, 0.759, 0.257, 0.057], rpm: [0.514, 0.985, 0.759, 0.257, 0.057] },
};
