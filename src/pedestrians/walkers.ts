import type { BakedFlight } from '../utils/knockdownSim';
import type { Path, PathNode } from './paths';

/** The people around the player. A leaf module: the traffic looks here for whom to stop */
export interface Walker {
  id: number;
  /** Which of the figures, and its colours */
  body: number;
  top: string; legs: string; skin: string; hair: string; umbrella: string;
  size: number;
  path: Path;
  /** Walks towards this end, `s` metres from the other one */
  to: PathNode;
  s: number;
  /** To the right of the middle, as a part of the half width */
  side: number;
  /** Walks at this speed, and how fast right now (m/s) */
  speed: number;
  pace: number;
  phase: number;
  /** Height above the yard of the hall */
  x: number; z: number; y: number; yaw: number;
  /** 0-1, grows when somebody appears */
  scale: number;
  /** Stands there until then, and for how long already something is in the way (s) */
  pause: number;
  waited: number;
  /** Chosen ahead of time: where to go at the next node */
  next: Path | null;
  /** On a street that cars use */
  crossing: boolean;
  /** Lets the cars go first after all: they no longer stop */
  yields: boolean;
  /** performance.now() of the hit */
  fallen: { at: number; flight: BakedFlight } | null;
}
export const walkers: Walker[] = [];
