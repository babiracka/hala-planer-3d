import type { ObjectKind } from '../types';
import type { CarTuning } from '../utils/carTuning';

/** What a seeker drives in the round: a copy of a car of theirs */
export interface RoundCar { kind: ObjectKind; color?: string; tuning?: CarTuning }

export interface ChameleonPlayer {
  peerId: string;
  nickname: string;
  /** Number in the round: part of the id of their car */
  slot: number;
  car: RoundCar | null;
  /** Stands at the start, with the streets around loaded */
  ready: boolean;
  /** Innocent drivers they bumped into */
  mistakes: number;
  /** x, z, heading, height of the street */
  start: Spot;
}

export type Spot = [x: number, z: number, yaw: number, y: number];
export interface Goal { name: string; x: number; z: number; done: boolean }

export type Ending =
  /** The seekers win */
  | 'hit' | 'late'
  /** The chameleon wins */
  | 'escaped'
  /** Nobody: the chameleon or all the seekers went away */
  | 'void';

export interface ChameleonResult {
  ending: Ending;
  /** Who bumped into the chameleon */
  by: string | null;
  /** x, z, x, z… */
  trail: number[];
  /** Who had been closest without knowing, how close (m) and where */
  closest: { nickname: string; distance: number; x: number; z: number } | null;
}

export interface ChameleonState {
  phase: 'lobby' | 'prepare' | 'running' | 'finished';
  /** Different for every round, also after the referee starts anew */
  round: number;
  players: ChameleonPlayer[];
  chameleon: string | null;
  /** Its car: index in the traffic's models (trafficFleet.ts) and paints */
  model: number;
  color: number;
  /** Index in areas.json */
  area: number;
  goals: Goal[];
  /** Referee's clock (ms), translated to ours on arrival. The seekers may go from `huntAt` on */
  huntAt: number;
  endAt: number;
  /** The chameleon stood about or left the area: it is somewhere in this circle */
  hint: { x: number; z: number; radius: number; until: number; why: 'idle' | 'away' } | null;
  result: ChameleonResult | null;
}

export type ChameleonAction =
  /** Opens the lobby if there is none */
  | { type: 'join'; car: RoundCar | null }
  | { type: 'leave' }
  /** Also the rematch */
  | { type: 'start' }
  | { type: 'ready' }
  | { type: 'hit' }
  | { type: 'miss' }
  | { type: 'idle' };
