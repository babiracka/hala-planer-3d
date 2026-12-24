/**
 * "Do 21:37": the rent of the hall. What it costs, what counts and who won, without React, the wallet or the room.
 * Node runs it as it is (scripts/check-rent.ts).
 */

/** 21 minutes and 37 seconds */
export const ROUND_S = 1297;
export const END_HOUR = 21 + 37 / 60;

export interface Round {
  id: string;
  /** 0 = January of the first year; goes on into the next years */
  month: number;
  rent: number;
  /** On the clock of the room (trafficClock), s */
  startsAt: number;
  endsAt: number;
  startPeers: string[];
}
export interface ResultRow { player: string; name: string; given: number; cash: number; cars: string[]; banked: number }
export interface RoundResult {
  round: string;
  /** When the time was up, on the clock of the room (s) */
  endedAt: number;
  month: number;
  rent: number;
  total: number;
  won: boolean;
  /** The one who gave most first */
  rows: ResultRow[];
  /** Players there at the end */
  present: string[];
  bailiff: string | null;
}

/** What an object of the kind `rent` carries (see rentItems.ts) */
export type RentItem =
  /** `month`: the one the hall is in. Only in a permanent hall, elsewhere everybody has their own */
  | { t: 'safe'; round: Round | null; result: RoundResult | null; month?: number }
  /** One for each player, changed by that player only */
  | { t: 'slip'; round: string; player: string; peer: string; name: string; start: boolean; banked: number }
  /** Money put in the safe, or a car handed over. Never changes */
  | { t: 'bag'; round: string; player: string; name: string; amount: number; car: { id: string; kind: string } | null };
export type Bag = Extract<RentItem, { t: 'bag' }>;
export type Slip = Extract<RentItem, { t: 'slip' }>;

export interface Month {
  name: string;
  /** What is different this month, for the letter from the owner */
  hook: string | null;
  season?: 'winter';
  weather?: 'snow' | 'storm';
  /** The fence buys no cars */
  fenceShut?: boolean;
}
const plain = (name: string): Month => ({ name, hook: null });
export const MONTHS: readonly Month[] = [
  { name: 'Styczeń', hook: 'Śnieg i ślisko', season: 'winter', weather: 'snow' },
  { name: 'Luty', hook: 'Zenek na urlopie: auta można tylko oddać w hali', fenceShut: true },
  { name: 'Marzec', hook: 'Burza', weather: 'storm' },
  ...['Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'].map(plain),
];
export const monthOf = (month: number): Month => MONTHS[month % 12];

const FIRST = 4000;
const STEP = 1000;
const YEAR_FACTOR = 1.5;
export const rentPerPlayer = (month: number): number =>
  Math.round(((FIRST + STEP * (month % 12)) * YEAR_FACTOR ** Math.floor(month / 12)) / 100) * 100;

/** What the clock in the hall shows */
export const roundHour = (round: Round, now: number): number => END_HOUR - Math.max(0, round.endsAt - now) / 3600;

/** Bags that count, in list order: of two cars of one kind only the first */
export function countedBags(items: readonly RentItem[], round: string): Bag[] {
  const kinds = new Set<string>();
  return items.filter((i): i is Bag => {
    if (i.t !== 'bag' || i.round !== round) return false;
    if (!i.car) return true;
    if (kinds.has(i.car.kind)) return false;
    kinds.add(i.car.kind);
    return true;
  });
}
export const safeTotal = (items: readonly RentItem[], round: string): number =>
  countedBags(items, round).reduce((sum, b) => sum + b.amount, 0);

/** The same draw on every computer, whatever the order of the list */
function lot(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function closeRound(round: Round, items: readonly RentItem[], presentPeers: readonly string[]): RoundResult {
  const rows = new Map<string, ResultRow>();
  const row = (player: string, name: string): ResultRow => {
    let r = rows.get(player);
    if (!r) rows.set(player, (r = { player, name, given: 0, cash: 0, cars: [], banked: 0 }));
    return r;
  };
  const slips = items.filter((i): i is Slip => i.t === 'slip' && i.round === round.id);
  for (const s of slips) row(s.player, s.name).banked = s.banked;
  for (const b of countedBags(items, round.id)) {
    const r = row(b.player, b.name);
    r.given += b.amount;
    if (b.car) r.cars.push(b.car.kind);
    else r.cash += b.amount;
  }
  const total = safeTotal(items, round.id);
  const won = total >= round.rent;
  const here = slips.filter((s) => presentPeers.includes(s.peer));
  const least = here.filter((s) => s.start).map((s) => rows.get(s.player)!)
    .sort((a, b) => a.given - b.given || lot(round.id + a.player) - lot(round.id + b.player))[0];
  return {
    round: round.id, endedAt: round.endsAt, month: round.month, rent: round.rent, total, won,
    rows: [...rows.values()].sort((a, b) => b.given - a.given),
    present: here.map((s) => s.player),
    bailiff: won || !least ? null : least.player,
  };
}

/** The month of the hall after a round */
export const monthAfter = (month: number, won: boolean): number => (won ? month + 1 : month);

/** What a player gets back of the surplus; 0 when lost */
export function refundOf(result: RoundResult, player: string): number {
  const given = result.rows.find((r) => r.player === player)?.given ?? 0;
  return result.won && result.total > 0 ? Math.floor(((result.total - result.rent) * given) / result.total) : 0;
}

/** How much of the cash may go into the safe: only what was earned in this round */
export const safeCash = (cash: number, earned: number, dropped: number): number => Math.max(0, Math.min(cash, earned - dropped));
