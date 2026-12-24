import { meetPrize } from '../economy/rewards';
import { isEconomyOn, zl } from '../economy/wallet';
import { LOTS } from '../meet/lots';
import { cancelMeet, getMeet, startMeet } from '../meet/meet';
import type { GameEvent } from './types';
import { mySlot, nearSlots } from './world';

/** The meet of src/meet, announced ahead. From the start on that one runs by itself, with its own panel */

/** The meet at the mill (LOTS[0]) has its own day; Warsaw time, wherever the leader is */
export const KSW_LOT = 0;
const KSW_HOUR = 18;
/** Minutes before it: nothing else is drawn, and it is announced */
const QUIET_MIN = 15;
const AHEAD_MIN = 5;
/** Something was on at six: still worth it so long after */
const LATE_MIN = 15;
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** `quiet`: leave it room. `left`: seconds to announce it with, null = not now */
export function kswMeet(date = new Date()): { quiet: boolean; left: number | null } {
  const part = Object.fromEntries(clock.formatToParts(date).map((p) => [p.type, p.value]));
  const to = part.weekday === 'Thu' ? KSW_HOUR * 3600 - Number(part.hour) * 3600 - Number(part.minute) * 60 - Number(part.second) : Infinity;
  const quiet = to <= QUIET_MIN * 60 && to > -LATE_MIN * 60;
  return { quiet, left: quiet && to <= AHEAD_MIN * 60 ? Math.max(90, to) : null };
}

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
    // The mill waits for its Thursday
    const lots = LOTS.map((_, i) => i).filter((i) => i !== KSW_LOT && canMeet(i));
    return !getMeet() && lots.length ? lots[Math.floor(Math.random() * lots.length)] : null;
  },
  place: (p) => ({ x: LOTS[p].x, z: LOTS[p].z, name: `Spot: ${LOTS[p].name}`, radius: LOTS[p].radius - 25 }),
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
