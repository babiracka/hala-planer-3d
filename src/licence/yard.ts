import type { Position } from '../gps/roads';

/**
 * The manoeuvring yard of the driving test: a lane with a bend, driven forwards into the far box and backwards into
 * the first one. It lies on open ground next to the test centre, clear of houses, trees and streets.
 * Local axes: the street runs along +Z, on the side of +X. A leaf module.
 */
export const YARD = { x: -5719.8, z: 1070.1, rotY: (105 * Math.PI) / 180, width: 22, length: 30 } as const;
const [COS, SIN] = [Math.cos(YARD.rotY), Math.sin(YARD.rotY)];
export const yardToWorld = (lx: number, lz: number): Position => ({ x: YARD.x + lx * COS + lz * SIN, z: YARD.z - lx * SIN + lz * COS });
const toLocal = (x: number, z: number): [number, number] => {
  const [dx, dz] = [x - YARD.x, z - YARD.z];
  return [dx * COS - dz * SIN, dx * SIN + dz * COS];
};

/** Half of the lane's width, the boxes at its ends (m) */
export const LANE_HALF = 2.3;
export const BOX = 7;
/** From the street straight in, a quarter of a circle, straight on along the street */
const START = { x: 10.5, z: -11 } as const;
const IN = 8.5;
const RADIUS = 10;
const OUT = 12;
const BEND = (RADIUS * Math.PI) / 2;
export const LANE_LENGTH = IN + BEND + OUT;

/** Local point `s` metres along the lane, `side` metres off its middle */
export function laneAt(s: number, side = 0): [x: number, z: number] {
  if (s < IN) return [START.x - s, START.z + side];
  const x = START.x - IN;
  if (s > IN + BEND) return [x - RADIUS + side, START.z + RADIUS + s - IN - BEND];
  const a = (s - IN) / RADIUS;
  return [x - Math.sin(a) * (RADIUS - side), START.z + RADIUS - Math.cos(a) * (RADIUS - side)];
}
/** The other way round: `s` goes on past both ends */
function onLane(lx: number, lz: number): { s: number; side: number } {
  const x = START.x - IN - lx;
  const z = START.z + RADIUS - lz;
  if (x <= 0) return { s: IN + x, side: RADIUS - z };
  if (z <= 0) return { s: IN + BEND - z, side: RADIUS - x };
  return { s: IN + Math.atan2(x, z) * RADIUS, side: RADIUS - Math.hypot(x, z) };
}

export interface YardCar { x: number; z: number; rotY: number; width: number; length: number; speed: number }
/** `go`: to the first box */
export type YardPhase = 'go' | 'forward' | 'back';

const STILL = 0.3;
/** The bumper has to stop this close to the line at the end (m); this far past it is too far */
const CLOSE = 2.5;
const PAST = 0.3;

/** What comes of where the car is now: the same phase, the next one, `done` or `out` = over the line */
export function stepYard(phase: YardPhase, car: YardCar): YardPhase | 'done' | 'out' {
  const [fx, fz] = [Math.sin(car.rotY), Math.cos(car.rotY)];
  const at = (along: number, across: number) =>
    onLane(...toLocal(car.x + fx * along + fz * across, car.z + fz * along - fx * across));
  const [l, w] = [car.length / 2, car.width / 2];
  const inside = [at(l, w), at(l, -w), at(-l, w), at(-l, -w)].every((c) => Math.abs(c.side) <= LANE_HALF);
  const front = at(l, 0).s;
  const rear = at(-l, 0).s;
  const still = car.speed < STILL;
  const inStart = still && rear >= -PAST && rear <= CLOSE;
  if (phase === 'go') return inside && inStart && front > rear ? 'forward' : 'go';
  if (!inside || front > LANE_LENGTH + PAST || rear < -PAST) return 'out';
  if (phase === 'forward') return still && front >= LANE_LENGTH - CLOSE ? 'back' : 'forward';
  return inStart ? 'done' : 'back';
}

/** For GPS: what is still to be driven from (x, z) */
export function yardWay(phase: YardPhase, x: number, z: number): Position[] {
  if (phase === 'go') return [yardToWorld(...laneAt(0)), yardToWorld(...laneAt(BOX / 2))];
  const now = onLane(...toLocal(x, z)).s;
  const [from, to] = [Math.max(BOX / 2, Math.min(LANE_LENGTH - BOX / 2, now)), phase === 'back' ? BOX / 2 : LANE_LENGTH - BOX / 2];
  return Array.from({ length: 12 }, (_, i) => yardToWorld(...laneAt(from + ((to - from) * (i + 1)) / 12)));
}

/** Cones along both edges, local */
export const CONES: ReadonlyArray<readonly [x: number, z: number]> = [-1, 1].flatMap((side) =>
  Array.from({ length: 15 }, (_, i) => laneAt((LANE_LENGTH * i) / 14, side * (LANE_HALF + 0.2))));

/** The cone (local) is under the car */
export function hitsCone([cx, cz]: readonly [number, number], car: YardCar): boolean {
  const p = yardToWorld(cx, cz);
  const [dx, dz] = [p.x - car.x, p.z - car.z];
  const [fx, fz] = [Math.sin(car.rotY), Math.cos(car.rotY)];
  return Math.abs(dx * fx + dz * fz) < car.length / 2 + 0.1 && Math.abs(dx * fz - dz * fx) < car.width / 2 + 0.1;
}
