/**
 * Speedway heats at the Olympic Stadium. A heat follows from its number alone, and the number from the clock that a room
 * shares, so everybody watches the same race and nothing goes over the network. No React, no wallet.
 */
import { trafficClock } from '../traffic/trafficSim';
import { TRACK_LENGTH } from './track';

/** Seconds: a heat starts every CYCLE, bets close shortly before its start */
export const CYCLE = 150;
export const START = 75;
export const BETS_CLOSE = START - 5;
export const LAPS = 4;
/** From the tapes to full speed, and from the flag to a halt */
const [LAUNCH, BRAKE] = [3, 7];
const DISTANCE = LAPS * TRACK_LENGTH;
/** Part of the stakes that comes back on average, as on the slot machines */
const RETURN = 0.92;

export interface SpeedwayRider { name: string; /** -1..1 */ skill: number }
/** All made up */
const POOL: readonly SpeedwayRider[] = [
  { name: 'Zenon Szlaka', skill: 1 }, { name: 'Tadek Metanol', skill: 0.8 }, { name: 'Kuba Wirażyk', skill: 0.6 },
  { name: 'Heniek Sprzęgło', skill: 0.4 }, { name: 'Bolo Koleina', skill: 0.2 }, { name: 'Rysiek Taśma', skill: 0.1 },
  { name: 'Mirek Banda', skill: -0.1 }, { name: 'Wiesiek Gaźnik', skill: -0.2 }, { name: 'Staszek Szpryca', skill: -0.4 },
  { name: 'Leszek Deflektor', skill: -0.6 }, { name: 'Józek Kevlar', skill: -0.8 }, { name: 'Gienek Defekt', skill: -1 },
];
/** Helmets by starting gate, from the inside, as the rules have it */
export const HELMETS = [
  { name: 'czerwony', color: '#e0252b' }, { name: 'niebieski', color: '#2f6fe4' }, { name: 'biały', color: '#f4f4f0' }, { name: 'żółty', color: '#ffd21f' },
] as const;

export interface Heat {
  no: number;
  /** By gate */
  riders: SpeedwayRider[];
  /** Chance to win, by gate */
  chance: number[];
  /** Gates in the order of the finish */
  order: number[];
  /** Seconds from the start to the flag, by gate */
  times: number[];
  wobble: Array<{ size: number; pace: number; phase: number }>;
}

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function make(no: number): Heat {
  const rnd = random(Math.imul(no, 2654435761));
  const pool = [...POOL];
  const riders = HELMETS.map(() => pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  // Skill, the form of the day, and a little for the inside gate
  const weight = riders.map((r, gate) => Math.exp(0.7 * r.skill + 0.8 * (rnd() - 0.5) + 0.06 * (1.5 - gate)));
  const sum = weight.reduce((a, b) => a + b, 0);
  // Places drawn one after another by weight: this is what makes the odds below exact
  const order: number[] = [];
  const left = [0, 1, 2, 3];
  while (left.length) {
    let r = rnd() * left.reduce((s, g) => s + weight[g], 0);
    let i = 0;
    while (i < left.length - 1 && (r -= weight[left[i]]) > 0) i++;
    order.push(...left.splice(i, 1));
  }
  const times: number[] = [];
  let time = 60 + 2 * rnd();
  for (const g of order) { times[g] = time; time += 0.2 + 1.4 * rnd() ** 2; }
  return {
    no, riders, chance: weight.map((w) => w / sum), order, times,
    wobble: riders.map(() => ({ size: 3 + 3 * rnd(), pace: 0.12 + 0.12 * rnd(), phase: rnd() * 6.28 })),
  };
}

let kept: Heat | null = null;
export function heatOf(no: number): Heat {
  if (kept?.no !== no) kept = make(no);
  return kept;
}
export const heatClock = (): { no: number; t: number } => {
  const now = trafficClock();
  const no = Math.floor(now / CYCLE);
  return { no, t: now - no * CYCLE };
};
/** As in a league match: 15 heats */
export const heatName = (no: number): string => `Bieg ${(no % 15) + 1}`;
export const heatEnd = (h: Heat): number => START + h.times[h.order[3]];

/** Metres from the start line, `t` seconds into the cycle */
export function ridden(h: Heat, gate: number, t: number): number {
  const [run, T] = [t - START, h.times[gate]];
  if (run <= 0) return 0;
  const top = DISTANCE / (T - LAUNCH / 2);
  if (run >= T) { const b = Math.min(run - T, BRAKE); return DISTANCE + top * (b - (b * b) / (2 * BRAKE)); }
  const { size, pace, phase } = h.wobble[gate];
  // Somebody is always gaining or losing on the way, but the flag falls at the time drawn before
  const swing = size * Math.sin(Math.PI * (run / T)) ** 2 * Math.sin(run * pace * 2 + phase);
  return (run < LAUNCH ? (top * run * run) / (2 * LAUNCH) : top * (run - LAUNCH / 2)) + swing;
}
/** Gates from the first to the last right now */
export function standing(h: Heat, t: number): number[] {
  if (t <= START) return [0, 1, 2, 3];
  const key = (g: number) => (t - START >= h.times[g] ? 2 * DISTANCE - h.times[g] : ridden(h, g, t));
  return [0, 1, 2, 3].sort((a, b) => key(b) - key(a));
}
export function lapOf(h: Heat, t: number): number {
  return Math.min(LAPS, 1 + Math.floor(Math.max(...h.riders.map((_, g) => ridden(h, g, t))) / TRACK_LENGTH));
}

/** What one zloty turns into, the stake included. One gate: the winner; two: the first and the second in this order */
export function oddsOf(h: Heat, picks: readonly number[]): number {
  const [a, b] = picks;
  const p = h.chance[a] * (b === undefined ? 1 : h.chance[b] / (1 - h.chance[a]));
  return Math.max(1.05, Math.floor((RETURN / p) * 20) / 20);
}
export const isHit = (h: Heat, picks: readonly number[]): boolean => picks.every((g, i) => h.order[i] === g);
