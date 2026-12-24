import type { SceneObject } from '../types';
import type { EngineSpec, EngineState } from './engineModel';
import { carEngineSpec } from './noCat';
import type { RemoteCarLiveState } from './multiplayer';

/**
 * Exhaust bangs of every car. One event is both heard (CarAudio) and seen (ExhaustFlames): each reads
 * the queue with its own cursor and acts at the event's time, so sound and fire cannot drift apart,
 * and the fire works with the sound off. Fixed ring of reused objects, nothing allocated per bang.
 */
export interface ExhaustPop {
  carId: string;
  /** performance.now() at which it goes off (up to a few hundred ms ahead) */
  at: number;
  /** 0..1, loudness and size of the flame */
  strength: number;
  /** Playback rate of the sample */
  rate: number;
}

const SIZE = 64;
const ring: ExhaustPop[] = Array.from({ length: SIZE }, () => ({ carId: '', at: 0, strength: 0, rate: 1 }));
/** Number of events ever queued: a reader's cursor is the last value it has seen */
let head = 0;

/** Later than this the event is skipped (tab was hidden, sound has just been switched on) */
const STALE_MS = 200;

export function popCursor(): number {
  return head;
}

/** Calls `visit` for each event queued after `cursor`; returns the new cursor */
export function readPops(cursor: number, now: number, visit: (pop: ExhaustPop, now: number) => void): number {
  for (let i = Math.max(cursor, head - SIZE); i < head; i++) {
    const pop = ring[i % SIZE];
    if (now - pop.at < STALE_MS) visit(pop, now);
  }
  return head;
}

function queuePops(carId: string, spec: EngineSpec, count: number, now: number): void {
  let at = now;
  for (let i = Math.min(count, 5); i > 0; i--) {
    const pop = ring[head % SIZE];
    pop.carId = carId;
    pop.at = at;
    pop.strength = Math.min(1, 0.35 + 0.3 * spec.popChance + 0.4 * Math.random());
    pop.rate = 0.75 + Math.random() * 0.5;
    head++;
    at += 40 + Math.random() * 90;
  }
}

/** Bangs the engine model has just produced -> events. Returns how many. Call after every engine step. */
export function flushPops(carId: string, st: EngineState, spec: EngineSpec, now: number): number {
  const count = Math.min(st.pendingPops, 5);
  st.pendingPops = 0;
  if (count > 0) queuePops(carId, spec, count, now);
  return count;
}

/** Bangs of the car driven here, modulo 256: goes out with every packet, so a lost one skips nothing */
let sentPops = 0;
export function countLocalPops(n: number): void {
  sentPops = (sentPops + n) & 255;
}
export function localPopCounter(): number {
  return sentPops;
}

/** Other players' bangs, from the counter in their packets */
export function queueRemotePops(remotes: Map<string, RemoteCarLiveState>, cars: Map<string, SceneObject>, now: number): void {
  for (const rc of remotes.values()) {
    const counter = rc.engine?.[4];
    if (counter === undefined) continue;
    const fresh = rc.popsSeen === undefined ? 0 : (counter - rc.popsSeen) & 255;
    rc.popsSeen = counter;
    // A big jump is another driver in the same car or a long gap, not a burst
    if (fresh === 0 || fresh > 16) continue;
    const car = cars.get(rc.carId);
    if (!car) continue;
    const spec = carEngineSpec(car);
    if (spec.clatter === 0) queuePops(rc.carId, spec, fresh, now);
  }
}
