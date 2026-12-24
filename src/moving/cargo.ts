import { CATALOG, type ObjectKind } from '../types';
import { TRAILERS } from '../utils/trailerTypes';

/** What gets moved, where to, and where each thing stands on the trailer. A leaf module: numbers only */

export interface Movable {
  kind: ObjectKind;
  name: string;
  /** Share of the pay */
  worth: number;
  /** How well it stays put by itself: heavy and low is more, tall and light less */
  grip: number;
}
/** Things from the planner that fit on the trailer. The room sends their numbers, so everybody needs the same list */
export const MOVABLES: readonly Movable[] = [
  { kind: 'sofa', name: 'Kanapa narożna', worth: 5, grip: 1.3 },
  { kind: 'armchair', name: 'Fotel', worth: 3, grip: 0.9 },
  { kind: 'potted_plant', name: 'Monstera', worth: 1, grip: 0.55 },
  { kind: 'corner_led_lamp', name: 'Lampa LED', worth: 1, grip: 0.5 },
  { kind: 'wheel_coffee_table', name: 'Stolik z felg', worth: 2, grip: 1.1 },
  { kind: 'halina_tv_station', name: 'Stacja TV', worth: 4, grip: 0.7 },
  { kind: 'office_desk', name: 'Biurko', worth: 2, grip: 0.95 },
  { kind: 'bhp_lockers', name: 'Szafki BHP', worth: 2, grip: 0.8 },
  { kind: 'tool_cabinet', name: 'Szafka narzędziowa', worth: 3, grip: 1.1 },
  { kind: 'compressor', name: 'Kompresor', worth: 3, grip: 1.1 },
  { kind: 'engine_stand', name: 'Silnik na stojaku', worth: 4, grip: 1 },
  { kind: 'engine_crane', name: 'Żuraw do silnika', worth: 3, grip: 0.85 },
  { kind: 'workbench', name: 'Stół warsztatowy', worth: 3, grip: 1.2 },
  { kind: 'tire_rack', name: 'Regał na opony', worth: 2, grip: 0.75 },
  { kind: 'milling_machine', name: 'Frezarka CNC', worth: 6, grip: 1.8 },
];

export interface Destination { name: string; x: number; z: number }
/** On side streets, from the map's own tiles, so that a trailer can stop there */
export const DESTINATIONS: readonly Destination[] = [
  { name: 'Wojszyce', x: -2612, z: 1490 },
  { name: 'Brochów', x: -3503, z: -191 },
  { name: 'ul. Strachowskiego', x: -3000, z: 4028 },
  { name: 'ul. Sudecka', x: -5956, z: 3916 },
  { name: 'Sky Tower', x: -7029, z: 3965 },
  { name: 'Dworzec Główny', x: -7659, z: 2682 },
  { name: 'Hala Stulecia', x: -8649, z: 178 },
  { name: 'pl. Grunwaldzki', x: -9126, z: 1099 },
  { name: 'Dworzec Nadodrze', x: -10381, z: 2995 },
  { name: 'Psie Pole', x: -13158, z: -2242 },
  { name: 'Tarczyński Arena', x: -11564, z: 9597 },
];

const GAP = 0.06;

export interface Place {
  x: number;
  z: number;
  /** Turned a quarter, so that the longer side runs along the trailer */
  turned: boolean;
  /** Across and along the trailer (m) */
  w: number;
  l: number;
  h: number;
}

/** Same answer for every player: a wide thing takes a row to itself, two narrow ones share it. Null when it does not all fit */
export function layOut(kinds: readonly number[], trailer: number): Place[] | null {
  const { w: DECK_W, l: DECK_L, front } = TRAILERS[trailer].deck;
  const boxes = kinds.map((k, i) => {
    const { width, length, height } = CATALOG[MOVABLES[k].kind];
    const half = DECK_W / 2;
    const turned = width > DECK_W || (width > half && length <= half && width <= 1.7);
    return { i, turned, w: turned ? length : width, l: turned ? width : length, h: height };
  });
  if (boxes.some((b) => b.w > DECK_W)) return null;
  const rows: Array<typeof boxes> = boxes.filter((b) => b.w > DECK_W / 2).map((b) => [b]);
  const narrow = boxes.filter((b) => b.w <= DECK_W / 2).sort((a, b) => b.l - a.l || a.i - b.i);
  for (let i = 0; i < narrow.length; i += 2) rows.push(narrow.slice(i, i + 2));
  const lengths = rows.map((r) => Math.max(...r.map((b) => b.l)));
  const total = lengths.reduce((a, b) => a + b + GAP, 0);
  if (total > DECK_L) return null;
  const out: Place[] = [];
  let z = front;
  rows.forEach((row, r) => {
    row.forEach(({ i, turned, w, l, h }, side) => {
      const x = row.length === 1 ? 0 : (side ? -1 : 1) * (w / 2 + (DECK_W / 2 - w) / 2);
      out[i] = { x, z: z - lengths[r] / 2, turned, w, l, h };
    });
    // What room is left goes between the rows
    z -= lengths[r] + GAP + (DECK_L - total) / rows.length;
  });
  return out;
}

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

const SOFA = 0;
/** The sofa takes more than half of the deck: left to chance alone it would hardly ever come */
const SOFA_CHANCE = 0.4;
const SOFA_DECK = 4.5;

/** Different things that fit, 5 to 8 on a big trailer */
export function drawCargo(trailer: number): number[] {
  const { items: [least, most], deck } = TRAILERS[trailer];
  const sofa = deck.l > SOFA_DECK && Math.random() < SOFA_CHANCE;
  let n = sofa ? least : least + Math.floor(Math.random() * (most - least + 1));
  for (let t = 1; ; t++) {
    if (t % 200 === 0) n = Math.max(least, n - 1);
    const left = MOVABLES.map((_, i) => i).filter((i) => i !== SOFA);
    const kinds = Array.from({ length: n }, (_, i) => (sofa && i === 0 ? SOFA : left.splice(Math.floor(Math.random() * left.length), 1)[0]));
    if (layOut(kinds, trailer)) return kinds;
  }
}
export const drawDestination = (): number => DESTINATIONS.indexOf(pick(DESTINATIONS));

export const strapsFor = (items: number): number => Math.floor(items / 2);

const CALL_OUT = 400;
const PER_METRE = 0.45;
/** Each time a thing hits the road */
const BRUISE = 0.35;
const LEAST = 0.2;

/** For everything in one piece (zł) */
export const farePay = (metres: number, trailer: number): number => Math.round(((CALL_OUT + metres * PER_METRE) * TRAILERS[trailer].pay) / 10) * 10;
/** `falls` null = never got there */
export const shareOf = (falls: number | null): number => (falls === null ? 0 : Math.max(LEAST, 1 - BRUISE * falls));
export function payFor(kinds: readonly number[], falls: ReadonlyArray<number | null>, metres: number, trailer: number): number {
  const all = kinds.reduce((sum, k) => sum + MOVABLES[k].worth, 0);
  const got = kinds.reduce((sum, k, i) => sum + MOVABLES[k].worth * shareOf(falls[i]), 0);
  return Math.round((farePay(metres, trailer) * got) / all);
}
