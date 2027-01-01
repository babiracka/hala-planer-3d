import type { FLEET } from './trafficFleet.ts';

type CarId = (typeof FLEET)[number]['id'];

/**
 * How many of each there are in Poland, in thousands. From the register of vehicles (CEPiK, 17 April 2022,
 * https://cepikstats.pl/model), where a model stands for its whole family: the M5 E60 for every 5 Series of its
 * time. Families with several models here are split between them by age, and what the register does not list on its
 * own (Tesla, 1 Series, sports cars) is an estimate. Cars of the eastern bloc are still in the register by the
 * ten thousand, but hardly ever on the road: those are estimates too.
 * No imports that run: Node and the tile worker read this file as it is.
 */
const THOUSANDS: Readonly<Record<CarId, number>> = {
  // Volkswagen Golf 560, Touareg 7, Beetle 7
  vw_golf_4: 380, vw_golf_2024: 180, rtm_volkswagen_touareg_r50: 7, beetleboi: 2,
  // Audi A4 234, A6 102, Q5 14
  audi_a4_eu: 120, audi_a4_2019_np: 60, audi_s4: 54, audi_a6_2021: 102, audi_q5_suv: 14, audi_r8: 0.3,
  // BMW 3 Series 113, 5 Series 53, 1 Series
  bmw_e46_sedan: 45, bmw_e92: 36, bmw_e36: 28, bmw_e30_w: 4, bmw_e60: 32, bmw_f11: 21, bmw_f20: 20, bmw_1m: 2,
  // Toyota Corolla 138, RAV4 50, Camry 7
  toyota_corolla: 133, toyota_corolla_ae82: 5, toyota_rav4: 30, toyota_rav4_2021: 20, toyota_camry: 7, toyota_prius_eu: 6,
  toyota_cruiser_j200: 6, toyota_supra: 0.3, toyota_avalon: 0.1,
  // Renault Clio 151, Peugeot 206 67, 106 13
  renault_clio_1: 151, peugeot_206: 67, peugeot_106: 13,
  // Honda Civic 104
  honda_civic_ek: 50, honda_civic_fn2: 54, '1967_Honda_civic': 0.1,
  // Mazda 3 34
  mazda3_bl: 24, mazda3_bp: 10, mazda_mx5_nb: 5,
  // Mercedes: E 40, S, G
  mercedes_e63: 40, mercedes_w223: 8, mercedes_g63: 1.5,
  // Volvo V70 12, Saab 9-3 11, Alfa Romeo 159 6, Mini 6, Smart
  volvo_v70: 12, saab_93: 11, alfa_159: 6, alfaromeo_giulietta: 5, alfa_mito: 3, mini_cooper: 6, smart_fortwo: 10,
  // Mitsubishi Lancer 18, Subaru Forester 13, Hyundai Elantra 5
  mitsubishi_lancer: 18, subaru_forester: 13, subaru_impreza_gg: 5, lexus_is200: 5, hyundai_elantra_np: 5, nissan_leaf: 3,
  nissan_sunny_b12: 1, unissan_stagea_dspec: 0.1,
  tesla_model_y_2021: 10, tesla_model_s_2018: 1,
  porsche_macan: 4, porsche_targa: 3, porsche_panamera: 2, range_rover_ss: 6, range_rover_p38: 1, jeep_wrangler_rubicon: 4,
  lada_riva: 1, trabant_601: 1,
  // American, and taxis from far away
  dodge_challenger_srt: 1, dodge_grand_caravan_taxi: 0.5, cadillac_escalade: 0.3, chevy_imp: 0.1, crown_vic: 0.1, fiat_toro: 0.1,
  dodge_charger_us_police: 0.1, taxi_nissan_bluebird_u12: 0.1,
  // At work all day, so more of them on the road than in the register: by how often one meets them
  fiat_ducato: 60, mercedes_sprinter: 60, truck_medium: 25, truck_huge: 25, truck: 12, isuzu_npr: 8, isuzu_tanker: 4, ra_trf_truck_05: 4,
  isuzu_flatbed: 3, isuzu_hauler: 3, isuzu_haulerb: 2, mercedes_citaro: 25, hino_rainbow_bus: 2, audi_police: 5, mercedes_police: 3,
};

/**
 * Below 1 the common ones come a little less often, in the same order. Half of the Polish top ten has no model here
 * (Passat, Astra, Octavia, Focus...), so by bare numbers every fourth car would be a Golf.
 */
const DAMPING = 0.6;

/** How often a car comes, against the others */
export const shareOf = (id: CarId): number => THOUSANDS[id] ** DAMPING;
