import { meetPrize } from '../economy/rewards';
import { isEconomyOn, zl } from '../economy/wallet';
import { LOTS, spotGoal } from '../meet/lots';
import { cancelMeet, getMeet, startMeet } from '../meet/meet';
import type { GameEvent } from './types';
import { mySlot, nearSlots } from './world';

/** The meet of src/meet, announced ahead. From the start on that one runs by itself, with its own panel */

const canMeet = (lot: number): boolean => nearSlots(LOTS[lot]).length >= 2;
/** Seconds the meet itself may need to appear */
let startedAt = 0;

export const meetEvent: GameEvent = {
  name: 'Zlot',
  text: () => 'Dojedź na parking i pokaż auto. Na najlepsze głosujecie mignięciem świateł.',
  detail: (p) => LOTS[p].name + (LOTS[p].note ? ` (${LOTS[p].note})` : ''),
  prize: (n) => (isEconomyOn() ? `${zl(meetPrize(Math.max(2, n)))} za rundę` : 'tytuł na resztę wieczoru'),
  min: 2,
  late: true,
  offerS: 180,
  variants: LOTS.length,
  draw: () => {
    // Those with a day of their own wait for it
    const lots = LOTS.map((_, i) => i).filter((i) => !LOTS[i].weekly && canMeet(i));
    return !getMeet() && lots.length ? lots[Math.floor(Math.random() * lots.length)] : null;
  },
  place: (p) => spotGoal(LOTS[p]),
  start: (s, now) => {
    startMeet(s.p);
    startedAt = now;
    return { until: Infinity };
  },
  run: (_, now) => (getMeet() || now - startedAt < 3000 ? null : { end: 'done' }),
  abort: () => { if (getMeet()?.run === mySlot()) cancelMeet(); },
  // MeetHud has it all
  status: () => null,
};
