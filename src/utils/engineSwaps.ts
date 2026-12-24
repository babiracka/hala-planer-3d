import type { ObjectKind } from '../types';

/** Workshop engine swaps: labels, power and price. The sound and rev range of each id live in engineModel.ts. */
export type EngineSwapId =
  | 'mzr25'
  | 'ls1'
  | 'm54b25'
  | 'm54b30'
  | 'm62b44'
  | 'ej25t'
  | 'ez30'
  | 'w11'
  | 'b48'
  | 'mr18'
  | 'sr20det'
  | 'n57top'
  | 'n63'
  | 'rover40'
  | 'rover46'
  | 'f136'
  | '13brew'
  | 'rb26dett'
  | '13bt'
  | 'f2t'
  | 'jz2ge'
  | 'jz2gte'
  | 'bp18'
  | 'bp18t'
  | 'j37'
  | 'k24t';

export interface EngineSwap {
  id: EngineSwapId | null;
  label: string;
  hint: string;
  /** Power (KM) */
  hp: number;
  price: number;
}

/** Naturally aspirated Maserati V8, the same crate engine for every car */
const F136: EngineSwap = { id: 'f136', label: '4.2 V8', hint: 'Maserati F136, 400 KM', hp: 400, price: 72000 };

/**
 * First entry = factory engine (`engineSwap: 0`), then the bigger ones.
 * Saves and links hold the position, so append only, never reorder.
 */
const ENGINE_OPTIONS: Partial<Record<ObjectKind, readonly EngineSwap[]>> = {
  mazda_mx5_nb: [
    { id: null, label: '1.8 R4', hint: 'Fabryka, 140 KM', hp: 140, price: 0 },
    { id: 'mzr25', label: '2.5 R4', hint: 'Mazda MZR, 190 KM', hp: 190, price: 14000 },
    { id: 'ls1', label: '5.7 V8', hint: 'Chevrolet LS1, 350 KM', hp: 350, price: 48000 },
    F136,
  ],
  mazda_mx5_na: [
    { id: null, label: '1.6 R4', hint: 'Fabryka, B6ZE 115 KM', hp: 115, price: 0 },
    { id: 'bp18', label: '1.8 R4', hint: 'Mazda BP z późniejszej NA, 131 KM', hp: 131, price: 6000 },
    { id: 'bp18t', label: '1.8 R4 T', hint: 'Mazda BP z turbo, 220 KM', hp: 220, price: 21000 },
    F136,
  ],
  mazda_mx5_na_stock: [
    { id: null, label: '1.8 R4', hint: 'Fabryka, Mazda BP 131 KM', hp: 131, price: 0 },
    { id: 'bp18t', label: '1.8 R4 T', hint: 'Mazda BP z turbo, 220 KM', hp: 220, price: 16000 },
    { id: 'ls1', label: '5.7 V8', hint: 'Chevrolet LS1, 350 KM', hp: 350, price: 48000 },
    F136,
  ],
  bmw_e46_coupe: [
    { id: null, label: '2.2 R6', hint: 'Fabryka, 170 KM', hp: 170, price: 0 },
    { id: 'm54b30', label: '3.0 R6', hint: 'BMW M54B30, 231 KM', hp: 231, price: 9000 },
    { id: 'm62b44', label: '4.4 V8', hint: 'BMW M62, 286 KM', hp: 286, price: 22000 },
    F136,
  ],
  bmw_e46_compact: [
    { id: null, label: '1.8 R4', hint: 'Fabryka, 143 KM', hp: 143, price: 0 },
    { id: 'm54b25', label: '2.5 R6', hint: 'BMW M54 z 325ti, 192 KM', hp: 192, price: 7500 },
    { id: 'm54b30', label: '3.0 R6', hint: 'BMW M54B30, 231 KM', hp: 231, price: 10000 },
    F136,
  ],
  subaru_forester_mk2: [
    { id: null, label: '2.0 B4', hint: 'Fabryka, bokser 125 KM', hp: 125, price: 0 },
    { id: 'ej25t', label: '2.5 B4 T', hint: 'Bokser turbo z XT, 230 KM', hp: 230, price: 18000 },
    { id: 'ez30', label: '3.0 B6', hint: 'Bokser 6 cyl. EZ30, 245 KM', hp: 245, price: 16000 },
    F136,
  ],
  mini_cooper_2000: [
    { id: null, label: '1.6 R4', hint: 'Fabryka, 116 KM', hp: 116, price: 0 },
    { id: 'w11', label: '1.6 R4 S', hint: 'Kompresor z Coopera S, 170 KM', hp: 170, price: 9500 },
    { id: 'b48', label: '2.0 R4 T', hint: 'Turbo z JCW, 231 KM', hp: 231, price: 24000 },
    F136,
  ],
  nissan_cube: [
    { id: null, label: '1.4 R4', hint: 'Fabryka z CVT, 110 KM', hp: 110, price: 0 },
    { id: 'mr18', label: '1.8 R4', hint: 'Nissan MR18 z CVT, 140 KM', hp: 140, price: 6500 },
    { id: 'sr20det', label: '2.0 R4 T', hint: 'SR20DET z 5 biegami, 205 KM', hp: 205, price: 19000 },
    F136,
  ],
  bmw_f11_laweta: [
    { id: null, label: '3.0 R6 D', hint: 'Fabryka z M550d, trzy turbo, 381 KM', hp: 381, price: 0 },
    { id: 'n57top', label: '3.0 R6 D+', hint: 'Diesel z M550d na większych turbo, 430 KM', hp: 430, price: 15000 },
    { id: 'n63', label: '4.4 V8 T', hint: 'Benzyna z 550i, 450 KM', hp: 450, price: 42000 },
    F136,
  ],
  range_rover_p38: [
    { id: null, label: '2.5 R6 D', hint: 'Fabryka, diesel BMW M51 136 KM', hp: 136, price: 0 },
    { id: 'rover40', label: '4.0 V8', hint: 'Fabryczna benzyna Rovera, 190 KM', hp: 190, price: 12000 },
    { id: 'rover46', label: '4.6 V8', hint: 'Topowa benzyna z HSE, 225 KM', hp: 225, price: 17500 },
    F136,
  ],
  gokart_rental: [{ id: null, label: '0.27 R1', hint: 'Fabryka, czterosuw 9 KM', hp: 9, price: 0 }],
  gokart_racing: [{ id: null, label: '0.125 R1', hint: 'Fabryka, dwusuw 45 KM', hp: 45, price: 0 }],
  mazda_rx7_fc: [
    { id: null, label: '1.3 Wankel T', hint: 'Fabryka 13B turbo, 200 KM', hp: 200, price: 0 },
    { id: '13brew', label: '1.3 Wankel BT', hint: '13B-REW biturbo z RX-7 FD, 255 KM', hp: 255, price: 19000 },
    F136,
  ],
  nissan_300zx: [
    { id: null, label: '3.0 V6 BT', hint: 'Fabryka VG30DETT, 283 KM', hp: 283, price: 0 },
    { id: 'rb26dett', label: '2.6 R6 BT', hint: 'RB26DETT ze Skyline GT-R, 320 KM', hp: 320, price: 38000 },
    F136,
  ],
  mazda_929_hb: [
    { id: null, label: '2.0i R4', hint: 'Fabryka 2.0i, 120 KM', hp: 120, price: 0 },
    { id: 'f2t', label: '2.2 R4 T', hint: 'F2T z Mazdy 626 GT, 147 KM', hp: 147, price: 5000 },
    { id: '13bt', label: '13B turbo', hint: 'Wankel z RX-7 FC, 200 KM', hp: 200, price: 14000 },
    F136,
  ],
  lexus_is200: [
    { id: null, label: '2.0 R6', hint: 'Fabryka, 1G-FE 155 KM', hp: 155, price: 0 },
    { id: 'jz2ge', label: '3.0 R6', hint: 'Toyota 2JZ-GE z IS300, 214 KM', hp: 214, price: 11000 },
    { id: 'jz2gte', label: '3.0 R6 BT', hint: 'Toyota 2JZ-GTE biturbo z Supry, 330 KM', hp: 330, price: 39000 },
    F136,
  ],
  honda_nsx: [
    { id: null, label: '3.0 V6 VTEC', hint: 'Fabryka, C30A 290 KM', hp: 290, price: 0 },
    { id: 'j37', label: '3.7 V6 VTEC', hint: 'Honda J37 z Acury TL, 309 KM', hp: 309, price: 17000 },
    { id: 'k24t', label: '2.4 R4 T', hint: 'Honda K24 z dużym turbo, 380 KM', hp: 380, price: 36000 },
    F136,
  ],
};

const NO_OPTIONS: readonly EngineSwap[] = [];

/** Engines to choose from (empty = this car has no swaps) */
export function engineOptions(kind: ObjectKind): readonly EngineSwap[] {
  return ENGINE_OPTIONS[kind] ?? NO_OPTIONS;
}

/** Fitted engine; a number this car doesn't have (the car kind was changed) means the factory one */
export function fittedEngine(kind: ObjectKind, swap: number | undefined): EngineSwap | undefined {
  const options = engineOptions(kind);
  return options[swap ?? 0] ?? options[0];
}

/** Power of the fitted engine relative to the factory one */
export function swapPowerRatio(kind: ObjectKind, swap: number | undefined): number {
  const options = engineOptions(kind);
  return options.length > 0 ? (fittedEngine(kind, swap) as EngineSwap).hp / options[0].hp : 1;
}
