import type { Plate, Rail, Ring } from '../tileFormat';
import { box, type Site } from './footprints';

/**
 * Multi-storey car parks one can drive through. A description of a dozen numbers gives the floors, ramps and walls
 * that physics feels (`garageSite`) and the model (`garageModel.ts`). No three.js in here.
 *
 *   t                    A box, `length` along s and `width` along t. The ramps lie one above the other in a lane
 *   ^  [ bays          ]  on the +t side: up along +s, then back past the bays to the foot of the next one.
 *   |  <-- aisles <--     Cars enter on the ground at the end of -s.
 *   |  [====ramp up===>]
 *   +--> s
 *
 * To add one: a `GarageSpec`, a landmark with `...garageSite(spec)` in sites.ts, its id in model.ts and
 * `garageModel(spec)` in landmarkWorker.ts.
 */
export interface GarageSpec {
  /** Middle, and the direction (radians, from +x towards +z) of its length: cars drive in this way */
  x: number;
  z: number;
  turn: number;
  length: number;
  /** Rows of bays with an aisle between each two; the ramp lane comes on top of that */
  aisles: number;
  /** Decks above the ground floor, the open roof is the last one */
  decks: number;
  /** Height above the yard of the hall */
  ground: number;
  accent: string;
}

/** From floor to floor (m): the camera behind a car climbing a ramp has to fit under the next one */
export const STOREY = 3.5;
export const LANE = 6;
export const RAMP = 29;
/** Free of bays at both ends, where one turns */
export const TURN = 7.5;
export const BAY = 2.6;
export const BAY_DEPTH = 5;
const AISLE = 6.4;
/** Headroom of the way in */
export const GATE = { half: 3.4, top: 2.9 };
export const RAILING = 1.05;
const PILLAR = 0.22;

export const garageWidth = (g: GarageSpec): number => g.aisles * (2 * BAY_DEPTH + AISLE) + LANE;
/** Where the ramp lane begins */
export const laneAt = (g: GarageSpec): number => garageWidth(g) / 2 - LANE;
export function garageFrame(g: GarageSpec): (s: number, t: number) => [number, number] {
  const [c, n] = [Math.cos(g.turn), Math.sin(g.turn)];
  return (s, t) => [g.x + c * s - n * t, g.z + n * s + c * t];
}

export interface Bay { s: number; t: number; /** +1 = the car's nose points to +t */ side: 1 | -1 }
/** Bays of one floor; the same on all of them */
export function garageBays(g: GarageSpec): Bay[] {
  const out: Bay[] = [];
  const n = Math.floor((g.length - 2 * TURN) / BAY);
  for (let a = 0; a < g.aisles; a++) {
    const t0 = -garageWidth(g) / 2 + a * (2 * BAY_DEPTH + AISLE);
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5 - n / 2) * BAY;
      out.push({ s, t: t0 + BAY_DEPTH / 2, side: -1 }, { s, t: t0 + BAY_DEPTH * 1.5 + AISLE, side: 1 });
    }
  }
  return out;
}

/** Pillars between every second pair of bays, at their open ends */
export function garagePillars(g: GarageSpec): Array<[number, number]> {
  const n = Math.floor((g.length - 2 * TURN) / BAY);
  const out: Array<[number, number]> = [];
  for (let a = 0; a < g.aisles; a++) {
    const t0 = -garageWidth(g) / 2 + a * (2 * BAY_DEPTH + AISLE);
    for (let i = 0; i <= n; i += 2) for (const t of [t0 + BAY_DEPTH - 0.6, t0 + BAY_DEPTH + AISLE + 0.6]) out.push([(i - n / 2) * BAY, t]);
  }
  return out;
}

export function garageSite(g: GarageSpec): Site {
  const at = garageFrame(g);
  const [L, W, T] = [g.length / 2, garageWidth(g) / 2, laneAt(g)];
  const R = RAMP / 2;
  const top = g.ground + g.decks * STOREY;
  const plates: Plate[] = [];
  const plate = (s0: number, t0: number, s1: number, t1: number, ya: number, yb: number, half: number) => {
    const [[ax, az], [bx, bz]] = [at(s0, t0), at(s1, t1)];
    plates.push({ ax, az, bx, bz, ya, yb, half });
  };
  const strips = Math.ceil((T + W) / 6);
  const r = (T + W) / strips / 2;
  for (let n = 1; n <= g.decks; n++) {
    const y = g.ground + n * STOREY;
    for (let i = 0; i < strips; i++) plate(-L + r, -W + r * (2 * i + 1), L - r, -W + r * (2 * i + 1), y, y, r);
    // Across both ends: over the round ends of the strips, up to the ramp lane
    for (const e of [-1, 1]) {
      plate(e * (L - 3), -W + 3, e * (L - 3), W - 3, y, y, 3);
      plate(e * R, W - LANE / 2, e * (L - 3), W - LANE / 2, y, y, LANE / 2);
    }
    plate(-R, W - LANE / 2, R, W - LANE / 2, y - STOREY, y, LANE / 2);
  }
  const rails: Rail[] = [];
  const rail = (s0: number, t0: number, s1: number, t1: number, lo: number, hi: number) => {
    const [[ax, az], [bx, bz]] = [at(s0, t0), at(s1, t1)];
    rails.push({ ax, az, bx, bz, lo, hi });
  };
  const over = top + RAILING;
  rail(-L, -W, L, -W, -1000, over);
  rail(L, -W, L, W, -1000, over);
  rail(L, W, -L, W, -1000, over);
  // The way in, with the floors above it closed
  const m = garageGate(g);
  rail(-L, -W, -L, m - GATE.half, -1000, over);
  rail(-L, m + GATE.half, -L, W, -1000, over);
  rail(-L, m - GATE.half, -L, m + GATE.half, g.ground + GATE.top, over);
  // Beside the ramps; under the lowest one; at the hole in the roof
  rail(-R, T, R, T, -1000, over);
  rail(R, T, R, W, -1000, g.ground + 2);
  rail(-R, T, -R, W, top - 0.5, over);
  for (const [s, t] of garagePillars(g)) {
    const y = top - 0.4;
    rail(s - PILLAR, t - PILLAR, s + PILLAR, t - PILLAR, -1000, y); rail(s - PILLAR, t + PILLAR, s + PILLAR, t + PILLAR, -1000, y);
    rail(s - PILLAR, t - PILLAR, s - PILLAR, t + PILLAR, -1000, y); rail(s + PILLAR, t - PILLAR, s + PILLAR, t + PILLAR, -1000, y);
  }
  const ring: Ring = [...at(-L, -W), ...at(L, -W), ...at(L, W), ...at(-L, W)];
  const reach = Math.hypot(L, W);
  return {
    within: ring, clear: box(g.x - reach, g.z - reach, g.x + reach, g.z + reach), plates, rails,
    level: { x: g.x, z: g.z, rx: reach + 12, rz: reach + 12, fade: 25, y: g.ground },
  };
}

/** Middle of the way in, along t: straight into the first aisle */
export const garageGate = (g: GarageSpec): number => -garageWidth(g) / 2 + BAY_DEPTH + AISLE / 2;

/** To try the car parks out: on the lot in front of Magnolia Park, in development only */
export const TEST_GARAGE: GarageSpec = { x: -9606, z: 5862, turn: Math.atan2(-58, 45), length: 62, aisles: 2, decks: 3, ground: -11.7, accent: '#6e2f38' };
