import { billFine, eventPrize } from '../economy/rewards';
import { earn, isEconomyOn, payFine, zl } from '../economy/wallet';
import { onOwnHit } from './damage';
import { placeOf, pointsOf } from './scoring';
import type { EventState, GameEvent } from './types';
import { freeSlots, mySlot, poseOf, sendAct } from './world';

/**
 * Who does the most damage in the city. Everybody's own game counts what its car hits, as it does for the police, and
 * tells the leader the sum. Other players' cars and those of the hall are worth nothing.
 */

const RUN_S = 180;
/** Slower is only leaning on something (m/s) */
const MIN_SPEED = 2;
/** The same car or tram again counts after so long (ms) */
const AGAIN_MS = 5000;
const LAMP = 3500;
const FURNITURE = 900;
const TRAM = 12_000;
/** Of a sum the others may send */
export const MAX_BILL = 9_999_999;

function priceOf(target: string, speed: number): number {
  if (target === 'lamp') return LAMP;
  if (target === 'furniture') return FURNITURE;
  if (speed < MIN_SPEED) return 0;
  const bodywork = Math.min(9000, 250 + speed ** 1.6 * 60);
  if (target.startsWith('traffic:') || target.startsWith('parked:')) return bodywork;
  if (target.startsWith('police:')) return bodywork * 2;
  return target.startsWith('rail:') ? TRAM : 0;
}

let own = { id: 0, sum: 0, sent: 0 };
const hits = new Map<string, number>();
function count(target: string, speed: number): void {
  const price = priceOf(target, speed);
  if (!price) return;
  const now = performance.now();
  // A lamp or a bench has no number, and each of them falls only once
  if (target !== 'lamp' && target !== 'furniture') {
    if (now - (hits.get(target) ?? -Infinity) < AGAIN_MS) return;
    hits.set(target, now);
  }
  own.sum += Math.round(price / 10) * 10;
}
/** Ours at once, without waiting for the leader */
export const ownBill = (s: EventState): number => (own.id === s.id ? own.sum : 0);

export const cityBill: GameEvent = {
  name: 'Rachunek za miasto',
  text: () => 'Kto w 3 minuty narobi najwięcej szkód? Na koniec każdy dostaje mandat.',
  detail: () => 'Liczą się auta w ruchu i zaparkowane, latarnie, ławki, kosze i tramwaje. Auta graczy nie.',
  prize: (n) => (isEconomyOn() ? zl(eventPrize(1, n)) : 'chwała'),
  min: 2,
  late: true,
  offerS: 60,
  variants: 1,
  draw: () => (freeSlots().length >= 2 ? 0 : null),
  start: (_, now) => ({ until: now + RUN_S * 1000 }),
  run: () => null,
  act: (s, from, [sum]) => {
    if (sum < pointsOf(s, from) || sum > MAX_BILL) return null;
    return { score: [...s.score.filter(([slot]) => slot !== from), [from, sum]] };
  },
  play: (s, mine) => {
    onOwnHit(mine ? count : null);
    if (!mine) return;
    // Back in after a break: what the leader knows of us still counts
    if (own.id !== s.id) { own = { id: s.id, sum: pointsOf(s, mySlot()), sent: 0 }; hits.clear(); }
    if (own.sum === own.sent) return;
    own.sent = own.sum;
    sendAct([Math.min(MAX_BILL, own.sum)]);
  },
  result: (s) => {
    if (!isEconomyOn()) return [];
    const fine = billFine(pointsOf(s, mySlot()));
    const prize = placeOf(s, mySlot()) === 1 ? eventPrize(1, s.in.length) : 0;
    payFine(fine, 'Mandat za szkody w mieście');
    if (prize) earn(prize, 'Rachunek za miasto: wygrana');
    return [...(prize ? [`Nagroda: ${zl(prize)}`] : []), `Mandat: ${zl(fine)}`];
  },
  unit: zl,
  status: (s) => <><h3>{zl(ownBill(s))}</h3><p>{poseOf(mySlot()) ? 'Tyle szkód masz na koncie' : 'Wsiądź do auta: liczą się tylko szkody zrobione autem'}</p></>,
};
