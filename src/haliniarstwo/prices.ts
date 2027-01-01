import { CATALOG, type ObjectKind } from '../types';
import type { PropertyKind } from './properties';

/** Realistic PLN catalog prices for equipment, lifts, decorations, flags, and vehicles */
const EXPLICIT_PRICES: Partial<Record<ObjectKind, number>> = {
  // Lift
  ravaglioli_kps32: 14_500,

  // Core cars
  mazda_mx5_nb: 22_000,
  mazda_mx5_na_stock: 36_000,
  mazda_mx5_na: 42_000,
  bmw_e46_coupe: 28_000,
  bmw_e46_compact: 12_500,
  subaru_forester_mk2: 24_000,
  nissan_cube: 19_000,
  bmw_f11_laweta: 65_000,
  trabant: 9_500,
  mini_cooper_2000: 16_000,
  range_rover_p38: 26_000,
  mazda_rx7_fc: 78_000,
  nissan_300zx: 85_000,
  mazda_929_hb: 32_000,
  lexus_is200: 21_000,
  honda_nsx: 340_000,
  gokart_rental: 8_500,
  gokart_racing: 19_500,

  // Workshop & office furniture / equipment
  workbench: 1_800,
  tool_cabinet: 2_400,
  tire_rack: 650,
  tire_rack_tv: 2_200,
  parts_rack_bay: 850,
  compressor: 3_200,
  rubber_mat: 320,
  office_desk: 900,
  sofa: 1_600,
  armchair: 750,
  wheel_coffee_table: 1_100,
  engine_crane: 1_450,
  engine_stand: 480,
  workshop_heater: 2_100,
  halina_tv_station: 3_400,
  wheel_wall_display: 600,
  halina_banner: 180,
  bhp_lockers: 1_250,
  milling_machine: 16_000,
  jdm_poster: 90,
  potted_plant: 120,
  corner_led_lamp: 240,
  rent: 0,
};

/** Price in PLN for any catalog item (cars without explicit price get a realistic default) */
export function itemPrice(kind: ObjectKind): number {
  const direct = EXPLICIT_PRICES[kind];
  if (direct !== undefined) return direct;
  const spec = CATALOG[kind];
  if (!spec) return 0;
  if (spec.category === 'car') {
    if (kind === 'smart_fortwo') return 14_000;
    return 35_000;
  }
  if (spec.category === 'lift') return 14_500;
  return 800;
}

/** Whether an item of this kind can be placed in the given property tier */
export function canPlaceInProperty(kind: ObjectKind, propKind: PropertyKind): { ok: boolean; reason?: string } {
  const spec = CATALOG[kind];
  if (!spec) return { ok: false, reason: 'Nieznany obiekt' };
  if (spec.category === 'car') return { ok: true };
  if (propKind === 'parking') {
    return { ok: false, reason: 'Na parkingu nie postawisz mebli ani flag — wynajmij blaszak lub halę!' };
  }
  if (spec.category === 'lift' && propKind === 'blaszak') {
    return { ok: false, reason: 'Podnośnik wymaga pełnej hali — w blaszaku się nie zmieści!' };
  }
  return { ok: true };
}
