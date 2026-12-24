import type { ReactNode } from 'react';

export const PHASES = ['offer', 'run', 'result', 'over'] as const;
export type EventPhase = (typeof PHASES)[number];
export const WHY = ['done', 'cancel', 'few', 'hold', 'empty'] as const;
export type Why = (typeof WHY)[number];

/** As it goes over the wire, every second. Players are slots of the roster: the whole message has 500 characters */
export interface EventState {
  id: number;
  /** Place in EVENTS */
  ev: number;
  phase: EventPhase;
  /** What the event was drawn with: a stage, a car park, a place in the city */
  p: number;
  /** Who takes part, in the order they signed up */
  in: number[];
  /** Offer only: who said no */
  no: number[];
  score: Array<[slot: number, points: number]>;
  /** The event's own numbers */
  d: number[];
  /** Rally only: the race it has opened */
  race: string;
  why: Why;
}

export interface Place { x: number; z: number; name: string; radius: number }

/** What a step of the event changes; `until`: performance.now() at the end of the phase. `end`: it is over */
export type Step = (Partial<EventState> & { until?: number; end?: Why | 'result' }) | null;

/**
 * One event. A new one is an entry in EVENTS (catalog.ts) and a file with these. `start`, `run` and `act` are called
 * only in the game of the room's leader, `play` and `result` in everybody's.
 */
export interface GameEvent {
  name: string;
  /** One sentence on the card */
  text: (p: number) => string;
  /** Where or in what conditions, under it */
  detail?: (p: number) => string;
  prize: (players: number) => string;
  /** Fewer players signed up: it does not take place */
  min: number;
  max?: number;
  /** May also be offered to somebody who plays alone */
  solo?: boolean;
  /** Can be entered after the start */
  late: boolean;
  offerS: number;
  /** Draws `p`; null = not possible now */
  draw: () => number | null;
  /** Number of values of `p` */
  variants: number;
  /** GPS goal for those who sign up */
  place?: (p: number) => Place;
  start: (s: EventState, now: number) => Step;
  /** Twice a second */
  run: (s: EventState, now: number, dt: number) => Step;
  /** Something one of the players' games has sent with `sendAct` */
  act?: (s: EventState, from: number, data: number[], now: number) => Step;
  /** Broken off by the leader or by another mode */
  abort?: (s: EventState) => void;
  /** Twice a second while it runs; `mine`: we take part. `left`: seconds, -1 = no end set */
  play?: (s: EventState, mine: boolean, left: number) => void;
  /** Once, at the end: our prize or our fine, as lines for the board */
  result?: (s: EventState) => string[];
  unit?: (points: number) => string;
  /** While it runs, instead of its usual panel. Null: another panel of the game shows it */
  status: (s: EventState, left: number) => ReactNode;
}
