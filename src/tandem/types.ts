/** Drift in a pair: one leads, the other follows as close as it can, then they swap */

/** Why a run is worth nothing. `lost`: its result never came */
export type Fault = 'spin' | 'off' | 'slow' | 'lost';

/** What one driver got for one run, worked out on that driver's own computer (judge.ts) */
export interface Score {
  /** Whole points. Leader: angle, smoothness, line. Chaser: distance, angle, following the leader's moves */
  parts: [number, number, number];
  /** Taken off: braking on purpose (leader), hitting the leader (chaser) */
  penalty: number;
  fault: Fault | null;
}

export interface TandemRun {
  lead: Score | null;
  chase: Score | null;
}

export interface TandemDriver {
  peerId: string;
  nickname: string;
  carId: string;
  /** Standing in their box */
  ready: boolean;
}

export interface TandemState {
  id: string;
  /** Id of the course (courses.ts); the referee does not know them */
  place: string;
  phase: 'lobby' | 'staging' | 'countdown' | 'running' | 'break' | 'finished';
  /** The first one leads in even runs, the second one in odd runs */
  drivers: TandemDriver[];
  /** From 0; two make a round, a draw adds another round */
  run: number;
  runs: TandemRun[];
  /** Monotonic clock: the start of the run in `countdown` and `running`, otherwise when the phase ends by itself */
  at: number;
  /** Index of the winner, -1 = a draw. Only when finished */
  winner: number | null;
  /** The other one drove off or never came: whose fault the end is */
  quit?: string;
  /** Alone against the ghost of one's own run as the leader. `chase`: only the second half, against a saved one */
  solo?: 'both' | 'chase';
}

export type TandemAction =
  | { type: 'create'; place: string }
  | { type: 'join' | 'leave' | 'rematch'; id: string }
  | { type: 'ready'; id: string; run: number; ready: boolean }
  | { type: 'result'; id: string; run: number; score: Score };

export interface TandemPlayer {
  peerId: string;
  nickname: string;
  carId: string | null;
}
