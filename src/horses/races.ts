import { hash } from '../police/posts';
import { trafficClock } from '../traffic/trafficSim';
import { DISTANCE } from './track';

/**
 * The races. Each follows from its number alone and the number from the clock of the room, so everybody sees the same
 * horses run the same race and nothing has to be sent. Bets on a race are taken until it starts, also while the one
 * before it is on.
 */
export const FIELD = 8;
/** One race starts every so often (s) */
export const PERIOD = 200;
/** The horses stand in the stalls this long before the start, and are out of sight this long after the winner's time */
export const LINE_UP = 45;
const RUN_OUT = 26;
/** The winner takes about that long */
const WIN_TIME = DISTANCE / 17.4;
/** Results are official: everybody is in */
const OFFICIAL = 9;

export interface Runner {
  name: string;
  /** Coat, and the colours of the jockey */
  coat: string;
  silks: string;
  /** Chances to win, and to come in among the first three */
  win: number;
  top3: number;
  /** Time at the finish (s) */
  time: number;
}
export interface Race {
  id: number;
  runners: readonly Runner[];
  /** Numbers of the horses as they finish, the winner first */
  order: readonly number[];
}

const STABLE = [
  'Turbo Owies', 'Siwy Dym', 'Kasztan Zenka', 'Ostatnia Rata', 'Pan Marchewa', 'Gniady Diesel', 'Szara Strefa', 'Bez Hamulców', 'Druga Podkowa',
  'Galop Teściowej', 'Kopyto Losu', 'Babcia Pędzi', 'Cichy Kredyt', 'Lewy Sierpowy', 'Wujek Dobra Rada', 'Zimny Start', 'Rżenie o Świcie',
  'Trzeci Bieg', 'Król Krzyków', 'Sianokosy', 'Pewniak Heńka', 'Mokra Robota', 'Urwany Tłumik', 'Damka z Borka',
];
const COATS = ['#7a4422', '#4a2c1a', '#9c5a2b', '#2b211d', '#b9b4ab', '#6b3a20', '#8a6a48', '#d8d2c6'];
/** By the number of the horse, like the saddlecloths of the real ones */
export const SILKS = ['#e02b2b', '#f4f4f4', '#2158d8', '#ffd21f', '#1f9d4d', '#23262b', '#ff7a1a', '#ff7ac0'] as const;

const cache = new Map<number, Race>();
export function getRace(id: number): Race {
  const known = cache.get(id);
  if (known) return known;
  const r = (salt: number): number => hash(id, salt);
  const horses = STABLE.map((_, i) => i).sort((a, b) => r(100 + a) - r(100 + b)).slice(0, FIELD);
  // How good a horse is, and how it feels today
  const weight = horses.map((h, i) => Math.exp(1.5 * hash(h, 7) + 1.3 * r(10 + i)));
  const total = weight.reduce((a, b) => a + b, 0);
  const win = weight.map((w) => w / total);
  // Gumbel noise on the logarithm: whoever comes first does so with exactly the chance above
  const score = win.map((p, i) => Math.log(p) - Math.log(-Math.log(Math.min(1 - 1e-9, Math.max(1e-9, r(30 + i))))));
  const order = score.map((_, i) => i).sort((a, b) => score[b] - score[a]);
  const time: number[] = [];
  order.forEach((h, place) => {
    time[h] = place === 0 ? WIN_TIME : time[order[place - 1]] + 0.07 + Math.min(1, 0.55 * (score[order[place - 1]] - score[h]));
  });
  const race: Race = {
    id, order,
    runners: horses.map((h, i) => ({
      name: STABLE[h], coat: COATS[Math.floor(hash(h, 3) * COATS.length)], silks: SILKS[i], win: win[i], top3: topThree(win, i), time: time[i],
    })),
  };
  cache.set(id, race);
  if (cache.size > 12) cache.delete(cache.keys().next().value!);
  return race;
}

/** Chance of `a` first and `b` second */
export const exactChance = (win: readonly number[], a: number, b: number): number => (win[a] * win[b]) / (1 - win[a]);
function topThree(win: readonly number[], me: number): number {
  let p = win[me];
  win.forEach((_, a) => {
    if (a === me) return;
    p += exactChance(win, a, me);
    win.forEach((__, b) => { if (b !== me && b !== a) p += (exactChance(win, a, b) * win[me]) / (1 - win[a] - win[b]); });
  });
  return p;
}

// --- Time ---------------------------------------------------------------------------------------

export const startOf = (id: number): number => id * PERIOD;
/** The race bets are taken on now */
export const openRace = (): number => Math.floor(trafficClock() / PERIOD) + 1;
/** Seconds since its start, negative before */
export const raceTime = (id: number): number => trafficClock() - startOf(id);
export const isOfficial = (id: number): boolean => raceTime(id) > WIN_TIME + OFFICIAL;
/** The race whose horses are out there, null = between two */
export function raceOnCourse(): number | null {
  const next = openRace();
  if (raceTime(next) > -LINE_UP) return next;
  return raceTime(next - 1) < WIN_TIME + RUN_OUT ? next - 1 : null;
}
/** "14:23" */
export const startText = (id: number): string => new Date(startOf(id) * 1000).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const leftText = (s: number): string => { const n = Math.max(0, Math.ceil(s)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };

// --- The run ------------------------------------------------------------------------------------

/** Takes them this long to get going (s) */
const GET_GOING = 2.2;
const PACE = DISTANCE / (WIN_TIME - GET_GOING * (1 - Math.exp(-WIN_TIME / GET_GOING)));
const pace = (t: number): number => PACE * (t - GET_GOING * (1 - Math.exp(-t / GET_GOING)));
const EASY = 5;

/** Metres run since the stalls, `t` seconds after the start */
export function runAt(race: Race, i: number, t: number): number {
  if (t <= 0) return 0;
  const { time } = race.runners[i];
  if (t >= time) {
    // Over the line, down to a canter
    const more = t - time;
    return DISTANCE + EASY * more + (PACE - EASY) * 3.5 * (1 - Math.exp(-more / 3.5));
  }
  const u = t / time;
  // What a horse loses to the winner it loses late; before that the lead changes
  const steady = pace(t - (time - WIN_TIME) * u ** 2.2);
  const sway = Math.sin(u * 9 + hash(race.id, 50 + i) * 6.3) * 6 + Math.sin(u * 21 + hash(race.id, 60 + i) * 6.3) * 2.2;
  return steady + sway * Math.sin(Math.PI * u) * Math.min(1, t / 15);
}
/** The numbers of the horses from the first to the last right now */
export function orderAt(race: Race, t: number): number[] {
  if (t > WIN_TIME + OFFICIAL) return [...race.order];
  const run = race.runners.map((r, i) => (t >= r.time ? 1e6 - r.time : runAt(race, i, t)));
  return run.map((_, i) => i).sort((a, b) => run[b] - run[a]);
}
