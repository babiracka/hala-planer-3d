import { fenceWorth, KINDS, modelsOf, roundPrice } from '../economy/theft';
import { hash } from '../police/posts';
import { trafficClock } from '../traffic/trafficSim';
import { CATALOG, type ObjectKind } from '../types';
import { SLOTS } from './lot';
import { FAULT } from './past';

/** What stands on the lot. Follows from the room's clock alone, so everybody sees the same cars */
export interface Offer {
  id: string;
  slot: number;
  kind: ObjectKind;
  /** trafficFleet.ts: the light model it is drawn with */
  model: number;
  /** Of COLORS in trafficModels.ts */
  color: number;
  faults: number;
  ask: number;
  seller: string;
  ad: readonly string[];
}

const ROUND_S = 20 * 60;
export const roundNow = (): number => Math.floor(trafficClock() / ROUND_S);
/** Seconds until other cars stand there */
export const roundLeft = (): number => Math.ceil(ROUND_S - (trafficClock() % ROUND_S));

/** A car without a fault, sold by the lot (zł) */
export const worth = (kind: ObjectKind): number => fenceWorth(kind) * 2.5;
/** Part of the price a fault takes off, once it is known */
export const TAKES_OFF: Readonly<Record<number, number>> = {
  [FAULT.front]: 0.2, [FAULT.rear]: 0.2, [FAULT.noCat]: 0.12, [FAULT.oil]: 0.1, [FAULT.papers]: 0.1, [FAULT.stolen]: 0.35,
};
export const bitsOf = (faults: number): number[] => Object.values(FAULT).filter((bit) => faults & bit);
export const priceWith = (sum: number, known: number): number => roundPrice(sum * Math.max(0.25, 1 - bitsOf(known).reduce((s, bit) => s + TAKES_OFF[bit], 0)));

const FOR_SALE = KINDS.filter((k) => !k.endsWith('_policja'));
const ELECTRIC = /^tesla_/;
const SELLERS = ['Pan Wiesław', 'Pan Darek', 'Pani Bożena', 'Pan Sławek z Niemiec', 'Syn właściciela', 'Kuzyn Heńka'];

/** What they say about each thing, true or not: an ad alone never gives a fault away */
const CLAIMS: Record<'body' | 'exhaust' | 'engine' | 'papers' | 'other', readonly string[]> = {
  body: ['Bezwypadkowy, lakier igła.', 'Nigdy niebity, daję słowo.', 'Blacha zdrowa, jeden parkingowy odprysk.'],
  exhaust: ['Wydech rasowo gada, taki urok modelu.', 'Układ wydechowy kompletny.', 'Spaliny czyste jak górskie powietrze.'],
  engine: ['Silnik suchy jak pieprz.', 'Oleju nie bierze ani grama.', 'Pod spodem czyściutko, można jeść.'],
  papers: ['Przegląd świeży, papiery w schowku.', 'Dokumenty w porządku, nic tylko jeździć.', 'Opłacony, zarejestrowany, zero formalności.'],
  other: ['Garażowany, jeździła emerytka do kościoła.', 'Przebieg 180 tys., można sprawdzić (nie polecam).', 'Płakałem, jak sprzedawałem.', 'Sprzedaję, bo żona kazała.', 'Dziś jeszcze trzech dzwoniło.'],
};
const TOPIC: Readonly<Record<number, keyof typeof CLAIMS>> = {
  [FAULT.front]: 'body', [FAULT.rear]: 'body', [FAULT.noCat]: 'exhaust', [FAULT.oil]: 'engine', [FAULT.papers]: 'papers', [FAULT.stolen]: 'papers',
};

function makeOffer(round: number, slot: number, kind: ObjectKind): Offer {
  const seed = round * 8 + slot;
  const r = (salt: number): number => hash(seed, salt);
  const pick = <T,>(list: readonly T[], salt: number): T => list[Math.floor(r(salt) * list.length)];
  // One in five is as good as they say
  const count = r(1) < 0.2 ? 0 : r(1) < 0.6 ? 1 : r(1) < 0.88 ? 2 : 3;
  const pool: number[] = [r(2) < 0.5 ? FAULT.front : FAULT.rear, FAULT.papers, FAULT.stolen];
  if (!ELECTRIC.test(kind)) pool.push(FAULT.noCat, FAULT.oil);
  let faults = 0;
  for (let i = 0; i < count; i++) faults |= pool.splice(Math.floor(r(10 + i) * pool.length), 1)[0];

  const topics = new Set(bitsOf(faults).map((bit) => TOPIC[bit]));
  const others = (Object.keys(CLAIMS) as Array<keyof typeof CLAIMS>).filter((t) => !topics.has(t) && !(ELECTRIC.test(kind) && (t === 'engine' || t === 'exhaust')));
  while (topics.size < 3 && others.length) topics.add(others.splice(Math.floor(r(20 + topics.size) * others.length), 1)[0]);
  // In a fixed order, or the lies would come first
  const ad = (Object.keys(CLAIMS) as Array<keyof typeof CLAIMS>).filter((t) => topics.has(t)).map((t, i) => pick(CLAIMS[t], 30 + i));
  const bargain = faults & FAULT.stolen ? 0.8 : 1;
  return {
    id: `${round}-${slot}`, slot, kind, faults, ad, model: modelsOf(kind)[0], color: Math.floor(r(3) * 10),
    ask: roundPrice(worth(kind) * (0.92 + r(4) * 0.2) * bargain), seller: pick(SELLERS, 5),
  };
}

let made: { round: number; offers: readonly Offer[] } = { round: -1, offers: [] };
export function currentOffers(): readonly Offer[] {
  const round = roundNow();
  if (made.round !== round) {
    const left = [...FOR_SALE];
    // Five different ones
    const kinds = SLOTS.map((_, slot) => left.splice(Math.floor(hash(round, 40 + slot) * left.length), 1)[0]);
    made = { round, offers: kinds.map((kind, slot) => makeOffer(round, slot, kind)) };
  }
  return made.offers;
}
export const offerName = (o: Offer): string => CATALOG[o.kind].name;
