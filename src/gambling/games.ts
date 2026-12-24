/** Rules and odds of the games. Every payout includes the stake: 0 = lost, the stake itself = a draw. No React, no wallet */

const pick = (n: number): number => Math.floor(Math.random() * n);

// --- Slot machine: pays back about 92% ----------------------------------------------------------

export interface SlotSymbol { icon: string; name: string; /** Out of 20 on each reel */ weight: number; /** Times the stake for three */ three: number }
export const SYMBOLS: readonly SlotSymbol[] = [
  { icon: '🛞', name: 'opona', weight: 6, three: 5 },
  { icon: '⛽', name: 'paliwo', weight: 5, three: 8 },
  { icon: '🔧', name: 'klucz', weight: 4, three: 12 },
  { icon: '🏁', name: 'meta', weight: 3, three: 25 },
  { icon: '💎', name: 'diament', weight: 2, three: 100 },
];
/** Exactly two tyres, anywhere */
export const TWO_TYRES = 2;
const REEL = SYMBOLS.flatMap((s, i) => Array<number>(s.weight).fill(i));

export const spinSlots = (): number[] => [0, 1, 2].map(() => REEL[pick(REEL.length)]);
export function slotFactor(reels: readonly number[]): number {
  if (reels.every((r) => r === reels[0])) return SYMBOLS[reels[0]].three;
  return reels.filter((r) => r === 0).length === 2 ? TWO_TYRES : 0;
}

// --- Roulette with a single zero: pays back 36/37 -----------------------------------------------

/** Order on the wheel */
export const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export type RouletteColor = 'red' | 'black' | 'zero';
export const colorOf = (n: number): RouletteColor => (n === 0 ? 'zero' : RED.has(n) ? 'red' : 'black');

export interface OutsideBet { id: string; label: string; pays: number; wins: (n: number) => boolean }
export const OUTSIDE: readonly OutsideBet[] = [
  { id: 'd1', label: '1–12', pays: 3, wins: (n) => n >= 1 && n <= 12 },
  { id: 'd2', label: '13–24', pays: 3, wins: (n) => n >= 13 && n <= 24 },
  { id: 'd3', label: '25–36', pays: 3, wins: (n) => n >= 25 },
  { id: 'red', label: 'Czerwone', pays: 2, wins: (n) => colorOf(n) === 'red' },
  { id: 'black', label: 'Czarne', pays: 2, wins: (n) => colorOf(n) === 'black' },
  { id: 'even', label: 'Parzyste', pays: 2, wins: (n) => n > 0 && n % 2 === 0 },
  { id: 'odd', label: 'Nieparzyste', pays: 2, wins: (n) => n % 2 === 1 },
];
/** Stakes by field: a number, or the id of an outside bet */
export type RouletteBets = Readonly<Record<string, number>>;

export const spinRoulette = (): number => pick(37);
export const betSum = (bets: RouletteBets): number => Object.values(bets).reduce((a, b) => a + b, 0);
export const roulettePayout = (bets: RouletteBets, n: number): number =>
  (bets[String(n)] ?? 0) * 36 + OUTSIDE.reduce((sum, o) => sum + (o.wins(n) ? (bets[o.id] ?? 0) * o.pays : 0), 0);

// --- Blackjack: the dealer draws to 17, a blackjack pays 3 to 2 ---------------------------------

export interface Card { rank: string; suit: string }
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
/** From many decks: cards already out make no difference */
export const drawCard = (): Card => ({ rank: RANKS[pick(13)], suit: SUITS[pick(4)] });
export function handValue(cards: readonly Card[]): number {
  const sum = cards.reduce((n, c) => n + (c.rank === 'A' ? 1 : Number(c.rank) || 10), 0);
  return sum <= 11 && cards.some((c) => c.rank === 'A') ? sum + 10 : sum;
}
export const isBlackjack = (cards: readonly Card[]): boolean => cards.length === 2 && handValue(cards) === 21;

export function playDealer(dealer: readonly Card[]): Card[] {
  const cards = [...dealer];
  while (handValue(cards) < 17) cards.push(drawCard());
  return cards;
}
export function blackjackPayout(stake: number, player: readonly Card[], dealer: readonly Card[]): number {
  const [me, they] = [handValue(player), handValue(dealer)];
  if (me > 21) return 0;
  if (isBlackjack(player) !== isBlackjack(dealer)) return isBlackjack(player) ? stake * 2.5 : 0;
  return they > 21 || me > they ? stake * 2 : me === they ? stake : 0;
}
