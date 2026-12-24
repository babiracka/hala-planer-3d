import { eventPrize } from '../economy/rewards';
import { earn, isEconomyOn, zl } from '../economy/wallet';
import { clearGpsGoal, getGpsGoal, setGpsGoal } from '../gps/navigation';
import { onOwnHit } from './damage';
import { placeOf } from './scoring';
import type { EventState, GameEvent, Step } from './types';
import { getEventWorld, mySlot, nameOf, nearSlots, poseOf, sendAct, slotOfCar } from './world';

/**
 * One catalytic converter in the city; a point for every second with it in the car. It changes hands with a bump: the
 * game of either of the two says so, the leader's decides. Whoever leaves the car, the room or the district drops it.
 */

/** Where the timetable of the traffic has the most cars (public/traffic-city.bin), on a street. Go over the wire: new ones at the end */
const SPOTS: ReadonlyArray<readonly [name: string, x: number, z: number]> = [
  ['Skwer Krasińskiego', -8119, 2346], ['Psie Pole', -13276, -2146], ['plac Solidarności', -9050, 4416],
  ['Przyjaźni', -4056, 4883], ['Bałtycka', -11866, 3373], ['Kwiska', -10670, 6722], ['Drukarska', -6513, 3882],
  ['Tarczyński Arena', -12060, 9599], ['FAT', -6877, 6613], ['Kromera', -11962, 411], ['Bielany', -2065, 6804],
  ['Krynicka', -5630, 1648], ['Strzegomska', -8861, 8159], ['Siechnice', -1125, -4378],
];
const NAME = 'Gorący towar';
const RUN_S = 300;
/** From the start to the first one who picks it up */
const WAIT_S = 300;
const PROTECT_S = 5;
/** The district it must not leave (m) */
export const ZONE = 1300;
const PICK = 5;

/** `d`: who carries it (-1 = nobody), where it is, seconds of protection left, whether the clock runs already */
const CARRIER = 0;
const NOBODY = -1;
export const carrierOf = (s: EventState): number => s.d[CARRIER] ?? NOBODY;
export const cargoAt = (s: EventState): { x: number; z: number } => {
  const held = carrierOf(s) >= 0 ? poseOf(carrierOf(s)) : null;
  return held ?? { x: s.d[1], z: s.d[2] };
};
const spot = (p: number) => ({ name: SPOTS[p][0], x: SPOTS[p][1], z: SPOTS[p][2] });

// --- the leader ---
let protectedUntil = 0;
/** The leader counts in fractions, the others get whole points */
function carry(s: EventState, slot: number, now: number): Step {
  const at = poseOf(slot) ?? cargoAt(s);
  protectedUntil = now + PROTECT_S * 1000;
  const first = s.d[4] === 0;
  return { d: [slot, Math.round(at.x), Math.round(at.z), PROTECT_S, 1], ...(first && { until: now + RUN_S * 1000 }) };
}

// --- everybody ---
let goalAt = 0;
/** The GPS leads to it, unless we have it or have set a goal of our own meanwhile. The way is only worked out again when it has gone far */
function guide(s: EventState): void {
  const now = performance.now();
  const theirs = getGpsGoal();
  const our = theirs?.name.startsWith(NAME);
  if (carrierOf(s) === mySlot()) { if (our) clearGpsGoal(); goalAt = 0; return; }
  if (theirs && !our) return;
  const at = cargoAt(s);
  if (theirs && now - goalAt < 6000) return;
  if (theirs && Math.hypot(theirs.x - at.x, theirs.z - at.z) < 120) return;
  // Reached or closed by the player just now: not again at once
  if (!theirs && now - goalAt < 20_000) return;
  goalAt = now;
  setGpsGoal({ ...at, name: NAME, radius: 12 });
}
let askedAt = 0;
/** Every frame, while we take part: driven over it? */
export function stepPick(s: EventState): void {
  const now = performance.now();
  if (s.phase !== 'run' || carrierOf(s) >= 0 || now - askedAt < 700) return;
  const me = poseOf(mySlot());
  if (!me || Math.hypot(me.x - s.d[1], me.z - s.d[2]) > PICK) return;
  askedAt = now;
  sendAct([0]);
}
let tappedAt = 0;
function hit(s: EventState, target: string): void {
  const now = performance.now();
  const other = slotOfCar(target);
  const carrier = carrierOf(s);
  if (other < 0 || carrier < 0 || (carrier !== other && carrier !== mySlot()) || now - tappedAt < 500) return;
  tappedAt = now;
  sendAct([1, other]);
}

const metres = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m / 10) * 10} m`);

export const hotCargo: GameEvent = {
  name: NAME,
  text: () => 'Jeden katalizator dla wszystkich. Punkt za każdą sekundę z nim w aucie. Zabierasz go stuknięciem.',
  detail: (p) => `Okolica: ${spot(p).name}`,
  prize: (n) => (isEconomyOn() ? `do ${zl(eventPrize(1, n))}` : 'chwała'),
  min: 2,
  late: true,
  offerS: 90,
  variants: SPOTS.length,
  draw: () => {
    // Where the way is shortest for the one who is the furthest
    const { players } = getEventWorld();
    const poses = players.flatMap((q) => (q.slot === undefined ? [] : poseOf(q.slot) ?? []));
    return SPOTS.map((_, p) => ({ p, at: spot(p) })).filter(({ at }) => nearSlots(at).length >= 2)
      // Not always the very same one
      .map(({ p, at }) => ({ p, far: Math.max(0, ...poses.map((q) => Math.hypot(q.x - at.x, q.z - at.z))) + Math.random() * 2500 }))
      .sort((a, b) => a.far - b.far)[0]?.p ?? null;
  },
  place: (p) => ({ ...spot(p), name: `${NAME}: ${spot(p).name}`, radius: 40 }),
  start: (s, now) => ({ d: [NOBODY, spot(s.p).x, spot(s.p).z, 0, 0], until: now + WAIT_S * 1000 }),
  run: (s, now, dt) => {
    const carrier = carrierOf(s);
    if (carrier < 0) return null;
    const at = s.in.includes(carrier) ? poseOf(carrier) : null;
    const left = Math.max(0, Math.ceil((protectedUntil - now) / 1000));
    if (!at) return { d: [NOBODY, s.d[1], s.d[2], 0, 1] };
    const home = spot(s.p);
    if (Math.hypot(at.x - home.x, at.z - home.z) > ZONE) return { d: [NOBODY, home.x, home.z, 0, 1] };
    const rest = s.score.filter(([slot]) => slot !== carrier);
    const points = (s.score.find(([slot]) => slot === carrier)?.[1] ?? 0) + dt;
    return { d: [carrier, Math.round(at.x), Math.round(at.z), left, 1], score: [...rest, [carrier, points]] };
  },
  act: (s, from, [what, other], now) => {
    const carrier = carrierOf(s);
    if (what === 0) return carrier < 0 && poseOf(from) ? carry(s, from, now) : null;
    if (what !== 1 || now < protectedUntil || carrier < 0) return null;
    const next = carrier === from ? other : carrier === other ? from : NOBODY;
    return s.in.includes(next) && poseOf(next) ? carry(s, next, now) : null;
  },
  play: (s, mine) => {
    onOwnHit(mine ? (target) => hit(s, target) : null);
    if (mine) guide(s);
  },
  result: (s) => {
    const place = placeOf(s, mySlot());
    if (!place) return [];
    const sum = eventPrize(place, s.in.length);
    earn(sum, `${NAME}: miejsce ${place}`);
    return isEconomyOn() && sum ? [`Nagroda: ${zl(sum)}`] : [];
  },
  unit: (n) => `${n} s`,
  status: (s) => {
    const carrier = carrierOf(s);
    const me = poseOf(mySlot());
    const at = cargoAt(s);
    const far = me ? `, ${metres(Math.hypot(at.x - me.x, at.z - me.z))} stąd` : '';
    if (carrier === mySlot()) {
      const home = spot(s.p);
      const edge = me ? ZONE - Math.hypot(me.x - home.x, me.z - home.z) : ZONE;
      return <><h3>Masz towar!</h3><p>{edge < 250 ? `Zawróć: za ${metres(edge)} kończy się okolica i stracisz towar`
        : s.d[3] > 0 ? `Nikt Ci go nie zabierze jeszcze przez ${s.d[3]} s` : 'Nie daj się stuknąć'}</p></>;
    }
    if (carrier >= 0) return <><h3>Towar ma {nameOf(carrier)}</h3><p>{s.d[3] > 0 ? `Jeszcze ${s.d[3]} s ochrony` : 'Stuknij to auto, żeby zabrać towar'}{far}</p></>;
    return <><h3>Towar leży na ulicy</h3><p>{me ? `Najedź na niego${far}` : 'Wsiądź do auta i najedź na niego'}</p></>;
  },
};
